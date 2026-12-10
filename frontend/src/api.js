import { Capacitor } from "@capacitor/core";

// Adresse du backend, configurable sans toucher au code via la variable
// VITE_API_URL (fichier frontend/.env.local, voir .env.example). Elle est lue
// au moment du build : après l'avoir changée, relancer `npm run build` puis
// `npx cap sync android` pour l'app native.
const CONFIGURED_API_URL = import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, "");

// Sur une app native (Capacitor), le WebView signale toujours "localhost"
// comme origine, même si le téléphone est ailleurs sur le réseau : on ne peut
// rien en déduire, VITE_API_URL est donc obligatoire dans ce cas.
// Sur un navigateur (PC ou téléphone via Wi-Fi, ex: Safari iOS), on déduit
// l'adresse du backend à partir de celle utilisée pour charger la page :
// http://localhost:5173 → backend sur localhost ; http://10.x.x.x:5173 →
// backend sur la même IP. Pas besoin de configuration dans ce cas.
const API_BASE =
  CONFIGURED_API_URL ||
  (Capacitor.isNativePlatform() ? null : `http://${window.location.hostname}:8000`);

if (!API_BASE) {
  console.error(
    "VITE_API_URL n'est pas défini : l'app native ne sait pas où joindre le backend. " +
      "Renseigne-le dans frontend/.env.local (voir .env.example), puis rebuild."
  );
}

function apiUrl(path) {
  if (!API_BASE) {
    throw new Error("Serveur non configuré (VITE_API_URL manquant).");
  }
  return `${API_BASE}${path}`;
}

export async function geocodeAddress(query) {
  const res = await fetch(apiUrl(`/geocode?q=${encodeURIComponent(query)}`));
  if (!res.ok) {
    throw new Error(`Adresse introuvable : "${query}"`);
  }
  return res.json();
}

export async function reverseGeocode(lat, lng) {
  const res = await fetch(apiUrl(`/reverse?lat=${lat}&lng=${lng}`));
  if (!res.ok) {
    throw new Error("Impossible de retrouver l'adresse correspondant à ta position");
  }
  return res.json();
}

export async function fetchRoutes(start, end) {
  const res = await fetch(apiUrl(`/route`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ start, end }),
  });
  if (!res.ok) {
    throw new Error("Impossible de calculer l'itinéraire");
  }
  return res.json();
}
