import { useMemo, useState } from "react";
import { MapContainer, TileLayer, Marker, Polyline, Popup, useMapEvents } from "react-leaflet";
import L from "leaflet";

// Fix icônes Leaflet (souvent cassées avec Vite)
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
    iconRetinaUrl: markerIcon2x,
    iconUrl: markerIcon,
    shadowUrl: markerShadow,
});

function ClickToSetPoints({ onSetFrom, onSetTo, hasFrom, hasTo }) {
    useMapEvents({
        click(e) {
            const { lat, lng } = e.latlng;
            if (!hasFrom) onSetFrom({ lat, lng });
            else if (!hasTo) onSetTo({ lat, lng });
        },
    });
    return null;
}

export default function App() {
    const center = useMemo(() => [50.6292, 3.0573], []);
    const [from, setFrom] = useState(null);
    const [to, setTo] = useState(null);

    const line = useMemo(() => {
        if (!from || !to) return null;
        return [
            [from.lat, from.lng],
            [to.lat, to.lng],
        ];
    }, [from, to]);

    function reset() {
        setFrom(null);
        setTo(null);
    }

    return (
        <div style={{ height: "100vh", width: "100vw", position: "relative" }}>
            {/* petit panneau en haut */}
            <div
                style={{
                    position: "absolute",
                    zIndex: 1000,
                    top: 12,
                    left: 12,
                    background: "white",
                    padding: 12,
                    borderRadius: 8,
                    boxShadow: "0 2px 10px rgba(0,0,0,0.15)",
                    fontFamily: "system-ui",
                    minWidth: 260,
                }}
            >
                <div style={{ fontWeight: 700, marginBottom: 8 }}>SAFE ROUTE – sélection A → B</div>
                <div style={{ fontSize: 14 }}>
                    <div>
                        <b>A (départ)</b> : {from ? `${from.lat.toFixed(5)}, ${from.lng.toFixed(5)}` : "Clique sur la carte"}
                    </div>
                    <div style={{ marginTop: 6 }}>
                        <b>B (arrivée)</b> : {to ? `${to.lat.toFixed(5)}, ${to.lng.toFixed(5)}` : from ? "Clique sur la carte" : "—"}
                    </div>
                </div>

                <button
                    onClick={reset}
                    style={{ marginTop: 10, width: "100%", padding: 10, cursor: "pointer" }}
                >
                    Réinitialiser
                </button>

                <div style={{ marginTop: 8, fontSize: 12, opacity: 0.7 }}>
                    Astuce : 1er clic = A, 2e clic = B
                </div>
            </div>

            <MapContainer center={center} zoom={13} style={{ height: "100%", width: "100%" }}>
                <TileLayer
                    attribution="&copy; OpenStreetMap contributors"
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />

                <ClickToSetPoints
                    onSetFrom={setFrom}
                    onSetTo={setTo}
                    hasFrom={!!from}
                    hasTo={!!to}
                />

                {from && (
                    <Marker position={[from.lat, from.lng]}>
                        <Popup>Point A (départ)</Popup>
                    </Marker>
                )}

                {to && (
                    <Marker position={[to.lat, to.lng]}>
                        <Popup>Point B (arrivée)</Popup>
                    </Marker>
                )}

                {line && <Polyline positions={line} />}
            </MapContainer>
        </div>
    );
}