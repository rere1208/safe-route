import { CircleMarker, Marker, Polyline, Tooltip } from "react-leaflet";
import { policeIcon } from "../mapMarkers";

/**
 * Ce qui explique le score du trajet choisi : lampadaires (points jaunes),
 * commissariats, portions non éclairées (pointillés sombres) et passages
 * dans un parc ou un bois sans éclairage (violet).
 */
export default function SafetyLayer({ safety }) {
  if (!safety) return null;
  return (
    <>
      {safety.dark_segments?.map((seg, i) => (
        <Polyline
          key={`dark-${i}`}
          positions={seg}
          pathOptions={{ color: "#7c4dff", weight: 14, opacity: 0.35, lineCap: "round" }}
          interactive={false}
        />
      ))}
      {safety.unlit_segments?.map((seg, i) => (
        <Polyline
          key={`unlit-${i}`}
          positions={seg}
          pathOptions={{ color: "#1c2430", weight: 4, opacity: 0.9, dashArray: "2 8", lineCap: "round" }}
          interactive={false}
        />
      ))}
      {safety.lamps?.map(([lat, lng]) => (
        <CircleMarker
          key={`${lat},${lng}`}
          center={[lat, lng]}
          radius={4}
          pathOptions={{
            className: "lamp-dot",
            color: "#ffffff",
            weight: 1.5,
            fillColor: "#ffc21a",
            fillOpacity: 1,
          }}
          interactive={false}
        />
      ))}
      {safety.police?.map((p) => (
        <Marker key={`${p.lat},${p.lng}`} position={[p.lat, p.lng]} icon={policeIcon}>
          <Tooltip direction="top" offset={[0, -14]}>
            {p.name} · {p.distance_m} m du trajet
          </Tooltip>
        </Marker>
      ))}
    </>
  );
}
