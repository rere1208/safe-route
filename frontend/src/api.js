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
    if (typeof body?.detail === "string") return body.detail;
    // Erreur de validation FastAPI : on ne garde que nos messages en français
    // (« Value error, … »), pas les messages techniques de pydantic.
    const first = Array.isArray(body?.detail) ? body.detail[0]?.msg : null;
    return typeof first === "string" && first.startsWith("Value error, ")
      ? first.slice("Value error, ".length)
      : null;
  } catch {
    return null;
  }
}

/**
 * Appel au backend avec délai maximal et messages d'erreur compréhensibles.
 * `signal` permet à l'appelant d'annuler (ex: autocomplétion dépassée) :
 * l'erreur levée est alors une AbortError, à ignorer (voir isAbortError).
 */
export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request(
  path,
  {
    method = "GET",
    body,
    signal,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    notFound,
    token,
    headers: extraHeaders,
    keepalive = false,
  } = {}
) {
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
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...extraHeaders,
      },
      // keepalive : la requête part même si la page se ferme (fin de partage).
      keepalive,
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
    return res.status === 204 ? null : res.json();
  }

  const detail = await readDetail(res);
  if (res.status === 404) {
    throw new ApiError(notFound ?? detail ?? "Introuvable.", 404);
  }
  if (res.status === 422) {
    throw new ApiError(detail ?? "Requête invalide : vérifie les informations saisies.", 422);
  }
  throw new ApiError(
    detail ?? `Erreur du serveur (${res.status}). Réessaie dans un instant.`,
    res.status
  );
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
    // L'heure locale permet au serveur d'adapter le score (de nuit : éclairage
    // et parcs comptent davantage).
    body: { start, end, hour: new Date().getHours() },
    signal,
    timeoutMs: ROUTE_TIMEOUT_MS,
  });
}

// --- Compte ----------------------------------------------------------------

export function register({ name, email, password }) {
  return request("/auth/register", { method: "POST", body: { name, email, password } });
}

export function login({ email, password }) {
  return request("/auth/login", { method: "POST", body: { email, password } });
}

export function logout(token) {
  return request("/auth/logout", { method: "POST", token, timeoutMs: 5000 });
}

export function forgotPassword(email) {
  return request("/auth/forgot", { method: "POST", body: { email } });
}

export function resetPassword({ email, code, newPassword }) {
  return request("/auth/reset", {
    method: "POST",
    body: { email, code, new_password: newPassword },
  });
}

export function changePassword(token, { currentPassword, newPassword }) {
  return request("/me/password", {
    method: "POST",
    body: { current_password: currentPassword, new_password: newPassword },
    token,
  });
}

export function deleteAccount(token, password) {
  return request("/me", { method: "DELETE", body: { password }, token });
}

export function fetchProfile(token) {
  return request("/me", { token });
}

export function savePlaceRemote(token, kind, { label, lat, lng }) {
  return request(`/me/places/${kind}`, { method: "PUT", body: { label, lat, lng }, token });
}

export function deletePlaceRemote(token, kind) {
  return request(`/me/places/${kind}`, { method: "DELETE", token });
}

// --- Partage de trajet en direct --------------------------------------------

export function createShare(body) {
  return request("/share", { method: "POST", body });
}

export function updateShare(id, secret, body, { keepalive = false } = {}) {
  return request(`/share/${encodeURIComponent(id)}`, {
    method: "PUT",
    body,
    headers: { "X-Share-Key": secret },
    keepalive,
    timeoutMs: 10000,
  });
}

export function fetchShare(id, { signal } = {}) {
  return request(`/share/${encodeURIComponent(id)}`, {
    signal,
    notFound: "Ce suivi est terminé ou a expiré.",
  });
}

// Adresse publique de l'appli, pour les liens de suivi envoyés à un proche.
// Dans l'app native, l'origine est "localhost" : il faut VITE_PUBLIC_URL.
export const PUBLIC_URL =
  trimUrl(import.meta.env.VITE_PUBLIC_URL) ??
  (Capacitor.isNativePlatform() ? null : window.location.origin);
