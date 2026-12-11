import { Fragment, useEffect, useMemo, useState } from "react";
import { MapContainer, Marker, Polyline, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";
import { TILE_ATTRIBUTION, TILE_MAX_ZOOM, TILE_URL } from "../mapTiles";
import { endIcon, startIcon } from "../mapMarkers";
import { routeStyle, toLatLngs } from "../routeStyles";
import { formatArrival, formatDistance, formatMinutes } from "../format";
import { shortLabel } from "../history";
import ScoreRing from "./ScoreRing";
import SafetyLayer from "./SafetyLayer";
import SafetyInsights from "./SafetyInsights";
import {
  IconAlert,
  IconArrowRight,
  IconBack,
  IconBulb,
  IconMoon,
  IconNavigate,
  IconRuler,
} from "./Icons";

/** Cadre la carte pour montrer tous les trajets en entier. */
function FitRoutes({ routes }) {
  const map = useMap();
  useEffect(() => {
    const bounds = L.latLngBounds(routes.flatMap(toLatLngs));
    if (bounds.isValid()) {
      map.fitBounds(bounds, { paddingTopLeft: [40, 80], paddingBottomRight: [40, 50] });
    }
  }, [map, routes]);
  return null;
}

export default function ResultScreen({ trip, onBack, onStart }) {
  const { start, end, routes, safetyAvailable = true, night = false } = trip;
  const [selectedType, setSelectedType] = useState(routes[0]?.type);
  const [showSafety, setShowSafety] = useState(true);
  const selectedRoute = routes.find((r) => r.type === selectedType) ?? routes[0];
  const center = useMemo(() => [start.lat, start.lng], [start]);

  // Le trajet sélectionné est dessiné en dernier, donc au-dessus des autres.
  const drawOrder = [...routes].sort(
    (a, b) => (a.type === selectedType) - (b.type === selectedType)
  );

  return (
    <div className="screen">
      <div className="map-wrap">
        <MapContainer center={center} zoom={15} className="map" zoomControl={false}>
          <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} maxZoom={TILE_MAX_ZOOM} />
          <FitRoutes routes={routes} />

          {drawOrder.map((r) => {
            const selected = r.type === selectedType;
            const positions = toLatLngs(r);
            return (
              <Fragment key={r.type}>
                {selected && (
                  <Polyline positions={positions} pathOptions={{ color: "#ffffff", weight: 11, opacity: 0.95 }} />
                )}
                <Polyline
                  // Nouvelle clé à la sélection : le tracé se redessine (animation).
                  key={selected ? "selected" : "other"}
                  positions={positions}
                  pathOptions={{
                    className: selected ? "route-draw" : "",
                    color: routeStyle(r.type).color,
                    weight: selected ? 7 : 5,
                    opacity: selected ? 1 : 0.45,
                    dashArray: selected ? null : "2 10",
                    lineCap: "round",
                  }}
                  eventHandlers={{ click: () => setSelectedType(r.type) }}
                />
              </Fragment>
            );
          })}

          {showSafety && <SafetyLayer safety={selectedRoute?.safety} />}

          <Marker position={[start.lat, start.lng]} icon={startIcon} title="Départ" />
          <Marker position={[end.lat, end.lng]} icon={endIcon} title="Arrivée" />
        </MapContainer>

        <button type="button" className="icon-btn floating back-floating" onClick={onBack} aria-label="Retour">
          <IconBack />
        </button>

        {selectedRoute?.safety && (
          <div className="floating safety-toggle-wrap">
            <button
              type="button"
              className={`safety-toggle ${showSafety ? "on" : ""}`}
              onClick={() => setShowSafety((v) => !v)}
              aria-pressed={showSafety}
            >
              <IconBulb size={16} /> Sûreté
            </button>
            {showSafety && (
              <div className="map-legend" aria-label="Légende">
                <span>
                  <i className="lg-lamp" /> Lampadaire
                </span>
                <span>
                  <i className="lg-police" /> Police
                </span>
                <span>
                  <i className="lg-unlit" /> Non éclairé
                </span>
                <span>
                  <i className="lg-dark" /> Parc sombre
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      <section className="sheet" aria-label="Trajets proposés">
        <div className="sheet-handle" />
        <div className="sheet-head">
          <h2>
            Choisis ton trajet
            {night && (
              <span className="night-badge" title="De nuit, l'éclairage compte davantage et les parcs sombres sont évités">
                <IconMoon size={13} /> Mode nuit
              </span>
            )}
          </h2>
          <p className="trip-summary">
            <span>{shortLabel(start.label)}</span>
            <IconArrowRight size={14} />
            <span>{shortLabel(end.label)}</span>
          </p>
        </div>

        {!safetyAvailable && (
          <p className="alert alert-warn">
            <IconAlert size={18} />
            <span>
              Données de sécurité momentanément indisponibles : trajets classés par durée, sans
              score.
            </span>
          </p>
        )}

        <div className="route-list" role="radiogroup" aria-label="Trajets">
          {routes.map((r) => {
            const style = routeStyle(r.type);
            const selected = r.type === selectedType;
            return (
              <button
                key={r.type}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`route-card ${selected ? "selected" : ""}`}
                style={{ "--route-color": style.color }}
                onClick={() => setSelectedType(r.type)}
              >
                <div className="route-main">
                  <div className="route-label">
                    {style.label}
                    {r.type === "safe" && <span className="tag tag-safe">Recommandé</span>}
                  </div>
                  <div className="route-time">
                    {formatMinutes(r.duration)}
                    <small> min</small>
                  </div>
                  <div className="route-meta">
                    <IconRuler size={14} />
                    {formatDistance(r.distance)} · arrivée {formatArrival(r.duration)}
                  </div>
                  <SafetyInsights safety={r.safety} night={night} />
                </div>
                <ScoreRing score={r.score} />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="btn btn-primary btn-block btn-lg"
          onClick={() => onStart({ route: selectedRoute, start, end })}
        >
          <IconNavigate size={20} /> Démarrer
        </button>
      </section>
    </div>
  );
}
