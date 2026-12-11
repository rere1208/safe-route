import { useCallback, useEffect, useRef, useState } from "react";
import {
  changePassword as changePasswordRemote,
  deleteAccount as deleteAccountRemote,
  deletePlaceRemote,
  fetchProfile,
  logout as logoutRemote,
  savePlaceRemote,
} from "./api";

// Session : compte connecté ({ mode: "user", token, user, places }) ou
// utilisation sans compte ({ mode: "guest", places }). Les lieux (domicile,
// voiture) sont gardés en local dans les deux cas pour s'afficher tout de
// suite ; avec un compte, le serveur fait foi et les synchronise.
const SESSION_KEY = "saferoute_session";
const GUEST_PLACES_KEY = "saferoute_guest_places";

export const PLACE_KINDS = {
  home: { label: "Domicile", title: "Mon domicile", placeholder: "Adresse de ton domicile" },
  work: { label: "Travail / École", title: "Travail ou école", placeholder: "Adresse du travail ou de l'école" },
  car: { label: "Ma voiture" },
};

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // stockage indisponible (navigation privée) : la session dure le temps de l'onglet
  }
}

function loadSession() {
  const session = readJson(SESSION_KEY);
  if (session?.mode === "user" && session.token) return session;
  if (session?.mode === "guest") return { mode: "guest", places: readJson(GUEST_PLACES_KEY) ?? {} };
  return null;
}

export function useAccount() {
  const [session, setSessionState] = useState(loadSession);
  const sessionRef = useRef(session);

  const setSession = useCallback((next) => {
    sessionRef.current = next;
    setSessionState(next);
    writeJson(SESSION_KEY, next);
    if (next?.mode === "guest") writeJson(GUEST_PLACES_KEY, next.places);
  }, []);

  const token = session?.mode === "user" ? session.token : null;

  // Au lancement, on rafraîchit le profil (lieux modifiés sur un autre
  // appareil). Jeton expiré → retour à la page de connexion. Hors ligne, on
  // garde simplement ce qui est en mémoire.
  useEffect(() => {
    if (!token) return undefined;
    let cancelled = false;
    fetchProfile(token)
      .then((profile) => {
        if (cancelled || sessionRef.current?.token !== token) return;
        setSession({ ...sessionRef.current, user: profile.user, places: profile.places });
      })
      .catch((err) => {
        if (!cancelled && err.status === 401) setSession(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token, setSession]);

  /** Après inscription ou connexion réussie. Les lieux enregistrés sans compte sont repris. */
  const signIn = useCallback(
    async ({ token: newToken, user, places }) => {
      const guestPlaces = readJson(GUEST_PLACES_KEY) ?? {};
      let merged = places ?? {};
      for (const [kind, place] of Object.entries(guestPlaces)) {
        if (merged[kind]) continue;
        try {
          merged = await savePlaceRemote(newToken, kind, place);
        } catch {
          // pas grave : le lieu reste disponible en mode sans compte
        }
      }
      setSession({ mode: "user", token: newToken, user, places: merged });
    },
    [setSession]
  );

  const continueAsGuest = useCallback(() => {
    setSession({ mode: "guest", places: readJson(GUEST_PLACES_KEY) ?? {} });
  }, [setSession]);

  const signOut = useCallback(() => {
    const current = sessionRef.current;
    if (current?.mode === "user") logoutRemote(current.token).catch(() => {});
    setSession(null);
  }, [setSession]);

  const setPlace = useCallback(
    async (kind, { label, lat, lng }) => {
      const current = sessionRef.current;
      if (!current) return;
      const place = { label, lat, lng, saved_at: Date.now() / 1000 };
      const previous = current.places ?? {};
      setSession({ ...current, places: { ...previous, [kind]: place } });
      if (current.mode !== "user") return;
      try {
        const places = await savePlaceRemote(current.token, kind, place);
        setSession({ ...sessionRef.current, places });
      } catch (err) {
        setSession({ ...sessionRef.current, places: previous });
        throw err;
      }
    },
    [setSession]
  );

  const removePlace = useCallback(
    async (kind) => {
      const current = sessionRef.current;
      if (!current) return;
      const previous = current.places ?? {};
      const rest = { ...previous };
      delete rest[kind];
      setSession({ ...current, places: rest });
      if (current.mode !== "user") return;
      try {
        const places = await deletePlaceRemote(current.token, kind);
        setSession({ ...sessionRef.current, places });
      } catch (err) {
        setSession({ ...sessionRef.current, places: previous });
        throw err;
      }
    },
    [setSession]
  );

  const changePassword = useCallback(async (currentPassword, newPassword) => {
    const current = sessionRef.current;
    if (current?.mode !== "user") return;
    await changePasswordRemote(current.token, { currentPassword, newPassword });
  }, []);

  /** Suppression définitive du compte et de ses données sur le serveur. */
  const deleteAccount = useCallback(
    async (password) => {
      const current = sessionRef.current;
      if (current?.mode !== "user") return;
      await deleteAccountRemote(current.token, password);
      setSession(null);
    },
    [setSession]
  );

  return {
    session,
    signIn,
    continueAsGuest,
    signOut,
    setPlace,
    removePlace,
    changePassword,
    deleteAccount,
  };
}

/** « il y a 5 min », « il y a 2 h », « hier »… pour l'heure où l'on s'est garé. */
export function timeAgo(epochSeconds) {
  const minutes = Math.max(0, Math.round((Date.now() / 1000 - epochSeconds) / 60));
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? "hier" : `il y a ${days} jours`;
}

/** Bonjour / Bonsoir selon l'heure. */
export function greeting(date = new Date()) {
  const h = date.getHours();
  return h >= 5 && h < 18 ? "Bonjour" : "Bonsoir";
}
