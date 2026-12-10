import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Polyline, Popup, useMap } from "react-leaflet";
import { Geolocation } from "@capacitor/geolocation";
import L from "leaflet";
import "../leafletIcons";
import { TILE_ATTRIBUTION, TILE_MAX_ZOOM, TILE_URL } from "../mapTiles";
import { AVATARS, DEFAULT_SETTINGS } from "../settings";
import { fetchRoutes } from "../api";
import { distanceToRouteMeters, geolocationErrorMessage, haversineMeters } from "../geo";

const ROUTE_COLORS = { safe: "#2e7d32", fast: "#e53935", alt: "#f5a623" };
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

function buildUserIcon(avatarKey) {
  const emoji = AVATARS[avatarKey]?.emoji ?? AVATARS.pedestrian.emoji;
  return L.divIcon({
    className: "user-position-marker",
    html: `<div class="user-position-dot avatar-${avatarKey}"><span class="avatar-emoji">${emoji}</span></div>`,
    iconSize: [36, 36],
  });
}

function RecenterOnMove({ position }) {
  const map = useMap();
  useEffect(() => {
    map.setView([position.lat, position.lng], map.getZoom(), { animate: true });
  }, [position, map]);
  return null;
}

export default function NavigationScreen({ trip, onExit, settings = DEFAULT_SETTINGS }) {
  const { end } = trip;
  // L'itinéraire peut être remplacé en cours de route (recalcul).
  const [route, setRoute] = useState(trip.route);
  const steps = useMemo(() => route.steps ?? [], [route]);
  const stepStarts = useMemo(() => buildStepStarts(steps), [steps]);
  const userIcon = useMemo(() => buildUserIcon(settings.avatar), [settings.avatar]);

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
    simulatedDistanceRef.current = 0;
    ignoreGeoRef.current = true;
    setGeoError("");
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

  const color = ROUTE_COLORS[route.type] ?? "#2e7d32";
  const currentStep = steps[stepIndex];
  const hasArrived = stepIndex === steps.length - 1 && remainingMeters <= ARRIVAL_THRESHOLD_M;
  const nextStepStart = stepStarts[stepIndex + 1] ?? route.distance;
  const distanceToManeuver = Math.max(0, Math.round(nextStepStart - traveledMeters));

  return (
    <div className="result-screen">
      <div className="result-header">
        <button className="back-button" onClick={handleExit} aria-label="Quitter">
          ←
        </button>
        <span>NAVIGATION EN COURS</span>
      </div>

      {currentStep && (
        <div className={`nav-instruction ${hasArrived ? "nav-instruction-arrived" : ""}`}>
          <div className="nav-instruction-text">{currentStep.text}</div>
          {!hasArrived && (
            <div className="nav-instruction-distance">dans {distanceToManeuver} m</div>
          )}
          <button
            type="button"
            className="voice-toggle"
            onClick={() => setVoiceEnabled((v) => !v)}
            aria-label={voiceEnabled ? "Couper le son" : "Activer le son"}
            title={voiceEnabled ? "Couper le son" : "Activer le son"}
          >
            {voiceEnabled ? "🔊" : "🔇"}
          </button>
        </div>
      )}

      {rerouting && <p className="nav-banner">Tu t&apos;es écarté du trajet : recalcul de l&apos;itinéraire…</p>}
      {!rerouting && rerouteError && <p className="nav-banner nav-banner-error">{rerouteError}</p>}

      <MapContainer center={[position.lat, position.lng]} zoom={16} className="result-map">
        <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} maxZoom={TILE_MAX_ZOOM} />

        <RecenterOnMove position={position} />

        <Marker position={[position.lat, position.lng]} icon={userIcon} />
        <Marker position={[end.lat, end.lng]}>
          <Popup>Arrivée</Popup>
        </Marker>

        <Polyline
          positions={route.geometry.coordinates.map(([lng, lat]) => [lat, lng])}
          pathOptions={{ color, weight: 7 }}
        />
      </MapContainer>

      <div className="nav-panel">
        {geoError && (
          <p className="home-error">{geoError} Le trajet reste affiché, sans suivi en direct.</p>
        )}
        <div className="nav-distance">
          Distance restante : {(remainingMeters / 1000).toFixed(2)} km
        </div>
        <button type="button" className="simulate-toggle" onClick={toggleSimulation}>
          {simulating ? "⏸ Arrêter la simulation" : "▶ Simuler le déplacement (test)"}
        </button>
        <button type="button" className="stop-navigation" onClick={handleExit}>
          Arrêter la navigation
        </button>
      </div>
    </div>
  );
}
