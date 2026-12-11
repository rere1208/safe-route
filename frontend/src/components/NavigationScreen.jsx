import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Polyline, useMap } from "react-leaflet";
import { Geolocation } from "@capacitor/geolocation";
import { TILE_ATTRIBUTION, TILE_MAX_ZOOM, TILE_URL } from "../mapTiles";
import { endIcon, userIcon as buildUserIcon } from "../mapMarkers";
import { routeStyle, toLatLngs } from "../routeStyles";
import { formatArrival, formatDistance, formatMinutes } from "../format";
import { DEFAULT_SETTINGS } from "../settings";
import { fetchRoutes } from "../api";
import { distanceToRouteMeters, geolocationErrorMessage, haversineMeters } from "../geo";
import { useLiveShare } from "../liveShare";
import SosSheet from "./SosSheet";
import {
  IconAlert,
  IconCheck,
  IconShare,
  IconLocate,
  IconPause,
  IconPlay,
  IconSpinner,
  IconVolume,
  IconVolumeOff,
  ManeuverIcon,
} from "./Icons";
const SIMULATION_SPEED_MPS = 30; // vitesse accélérée pour tester sans se déplacer
const ARRIVAL_THRESHOLD_M = 15; // distance jugée suffisante pour considérer l'arrivée

// Détection de sortie de trajet : il faut plusieurs positions GPS précises
// d'affilée loin du tracé, pour ne pas recalculer à cause d'un seul point
// GPS imprécis (fréquent entre les immeubles).
const OFF_ROUTE_DISTANCE_M = 40;
const OFF_ROUTE_CONFIRMATIONS = 3;
const MAX_USABLE_ACCURACY_M = 50;
const REROUTE_COOLDOWN_MS = 20000;

function nearestIndexOnRoute(coordinates, lat, lng) {
  let bestIndex = 0;
  let bestDistance = Infinity;
  coordinates.forEach(([clng, clat], index) => {
    const distance = haversineMeters(lat, lng, clat, clng);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  });
  return bestIndex;
}

function remainingDistanceAlongRoute(coordinates, lat, lng) {
  const startIndex = nearestIndexOnRoute(coordinates, lat, lng);
  const [nearLng, nearLat] = coordinates[startIndex];

  let total = haversineMeters(lat, lng, nearLat, nearLng);
  for (let i = startIndex; i < coordinates.length - 1; i++) {
    const [lng1, lat1] = coordinates[i];
    const [lng2, lat2] = coordinates[i + 1];
    total += haversineMeters(lat1, lng1, lat2, lng2);
  }
  return total;
}

function pointAtDistance(coordinates, targetDistance) {
  let traveled = 0;
  for (let i = 0; i < coordinates.length - 1; i++) {
    const [lng1, lat1] = coordinates[i];
    const [lng2, lat2] = coordinates[i + 1];
    const segment = haversineMeters(lat1, lng1, lat2, lng2);
    if (traveled + segment >= targetDistance) {
      const ratio = segment === 0 ? 0 : (targetDistance - traveled) / segment;
      return { lat: lat1 + (lat2 - lat1) * ratio, lng: lng1 + (lng2 - lng1) * ratio };
    }
    traveled += segment;
  }
  const [lastLng, lastLat] = coordinates[coordinates.length - 1];
  return { lat: lastLat, lng: lastLng };
}

function buildStepStarts(steps) {
  let cumulative = 0;
  return steps.map((step) => {
    const start = cumulative;
    cumulative += step.distance;
    return start;
  });
}

function findCurrentStepIndex(stepStarts, traveled) {
  let index = 0;
  for (let i = 0; i < stepStarts.length; i++) {
    if (stepStarts[i] <= traveled) index = i;
  }
  return index;
}

function speak(text) {
  if (!("speechSynthesis" in window)) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "fr-FR";
  window.speechSynthesis.speak(utterance);
}

/**
 * Garde la carte centrée sur l'utilisateur, sauf s'il la déplace lui-même
 * pour regarder ailleurs : un bouton permet alors de recentrer.
 */
function FollowUser({ position, following, onUserMove }) {
  const map = useMap();
  useEffect(() => {
    const stopFollowing = () => onUserMove();
    map.on("dragstart", stopFollowing);
    return () => map.off("dragstart", stopFollowing);
  }, [map, onUserMove]);
  useEffect(() => {
    if (following) {
      map.setView([position.lat, position.lng], Math.max(map.getZoom(), 16), { animate: true });
    }
  }, [position, following, map]);
  return null;
}

