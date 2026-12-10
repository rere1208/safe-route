// Couleur et libellé de chaque type de trajet renvoyé par le backend.
// Couleurs en hexadécimal (et non en variables CSS) car Leaflet les écrit
// directement dans les attributs SVG des tracés.
export const ROUTE_STYLE = {
  safe: { color: "#1f9d55", label: "Le plus sûr" },
  fast: { color: "#e5484d", label: "Le plus rapide" },
  alt: { color: "#f2a20c", label: "Alternatif" },
};

export function routeStyle(type) {
  return ROUTE_STYLE[type] ?? { color: "#8a9a91", label: "Trajet" };
}

/** Coordonnées Leaflet [lat, lng] d'un tracé GeoJSON ([lng, lat]). */
export function toLatLngs(route) {
  return route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
}
