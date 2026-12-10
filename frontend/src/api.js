import { Capacitor } from "@capacitor/core";

// Sur une app native (Capacitor), le WebView signale toujours "localhost"
// comme origine, même si le téléphone est ailleurs sur le réseau : il faut
// donc l'IP locale du PC qui fait tourner le backend (même Wi-Fi).
// À adapter si l'IP de ton PC change (vérifier avec `ipconfig` sous Windows).
const DEV_MACHINE_LAN_IP = "10.60.136.152";

// Sur un navigateur (PC ou téléphone via Wi-Fi, ex: Safari iOS), on déduit
// l'adresse du backend à partir de celle utilisée pour charger la page :
// http://localhost:5173 → backend sur localhost ; http://10.x.x.x:5173 →
// backend sur la même IP. Pas besoin de configuration manuelle dans ce cas.
const API_BASE = Capacitor.isNativePlatform()
  ? `http://${DEV_MACHINE_LAN_IP}:8000`
  : `http://${window.location.hostname}:8000`;

export async function geocodeAddress(query) {
  const res = await fetch(`${API_BASE}/geocode?q=${encodeURIComponent(query)}`);
  if (!res.ok) {
    throw new Error(`Adresse introuvable : "${query}"`);
  }
  return res.json();
}

export async function reverseGeocode(lat, lng) {
  const res = await fetch(`${API_BASE}/reverse?lat=${lat}&lng=${lng}`);
  if (!res.ok) {
    throw new Error("Impossible de retrouver l'adresse correspondant à ta position");
  }
  return res.json();
}

export async function fetchRoutes(start, end) {
  const res = await fetch(`${API_BASE}/route`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ start, end }),
  });
  if (!res.ok) {
    throw new Error("Impossible de calculer l'itinéraire");
  }
  return res.json();
}
