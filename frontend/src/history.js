// Derniers trajets calculés, gardés sur l'appareil pour les relancer d'un
// toucher depuis l'accueil.
const STORAGE_KEY = "saferoute_history";
const MAX_ITEMS = 5;

function samePlace(a, b) {
  return Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5;
}

export function loadHistory() {
  try {
    const items = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(items) ? items.filter((i) => i?.from && i?.to) : [];
  } catch {
    return [];
  }
}

export function addToHistory(from, to) {
  const pick = ({ label, lat, lng }) => ({ label, lat, lng });
  const entry = { from: pick(from), to: pick(to) };
  const items = [
    entry,
    ...loadHistory().filter((i) => !(samePlace(i.from, from) && samePlace(i.to, to))),
  ].slice(0, MAX_ITEMS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // stockage indisponible : l'historique n'est simplement pas conservé
  }
  return items;
}

export function clearHistory() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // rien à faire
  }
}

/** Libellé court d'une adresse Nominatim : "Place X, Quartier, Ville, …" → "Place X, Quartier". */
export function shortLabel(label = "") {
  return label.split(",").slice(0, 2).join(",").trim() || label;
}
