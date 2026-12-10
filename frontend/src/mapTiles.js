// Fond de carte commun à tous les écrans.
// Les tuiles CARTO (basemaps.cartocdn.com) exigent désormais une clé d'API et
// renvoient une image "API KEY REQUIRED" : on utilise les tuiles standard
// d'OpenStreetMap, gratuites pour un usage modéré (attribution obligatoire).
export const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
export const TILE_MAX_ZOOM = 19;
