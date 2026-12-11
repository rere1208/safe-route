import { useEffect, useRef, useState } from "react";
import { MapContainer, Marker, Polyline, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";
import shield from "../assets/shield.png";
import { fetchShare } from "../api";
import { formatArrival, formatMinutes } from "../format";
import { shortLabel } from "../history";
import { endIcon, userIcon } from "../mapMarkers";
import { TILE_ATTRIBUTION, TILE_MAX_ZOOM, TILE_URL } from "../mapTiles";
import { IconAlert, IconCheck, IconClock, IconSpinner } from "./Icons";

const POLL_MS = 10000;

function FitOnce({ points }) {
  const map = useMap();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || points.length < 2) return;
    done.current = true;
    map.fitBounds(L.latLngBounds(points), { padding: [40, 40] });
  }, [map, points]);
  return null;
}

function sinceText(seconds) {
  if (seconds < 20) return "à l'instant";
  if (seconds < 60) return `il y a ${seconds} s`;
  return `il y a ${Math.round(seconds / 60)} min`;
}

/** Page ouverte par le proche (lien ?suivi=…) : position en direct et arrivée. */
export default function TrackScreen({ shareId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notify, setNotify] = useState(
    () => typeof Notification !== "undefined" && Notification.permission === "granted"
  );
  const previousStatus = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let controller;
    async function load() {
      controller = new AbortController();
      try {
        const next = await fetchShare(shareId, { signal: controller.signal });
        if (cancelled) return;
        setData(next);
        setError("");
      } catch (err) {
        if (!cancelled && err.name !== "AbortError") setError(err.message);
      }
    }
    load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      controller?.abort();
      clearInterval(timer);
    };
  }, [shareId]);

  const who = data?.name || "Ton proche";
  const status = data?.status;

  // Arrivée : notification (si autorisée), vibration et titre de l'onglet.
  useEffect(() => {
    if (!status) return;
    if (status === "arrived" && previousStatus.current === "walking") {
      if (notify) {
        try {
          new Notification("SafeRoute", { body: `${who} est bien arrivé·e.`, icon: "/icon-192.png" });
        } catch {
          // notifications indisponibles : l'écran suffit
        }
      }
      navigator.vibrate?.([200, 100, 200]);
    }
    previousStatus.current = status;
    document.title =
      status === "arrived" ? `✓ ${who} est arrivé·e` : status === "walking" ? `${who} rentre…` : "SafeRoute";
  }, [status, who, notify]);

  async function askNotifications() {
    if (typeof Notification === "undefined") return;
    setNotify((await Notification.requestPermission()) === "granted");
  }

  if (!data) {
    return (
      <div className="screen track track-loading">
        <img src={shield} alt="" className="auth-logo" />
        {error ? (
          <p className="alert alert-error" role="alert">
            <IconAlert size={18} />
            <span>{error}</span>
          </p>
        ) : (
          <p>
            <IconSpinner /> Chargement du suivi…
          </p>
        )}
      </div>
    );
  }

  const position = [data.position.lat, data.position.lng];
  const dest = [data.destination.lat, data.destination.lng];

  return (
    <div className="screen track">
      <div className="map-wrap">
        <MapContainer center={position} zoom={16} className="map" zoomControl={false}>
          <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} maxZoom={TILE_MAX_ZOOM} />
          <FitOnce points={data.route.length ? data.route : [position, dest]} />
          {data.route.length > 1 && (
            <Polyline positions={data.route} pathOptions={{ color: "#1f9d55", weight: 6, opacity: 0.8 }} />
          )}
          <Marker position={dest} icon={endIcon} title="Destination" />
          {status === "walking" && <Marker position={position} icon={userIcon("pedestrian")} zIndexOffset={1000} />}
        </MapContainer>
      </div>

      <section className="sheet track-sheet" aria-live="polite">
        <div className="sheet-handle" />
        <div className="track-head">
          <img src={shield} alt="" />
          <div>
            <small>Suivi SafeRoute</small>
            <h1>
              {status === "arrived"
                ? `${who} est bien arrivé·e`
                : status === "stopped"
                  ? `${who} a arrêté le partage`
                  : `${who} rentre à pied`}
            </h1>
          </div>
        </div>
        <p className="track-dest">Vers {shortLabel(data.destination.label)}</p>

        {status === "arrived" && (
          <div className="track-arrived">
            <span>
              <IconCheck size={34} />
            </span>
            Arrivé·e à destination
          </div>
        )}

        {status === "walking" && (
          <>
            <div className="nav-stats">
              <div className="nav-stat">
                <strong>{formatMinutes(data.remaining_s)}</strong>
                <span>min restantes</span>
              </div>
              <div className="nav-stat">
                <strong>{formatArrival(data.remaining_s)}</strong>
                <span>arrivée prévue</span>
              </div>
            </div>
            <p className={`track-updated ${data.stale ? "stale" : ""}`}>
              {data.stale ? <IconAlert size={16} /> : <span className="live-dot" aria-hidden="true" />}
              Position mise à jour {sinceText(data.seconds_since_update)}
              {data.stale && " : le téléphone ne répond plus pour l'instant."}
            </p>
            {!notify && typeof Notification !== "undefined" && (
              <button type="button" className="btn btn-secondary btn-block" onClick={askNotifications}>
                <IconClock size={18} /> Me prévenir à son arrivée
              </button>
            )}
          </>
        )}
        {error && <p className="share-notice error">{error}</p>}
      </section>
    </div>
  );
}
