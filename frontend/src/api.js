import { Capacitor } from "@capacitor/core";

const trimUrl = (url) => url?.trim().replace(/\/+$/, "") || null;

// Adresse du backend.
// - App native (Capacitor) : le WebView signale toujours "localhost" comme
//   origine, on ne peut rien en déduire. VITE_API_URL (frontend/.env.local,
//   voir .env.example) est donc obligatoire. Elle est lue au moment du build :
//   après l'avoir changée, relancer `npm run build` puis `npx cap sync android`.
// - Navigateur (PC, ou iPhone/Android via Safari/Chrome en Wi-Fi) : on passe
//   par /api, relayé vers le backend par le serveur Vite (voir vite.config.js).
//   Même adresse que la page, donc ça marche aussi en https sans contenu
//   mixte. VITE_WEB_API_URL permet de viser un autre serveur si besoin.
const API_BASE = Capacitor.isNativePlatform()
  ? trimUrl(import.meta.env.VITE_API_URL)
  : trimUrl(import.meta.env.VITE_WEB_API_URL) ?? "/api";

if (!API_BASE) {
  console.error(
    "VITE_API_URL n'est pas défini : l'app native ne sait pas où joindre le backend. " +
      "Renseigne-le dans frontend/.env.local (voir .env.example), puis rebuild."
  );
}

const DEFAULT_TIMEOUT_MS = 15000;
// Le calcul d'itinéraire enchaîne plusieurs services (OSRM, Overpass) : on
// lui laisse plus de temps avant d'abandonner.
const ROUTE_TIMEOUT_MS = 45000;

export function isAbortError(err) {
  return err?.name === "AbortError";
}

async function readDetail(res) {
  try {
    const body = await res.json();
    return typeof body?.detail === "string" ? body.detail : null;
  } catch {
    return null;
  }
}

/**
 * Appel au backend avec délai maximal et messages d'erreur compréhensibles.
 * `signal` permet à l'appelant d'annuler (ex: autocomplétion dépassée) :
 * l'erreur levée est alors une AbortError, à ignorer (voir isAbortError).
 */
async function request(path, { method = "GET", body, signal, timeoutMs = DEFAULT_TIMEOUT_MS, notFound } = {}) {
  if (!API_BASE) {
    throw new Error("Serveur non configuré (VITE_API_URL manquant).");
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener("abort", forwardAbort);

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new Error("Le serveur met trop de temps à répondre. Réessaie dans un instant.");
    }
    if (signal?.aborted || isAbortError(err)) {
      throw err;
    }
    throw new Error(
      navigator.onLine === false
        ? "Pas de connexion Internet. Vérifie ton réseau puis réessaie."
        : "Impossible de joindre le serveur SafeRoute. Vérifie ta connexion (et que le backend est lancé)."
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  }

  if (res.ok) {
    return res.json();
  }

  const detail = await readDetail(res);
  if (res.status === 404) {
    throw new Error(notFound ?? detail ?? "Introuvable.");
  }
  if (res.status === 422) {
    throw new Error("Requête invalide : vérifie les informations saisies.");
  }
  throw new Error(detail ?? `Erreur du serveur (${res.status}). Réessaie dans un instant.`);
}

export function geocodeAddress(query, { signal } = {}) {
  return request(`/geocode?q=${encodeURIComponent(query.trim())}`, {
    signal,
    notFound: `Adresse introuvable : "${query.trim()}"`,
  });
}

export function reverseGeocode(lat, lng) {
  return request(`/reverse?lat=${lat}&lng=${lng}`, {
    notFound: "Impossible de retrouver l'adresse correspondant à ta position",
  });
}

export function fetchRoutes(start, end, { signal } = {}) {
  return request("/route", {
    method: "POST",
    body: { start, end },
    signal,
    timeoutMs: ROUTE_TIMEOUT_MS,
  });
}
