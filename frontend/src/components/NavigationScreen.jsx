import { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Polyline, Popup, useMap } from "react-leaflet";
import { Geolocation } from "@capacitor/geolocation";
import L from "leaflet";
import "../leafletIcons";
import { AVATARS, DEFAULT_SETTINGS } from "../settings";

const ROUTE_COLORS = { safe: "#2e7d32", fast: "#e53935", alt: "#f5a623" };
const SIMULATION_SPEED_MPS = 30; // vitesse accélérée pour tester sans se déplacer
const ARRIVAL_THRESHOLD_M = 15; // distance jugée suffisante pour considérer l'arrivée

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dphi = toRad(lat2 - lat1);
  const dlambda = toRad(lng2 - lng1);
  const a =
    Math.sin(dphi / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dlambda / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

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
  const { route, end } = trip;
  const steps = route.steps ?? [];
  const stepStarts = useMemo(() => buildStepStarts(steps), [steps]);
  const userIcon = useMemo(() => buildUserIcon(settings.avatar), [settings.avatar]);

  const [position, setPosition] = useState({ lat: trip.start.lat, lng: trip.start.lng });
  const [geoError, setGeoError] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(settings.voiceEnabled);
  const [stepIndex, setStepIndex] = useState(0);
  const [simulating, setSimulating] = useState(false);
  const watchIdRef = useRef(null);
  const lastAnnouncedRef = useRef(-1);
  const ignoreGeoRef = useRef(false);
  const simulatedDistanceRef = useRef(0);

  useEffect(() => {
    let cancelled = false;

    Geolocation.watchPosition(
      { enableHighAccuracy: true, timeout: 10000 },
      (pos, err) => {
        if (cancelled || ignoreGeoRef.current) return;
        if (err || !pos) {
          setGeoError(true);
          return;
        }
        setPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      }
    ).then((id) => {
      if (!cancelled) watchIdRef.current = id;
    });

    return () => {
      cancelled = true;
      if (watchIdRef.current !== null) {
        Geolocation.clearWatch({ id: watchIdRef.current });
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
    setStepIndex((prev) => Math.max(prev, rawIndex));
  }, [stepStarts, traveledMeters, steps.length, remainingMeters]);

  useEffect(() => {
    if (steps.length === 0 || !voiceEnabled) return;
    if (stepIndex !== lastAnnouncedRef.current) {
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

      <MapContainer center={[position.lat, position.lng]} zoom={16} className="result-map">
        <TileLayer
          attribution="&copy; OpenStreetMap contributors &copy; CARTO"
          url="https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
        />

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
          <p className="home-error">
            Position GPS indisponible — affichage du trajet sans suivi en direct.
          </p>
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
