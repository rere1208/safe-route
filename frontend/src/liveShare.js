import { useCallback, useEffect, useRef, useState } from "react";
import { PUBLIC_URL, createShare, updateShare } from "./api";

const UPDATE_EVERY_MS = 15000;

function shareLink(id) {
  return `${PUBLIC_URL}/?suivi=${encodeURIComponent(id)}`;
}

/** Envoie le lien par la feuille de partage du téléphone, sinon le copie. */
export async function sendLink(url, name) {
  const text = `${name ? `${name} rentre` : "Je rentre"} à pied avec SafeRoute : suis le trajet en direct.`;
  if (navigator.share) {
    try {
      await navigator.share({ title: "Suivi SafeRoute", text, url });
      return "shared";
    } catch (err) {
      if (err?.name === "AbortError") return "cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}

/**
 * Partage du trajet en direct : création du lien, puis envoi de la position
 * toutes les 15 s (et immédiatement à l'arrivée). Le partage s'arrête quand
 * on quitte la navigation.
 */
export function useLiveShare({ route, destination, position, remainingSeconds, arrived, name }) {
  const [share, setShare] = useState(null); // { id, secret, url }
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef({ position, remainingSeconds, arrived });
  useEffect(() => {
    latest.current = { position, remainingSeconds, arrived };
  });

  const available = Boolean(PUBLIC_URL);

  const start = useCallback(async () => {
    if (share) return sendLink(share.url, name);
    setError("");
    setStarting(true);
    try {
      const created = await createShare({
        name: name ?? "",
        destination,
        position: latest.current.position,
        remaining_s: Math.round(latest.current.remainingSeconds),
        route: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      });
      const next = { ...created, url: shareLink(created.id) };
      setShare(next);
      return sendLink(next.url, name);
    } catch (err) {
      setError(err.message || "Partage impossible pour le moment.");
      return "failed";
    } finally {
      setStarting(false);
    }
  }, [share, name, destination, route]);

  // Mises à jour régulières de la position.
  useEffect(() => {
    if (!share) return undefined;
    const send = () => {
      const { position: p, remainingSeconds: r, arrived: done } = latest.current;
      updateShare(share.id, share.secret, {
        position: { lat: p.lat, lng: p.lng },
        remaining_s: Math.max(0, Math.round(r)),
        status: done ? "arrived" : "walking",
      }).catch(() => {});
    };
    send();
    const timer = setInterval(send, UPDATE_EVERY_MS);
    return () => clearInterval(timer);
  }, [share]);

  // Arrivée : prévenir tout de suite le proche.
  useEffect(() => {
    if (!share || !arrived) return;
    const { position: p } = latest.current;
    updateShare(share.id, share.secret, {
      position: { lat: p.lat, lng: p.lng },
      remaining_s: 0,
      status: "arrived",
    }).catch(() => {});
  }, [share, arrived]);

  // Fin de la navigation sans être arrivé : le proche voit « arrêté ».
  useEffect(() => {
    if (!share) return undefined;
    return () => {
      const { position: p, arrived: done } = latest.current;
      if (done) return;
      updateShare(
        share.id,
        share.secret,
        { position: { lat: p.lat, lng: p.lng }, remaining_s: 0, status: "stopped" },
        { keepalive: true }
      ).catch(() => {});
    };
  }, [share]);

  return { available, share, starting, error, start };
}