export default function NavigationScreen({ trip, onExit, settings = DEFAULT_SETTINGS, userName = null }) {
  const { end } = trip;
  // L'itinéraire peut être remplacé en cours de route (recalcul).
  const [route, setRoute] = useState(trip.route);
  const steps = useMemo(() => route.steps ?? [], [route]);
  const stepStarts = useMemo(() => buildStepStarts(steps), [steps]);
  const userIcon = useMemo(() => buildUserIcon(settings.avatar), [settings.avatar]);
  const [following, setFollowing] = useState(true);
  const stopFollowing = useCallback(() => setFollowing(false), []);

  const [position, setPosition] = useState({ lat: trip.start.lat, lng: trip.start.lng });
  const [geoError, setGeoError] = useState("");
  const [voiceEnabled, setVoiceEnabled] = useState(settings.voiceEnabled);
  const [stepIndex, setStepIndex] = useState(0);
  const [simulating, setSimulating] = useState(false);
  const [rerouting, setRerouting] = useState(false);
  const [rerouteError, setRerouteError] = useState("");
  const watchIdRef = useRef(null);
  const lastAnnouncedRef = useRef(-1);
  const ignoreGeoRef = useRef(false);
  const simulatedDistanceRef = useRef(0);
  const offRouteCountRef = useRef(0);
  const lastRerouteAtRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.speechSynthesis?.cancel();
    };
  }, []);

  const reroute = useCallback(
    async (from) => {
      lastRerouteAtRef.current = Date.now();
      offRouteCountRef.current = 0;
      setRerouting(true);
      setRerouteError("");
      try {
        const { routes } = await fetchRoutes({ lat: from.lat, lng: from.lng }, { lat: end.lat, lng: end.lng });
        if (!mountedRef.current) return;
        if (!routes?.length) throw new Error("Aucun itinéraire trouvé");
        setRoute(routes[0]);
        setStepIndex(0);
        lastAnnouncedRef.current = -1;
        if (voiceEnabled) speak("Itinéraire recalculé");
      } catch (err) {
        if (mountedRef.current) {
          setRerouteError(`Recalcul impossible : ${err.message}. Nouvel essai bientôt.`);
        }
      } finally {
        if (mountedRef.current) setRerouting(false);
      }
    },
    [end, voiceEnabled]
  );

  // Suivi GPS. On garde une référence à jour du dernier callback pour que
  // l'abonnement GPS (créé une seule fois) voie toujours l'itinéraire actuel.
  const handleFixRef = useRef(null);
  handleFixRef.current = (pos) => {
    const fix = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    const accuracy = pos.coords.accuracy ?? Infinity;
    setGeoError("");
    setPosition(fix);

    if (rerouting || accuracy > MAX_USABLE_ACCURACY_M) return;
    const offBy = distanceToRouteMeters(route.geometry.coordinates, fix.lat, fix.lng);
    if (offBy <= OFF_ROUTE_DISTANCE_M) {
      offRouteCountRef.current = 0;
      return;
    }
    offRouteCountRef.current += 1;
    const cooledDown = Date.now() - lastRerouteAtRef.current > REROUTE_COOLDOWN_MS;
    const notArrived = haversineMeters(fix.lat, fix.lng, end.lat, end.lng) > ARRIVAL_THRESHOLD_M;
    if (offRouteCountRef.current >= OFF_ROUTE_CONFIRMATIONS && cooledDown && notArrived) {
      reroute(fix);
    }
  };

  useEffect(() => {
    let cancelled = false;

    Geolocation.watchPosition({ enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }, (pos, err) => {
      if (cancelled || ignoreGeoRef.current) return;
      if (err || !pos) {
        setGeoError(geolocationErrorMessage(err));
        return;
      }
      handleFixRef.current(pos);
    })
      .then((id) => {
        if (cancelled) {
          Geolocation.clearWatch({ id });
        } else {
          watchIdRef.current = id;
        }
      })
      .catch((err) => {
        // Permission refusée ou localisation désactivée dès le départ.
        if (!cancelled) setGeoError(geolocationErrorMessage(err));
      });

    return () => {
      cancelled = true;
      if (watchIdRef.current !== null) {
        Geolocation.clearWatch({ id: watchIdRef.current });
        watchIdRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!simulating) return;

    const interval = setInterval(() => {
      simulatedDistanceRef.current += SIMULATION_SPEED_MPS;
      if (simulatedDistanceRef.current >= route.distance) {
        setPosition({ lat: end.lat, lng: end.lng });
        setSimulating(false);
        // On laisse ignoreGeoRef à true : une fois la simulation terminée,
        // on ne veut pas qu'une position GPS réelle (potentiellement très
        // éloignée, ex: en environnement de test) écrase l'arrivée simulée.
        return;
      }
      setPosition(pointAtDistance(route.geometry.coordinates, simulatedDistanceRef.current));
    }, 1000);

    return () => clearInterval(interval);
  }, [simulating, route, end]);

  function handleExit() {
    window.speechSynthesis?.cancel();
    onExit();
  }

  function toggleSimulation() {
    if (simulating) {
      setSimulating(false);
      ignoreGeoRef.current = false;
      return;
    }
    // Reprend là où la simulation s'était arrêtée, ou repart du début si
    // elle était allée jusqu'au bout.
    if (simulatedDistanceRef.current >= route.distance) {
      simulatedDistanceRef.current = 0;
    }
    ignoreGeoRef.current = true;
    setGeoError("");
    setFollowing(true);
    setSimulating(true);
  }

  const remainingMeters = useMemo(
    () => remainingDistanceAlongRoute(route.geometry.coordinates, position.lat, position.lng),
    [route, position]
  );
  const traveledMeters = Math.max(0, route.distance - remainingMeters);

  useEffect(() => {
    if (steps.length === 0) return;

    // En conditions réelles, le GPS amène rarement à exactement 0 m de la
    // destination : on déclenche donc l'arrivée dès qu'on est tout proche,
    // plutôt que d'attendre une distance parcourue strictement égale au
    // trajet total.
    if (remainingMeters <= ARRIVAL_THRESHOLD_M) {
      setStepIndex(steps.length - 1);
      return;
    }

    const rawIndex = findCurrentStepIndex(stepStarts, traveledMeters);
    setStepIndex((prev) => Math.min(steps.length - 1, Math.max(prev, rawIndex)));
  }, [stepStarts, traveledMeters, steps.length, remainingMeters]);

  useEffect(() => {
    if (steps.length === 0 || !voiceEnabled) return;
    if (stepIndex !== lastAnnouncedRef.current && steps[stepIndex]) {
      lastAnnouncedRef.current = stepIndex;
      speak(steps[stepIndex].text);
    }
  }, [stepIndex, steps, voiceEnabled]);

  const color = routeStyle(route.type).color;
  const currentStep = steps[stepIndex];
  const nextStep = steps[stepIndex + 1];
  const hasArrived = stepIndex === steps.length - 1 && remainingMeters <= ARRIVAL_THRESHOLD_M;
  const nextStepStart = stepStarts[stepIndex + 1] ?? route.distance;
  const distanceToManeuver = Math.max(0, nextStepStart - traveledMeters);
  // Temps restant au rythme prévu par l'itinéraire.
  const secondsPerMeter = route.distance > 0 ? route.duration / route.distance : 0.8;
  const remainingSeconds = remainingMeters * secondsPerMeter;
  const progress = route.distance > 0 ? Math.min(1, traveledMeters / route.distance) : 0;
  const routeLatLngs = useMemo(() => toLatLngs(route), [route]);

  const [sosOpen, setSosOpen] = useState(false);
  const [shareNotice, setShareNotice] = useState("");
  const destination = useMemo(
    () => ({ label: end.label || "Destination", lat: end.lat, lng: end.lng }),
    [end]
  );
  const live = useLiveShare({
    route,
    destination,
    position,
    remainingSeconds,
    arrived: hasArrived,
    name: userName,
  });

  async function handleShare() {
    const outcome = await live.start();
    if (outcome === "copied") setShareNotice("Lien de suivi copié : colle-le dans un message.");
    else if (outcome === "shared") setShareNotice("Lien envoyé : ton proche suit ton trajet.");
    else setShareNotice("");
  }

  useEffect(() => {
    if (!shareNotice) return undefined;
    const timer = setTimeout(() => setShareNotice(""), 4000);
    return () => clearTimeout(timer);
  }, [shareNotice]);

  return (
    <div className="screen">
      <div className="map-wrap">
        <MapContainer center={[position.lat, position.lng]} zoom={17} className="map" zoomControl={false}>
          <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} maxZoom={TILE_MAX_ZOOM} />
          <FollowUser position={position} following={following} onUserMove={stopFollowing} />

          <Polyline positions={routeLatLngs} pathOptions={{ color: "#ffffff", weight: 12, opacity: 0.95 }} />
          <Polyline positions={routeLatLngs} pathOptions={{ color, weight: 8, lineCap: "round" }} />

          <Marker position={[end.lat, end.lng]} icon={endIcon} title="Arrivée" />
          <Marker position={[position.lat, position.lng]} icon={userIcon} zIndexOffset={1000} />
        </MapContainer>

        <div className="nav-top">
          {currentStep && (
            <div className={`maneuver-card ${hasArrived ? "arrived" : ""}`} role="status" aria-live="polite">
              <div className="maneuver-icon">
                <ManeuverIcon
                  type={hasArrived ? "arrive" : nextStep?.type ?? currentStep.type}
                  modifier={hasArrived ? null : nextStep?.modifier ?? currentStep.modifier}
                />
              </div>
              <div className="maneuver-text">
                <div className="maneuver-distance">
                  {hasArrived ? "Tu es arrivé !" : formatDistance(distanceToManeuver)}
                </div>
                <div className="maneuver-label">
                  {hasArrived ? "Bon retour, et à bientôt sur SafeRoute." : nextStep?.text ?? currentStep.text}
                </div>
              </div>
              <button
                type="button"
                className="icon-btn icon-btn-glass"
                onClick={() => setVoiceEnabled((v) => !v)}
                aria-label={voiceEnabled ? "Couper le guidage vocal" : "Activer le guidage vocal"}
                title={voiceEnabled ? "Couper le son" : "Activer le son"}
              >
                {voiceEnabled ? <IconVolume /> : <IconVolumeOff />}
              </button>
            </div>
          )}

          {rerouting && (
            <div className="nav-toast">
              <IconSpinner size={18} />
              Tu t&apos;es écarté du trajet : recalcul…
            </div>
          )}
          {!rerouting && rerouteError && (
            <div className="nav-toast error">
              <IconAlert size={18} />
              {rerouteError}
            </div>
          )}
          {geoError && !simulating && (
            <div className="nav-toast warn">
              <IconAlert size={18} />
              <span>{geoError} Le trajet reste affiché, sans suivi en direct.</span>
            </div>
          )}
        </div>

        <button
          type="button"
          className="floating sos-floating"
          onClick={() => setSosOpen(true)}
          aria-label="SOS : appeler les secours"
        >
          SOS
        </button>

        {!following && (
          <button
            type="button"
            className="icon-btn floating recenter-floating"
            onClick={() => setFollowing(true)}
            aria-label="Recentrer sur ma position"
          >
            <IconLocate />
          </button>
        )}
      </div>

      <section className="sheet" aria-label="Progression du trajet">
        <div className="sheet-handle" />
        <div className="nav-stats">
          <div className="nav-stat">
            <strong>{hasArrived ? 0 : formatMinutes(remainingSeconds)}</strong>
            <span>min restantes</span>
          </div>
          <div className="nav-stat">
            <strong>{formatDistance(hasArrived ? 0 : remainingMeters)}</strong>
            <span>à parcourir</span>
          </div>
          <div className="nav-stat">
            <strong>{formatArrival(hasArrived ? 0 : remainingSeconds)}</strong>
            <span>arrivée</span>
          </div>
        </div>
        <div
          className="nav-progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
        >
          <div style={{ width: `${progress * 100}%` }} />
        </div>
        {live.available && (
          <button
            type="button"
            className={`share-bar ${live.share ? "live" : ""}`}
            onClick={handleShare}
            disabled={live.starting}
          >
            {live.starting ? (
              <IconSpinner size={18} />
            ) : live.share ? (
              <span className="live-dot" aria-hidden="true" />
            ) : (
              <IconShare size={18} />
            )}
            <span>
              {live.share
                ? hasArrived
                  ? "Ton proche sait que tu es arrivé"
                  : "Trajet partagé en direct · renvoyer le lien"
                : "Partager mon trajet avec un proche"}
            </span>
            {live.share && hasArrived && <IconCheck size={18} />}
          </button>
        )}
        {(live.error || shareNotice) && (
          <p className={`share-notice ${live.error ? "error" : ""}`} role="status">
            {live.error || shareNotice}
          </p>
        )}
        <div className="nav-actions">
          <button type="button" className="btn btn-secondary" onClick={toggleSimulation}>
            {simulating ? <IconPause size={18} /> : <IconPlay size={18} />}
            {simulating ? "Pause" : "Simuler"}
          </button>
          <button
            type="button"
            className={`btn ${hasArrived ? "btn-success" : "btn-danger"}`}
            onClick={handleExit}
          >
            {hasArrived ? "Terminer" : "Arrêter"}
          </button>
        </div>
      </section>

      {sosOpen && <SosSheet position={position} onClose={() => setSosOpen(false)} />}
    </div>
  );
}
