// Outils géographiques partagés (distances, position sur un tracé) et
// messages d'erreur GPS en français.

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dphi = toRad(lat2 - lat1);
  const dlambda = toRad(lng2 - lng1);
  const a =
    Math.sin(dphi / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dlambda / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Distance (m) d'un point au tracé, mesurée jusqu'au segment le plus proche
 * et pas seulement jusqu'au sommet le plus proche : sur une longue rue
 * droite, OSRM ne fournit que deux sommets très éloignés.
 * coordinates: liste de [lng, lat] (GeoJSON).
 */
export function distanceToRouteMeters(coordinates, lat, lng) {
  if (coordinates.length === 0) return Infinity;
  if (coordinates.length === 1) {
    const [clng, clat] = coordinates[0];
    return haversineMeters(lat, lng, clat, clng);
  }

  // Projection plane locale (équirectangulaire), largement assez précise
  // à l'échelle d'une rue.
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.cos((lat * Math.PI) / 180);
  const toXY = ([plng, plat]) => [(plng - lng) * mPerDegLng, (plat - lat) * mPerDegLat];

  let best = Infinity;
  for (let i = 0; i < coordinates.length - 1; i++) {
    const [ax, ay] = toXY(coordinates[i]);
    const [bx, by] = toXY(coordinates[i + 1]);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    const px = ax + t * dx;
    const py = ay + t * dy;
    best = Math.min(best, Math.hypot(px, py));
  }
  return best;
}

/** Message compréhensible pour une erreur de géolocalisation (web ou Capacitor). */
export function geolocationErrorMessage(err) {
  const raw = `${err?.message ?? ""} ${err?.code ?? ""}`.toLowerCase();
  if (err?.code === 1 || raw.includes("denied") || raw.includes("permission")) {
    return "Accès à la position refusé. Autorise la localisation pour SafeRoute dans les réglages.";
  }
  if (err?.code === 3 || raw.includes("timeout") || raw.includes("timed out")) {
    return "La position GPS met trop de temps à arriver. Réessaie à l'extérieur ou près d'une fenêtre.";
  }
  if (raw.includes("disabled") || raw.includes("not enabled") || raw.includes("services")) {
    return "La localisation est désactivée sur l'appareil. Active-la puis réessaie.";
  }
  return "Position indisponible pour le moment.";
}
