import { useMemo, useState } from "react";
import { MapContainer, TileLayer, Marker, Polyline, Popup } from "react-leaflet";
import "../leafletIcons";

const ROUTE_STYLE = {
  safe: { color: "#2e7d32", label: "Trajet recommandé" },
  fast: { color: "#e53935", label: "Trajet rapide" },
  alt: { color: "#f5a623", label: "Trajet alternatif" },
};

function formatDuration(seconds) {
  return `${Math.round(seconds / 60)} min`;
}

function formatDistance(meters) {
  return `${(meters / 1000).toFixed(1)} km`;
}

export default function ResultScreen({ trip, onBack, onStart }) {
  const { start, end, routes } = trip;
  const center = useMemo(() => [start.lat, start.lng], [start]);
  const [selectedType, setSelectedType] = useState(routes[0]?.type);

  const selectedRoute = routes.find((r) => r.type === selectedType) ?? routes[0];

  return (
    <div className="result-screen">
      <div className="result-header">
        <button className="back-button" onClick={onBack} aria-label="Retour">
          ←
        </button>
        <span>SAFE ROUTE</span>
      </div>

      <MapContainer center={center} zoom={14} className="result-map">
        <TileLayer
          attribution="&copy; OpenStreetMap contributors &copy; CARTO"
          url="https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
        />

        <Marker position={[start.lat, start.lng]}>
          <Popup>Départ</Popup>
        </Marker>
        <Marker position={[end.lat, end.lng]}>
          <Popup>Arrivée</Popup>
        </Marker>

        {routes.map((r) => (
          <Polyline
            key={r.type}
            positions={r.geometry.coordinates.map(([lng, lat]) => [lat, lng])}
            pathOptions={{
              color: ROUTE_STYLE[r.type]?.color ?? "#999",
              weight: r.type === selectedType ? 7 : 4,
              opacity: r.type === selectedType ? 1 : 0.5,
            }}
          />
        ))}
      </MapContainer>

      <div className="result-cards">
        {routes.map((r) => {
          const style = ROUTE_STYLE[r.type] ?? { color: "#999", label: "Trajet" };
          const isSafe = r.score >= 65;
          const isSelected = r.type === selectedType;
          return (
            <button
              key={r.type}
              type="button"
              onClick={() => setSelectedType(r.type)}
              className={`route-card ${r.type === "safe" ? "route-card-highlight" : ""} ${
                isSelected ? "route-card-selected" : ""
              }`}
            >
              <div className="route-card-title">
                {style.label}
                {isSelected && <span className="route-card-check">✓ Sélectionné</span>}
              </div>
              <div className="route-card-body">
                <span>Temps : {formatDuration(r.duration)}</span>
                <span>Distance : {formatDistance(r.distance)}</span>
              </div>
              <div className={`score-badge ${isSafe ? "score-safe" : "score-warning"}`}>
                Score sécurité : {r.score}% {isSafe ? "✔" : "⚠"}
              </div>
            </button>
          );
        })}

        <button
          type="button"
          className="start-navigation"
          onClick={() => onStart({ route: selectedRoute, start, end })}
        >
          Lancer le trajet
        </button>
      </div>
    </div>
  );
}
