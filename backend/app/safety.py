"""Score de sûreté d'un trajet piéton, à partir des données OpenStreetMap :

- rues marquées éclairées / non éclairées (tag `lit`) et lampadaires ;
- proximité d'un commissariat ou d'une gendarmerie ;
- passages dans un parc ou un bois, pénalisés la nuit s'ils ne sont pas éclairés.

Les données de la métropole lilloise sont enregistrées dans un fichier
(`data/osm_lille.json.gz`, voir `app/osm_snapshot.py`) : le score est alors
calculé sans dépendre d'Overpass, souvent saturé. Ailleurs, on interroge
Overpass en direct (avec cache et instances de secours).
"""

import gzip
import json
import logging
import math
import time
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from .upstream import TTLCache, UpstreamError, request_json

log = logging.getLogger("saferoute.safety")

# Plusieurs instances publiques d'Overpass : si l'une est saturée ou en panne,
# on essaie la suivante avant de renoncer.
OVERPASS_URLS = (
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
)
OVERPASS_CONNECT_TIMEOUT = 5
OVERPASS_READ_TIMEOUT = 20
# Temps total accordé à Overpass, toutes instances confondues : au-delà, on
# renvoie les trajets sans score plutôt que de faire attendre l'utilisateur.
OVERPASS_BUDGET_S = 25
BBOX_BUFFER_DEG = 0.003
BBOX_PRECISION = 3  # arrondi de la zone (~100 m) pour que le cache serve souvent

SNAPSHOT_PATH = Path(__file__).resolve().parent / "data" / "osm_lille.json.gz"
TIMEZONE = ZoneInfo("Europe/Paris")

LAMP_RADIUS_M = 40  # distance max à un lampadaire pour considérer un point éclairé
STREET_RADIUS_M = 20  # distance max à une rue dont on connaît l'éclairage
POLICE_SHOW_RADIUS_M = 800
SAMPLE_SPACING_M = 20
MAX_SAMPLES = 200
UNKNOWN_LIGHTING = 0.35  # rue sans information : plutôt mal éclairée
MAX_DARK_AREA_DEG = 0.03  # on ignore les très grands bois dont le rectangle couvrirait des quartiers
NIGHT_START_H = 20
NIGHT_END_H = 7

LIT_YES = {"yes", "24/7", "automatic", "limited", "interval", "sunset-sunrise", "dusk-dawn"}
LIT_NO = {"no", "disused"}

# Données téléchargées à la demande (hors zone enregistrée) : 1 h de cache.
_poi_cache = TTLCache(ttl_seconds=3600, maxsize=128)


# --- Géométrie --------------------------------------------------------------

def _haversine_m(lat1, lng1, lat2, lng2):
    r = 6371000
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _bbox(coordinate_lists, buffer_deg=BBOX_BUFFER_DEG):
    """Rectangle englobant (sud, ouest, nord, est) de tracés GeoJSON ([lng, lat]),
    élargi et arrondi vers l'extérieur."""
    lats = [c[1] for coords in coordinate_lists for c in coords]
    lngs = [c[0] for coords in coordinate_lists for c in coords]
    factor = 10**BBOX_PRECISION
    return (
        math.floor((min(lats) - buffer_deg) * factor) / factor,
        math.floor((min(lngs) - buffer_deg) * factor) / factor,
        math.ceil((max(lats) + buffer_deg) * factor) / factor,
        math.ceil((max(lngs) + buffer_deg) * factor) / factor,
    )


def _densify(points, spacing_m):
    """Points intermédiaires tous les `spacing_m` mètres le long d'une ligne
    de (lat, lng)."""
    if len(points) < 2:
        return list(points)
    out = [points[0]]
    for (lat1, lng1), (lat2, lng2) in zip(points, points[1:]):
        seg = _haversine_m(lat1, lng1, lat2, lng2)
        steps = max(1, int(seg // spacing_m))
        for i in range(1, steps + 1):
            t = i / steps
            out.append((lat1 + (lat2 - lat1) * t, lng1 + (lng2 - lng1) * t))
    return out


def _sample_route(coordinates):
    """Points du trajet (GeoJSON [lng, lat]) régulièrement espacés."""
    points = [(lat, lng) for lng, lat in coordinates]
    total = sum(_haversine_m(*a, *b) for a, b in zip(points, points[1:]))
    spacing = max(SAMPLE_SPACING_M, total / MAX_SAMPLES)
    return _densify(points, spacing)


class PointGrid:
    """Index spatial simple : points rangés par cases de ~100 m, pour trouver
    vite les voisins d'un point parmi des milliers."""

    CELL_DEG = 0.001

    def __init__(self, points):
        self.cells = {}
        for p in points:
            self.cells.setdefault(self._key(p[0], p[1]), []).append(p)

    def _key(self, lat, lng):
        return (int(math.floor(lat / self.CELL_DEG)), int(math.floor(lng / self.CELL_DEG)))

    def near(self, lat, lng, radius_m):
        """Points à moins de radius_m mètres, avec leur distance."""
        ci, cj = self._key(lat, lng)
        reach_i = int(radius_m / 111000 / self.CELL_DEG) + 1
        reach_j = int(radius_m / (111000 * math.cos(math.radians(lat))) / self.CELL_DEG) + 1
        found = []
        for i in range(ci - reach_i, ci + reach_i + 1):
            for j in range(cj - reach_j, cj + reach_j + 1):
                for p in self.cells.get((i, j), ()):
                    d = _haversine_m(lat, lng, p[0], p[1])
                    if d <= radius_m:
                        found.append((d, p))
        return found

    def nearest(self, lat, lng, radius_m):
        found = self.near(lat, lng, radius_m)
        return min(d for d, _ in found) if found else None


class SafetyData:
    """Données utiles au score dans une zone, indexées pour des recherches rapides."""

    def __init__(
        self, *, lamps=(), police=(), lit=(), unlit=(), dark_areas=(), bbox=None, generated_at=None
    ):
        self.bbox = tuple(bbox) if bbox else None
        self.generated_at = generated_at
        self.lamps = PointGrid([tuple(p[:2]) for p in lamps])
        self.police = [(p[0], p[1], p[2] if len(p) > 2 else "") for p in police]
        self.lit = PointGrid([tuple(p[:2]) for p in lit])
        self.unlit = PointGrid([tuple(p[:2]) for p in unlit])
        self.dark_areas = [
            tuple(a)
            for a in dark_areas
            if a[2] - a[0] <= MAX_DARK_AREA_DEG and a[3] - a[1] <= MAX_DARK_AREA_DEG
        ]
        self.counts = {
            "lamps": len(lamps),
            "police": len(self.police),
            "lit": len(lit),
            "unlit": len(unlit),
            "dark_areas": len(self.dark_areas),
        }

    def covers(self, bbox):
        if not self.bbox:
            return False
        s, w, n, e = self.bbox
        return bbox[0] >= s and bbox[1] >= w and bbox[2] <= n and bbox[3] <= e

    def lighting_at(self, lat, lng):
        """1 = éclairé, 0 = non éclairé, UNKNOWN_LIGHTING = pas d'information."""
        d_lit = self.lit.nearest(lat, lng, STREET_RADIUS_M)
        d_unlit = self.unlit.nearest(lat, lng, STREET_RADIUS_M)
        if d_lit is not None or d_unlit is not None:
            if d_unlit is None or (d_lit is not None and d_lit <= d_unlit):
                return 1.0
            return 0.0
        if self.lamps.nearest(lat, lng, LAMP_RADIUS_M) is not None:
            return 1.0
        return UNKNOWN_LIGHTING

    def in_dark_area(self, lat, lng):
        return next(
            (a for a in self.dark_areas if a[0] <= lat <= a[2] and a[1] <= lng <= a[3]),
            None,
        )


# --- Lecture des données OpenStreetMap ---------------------------------------

def overpass_query(bbox, timeout_s=25):
    s, w, n, e = bbox
    b = f"{s},{w},{n},{e}"
    return (
        f"[out:json][timeout:{timeout_s}];("
        f'node["highway"="street_lamp"]({b});'
        f'nwr["amenity"="police"]({b});'
        f'way["highway"]["lit"]({b});'
        f'way["leisure"="park"]({b});'
        f'way["landuse"="forest"]({b});'
        f'way["natural"="wood"]({b});'
        ");out geom;"
    )


def _center(element):
    if "lat" in element and "lon" in element:
        return element["lat"], element["lon"]
    b = element.get("bounds")
    if b:
        return (b["minlat"] + b["maxlat"]) / 2, (b["minlon"] + b["maxlon"]) / 2
    return None


def _r5(value):
    return round(value, 5)


def parse_overpass(elements):
    """Éléments Overpass (`out geom`) → listes compactes (coordonnées arrondies
    à ~1 m), prêtes pour SafetyData ou pour le fichier de données."""
    lamps, police, lit, unlit, dark = [], [], [], [], []
    for e in elements:
        tags = e.get("tags", {})
        if tags.get("highway") == "street_lamp" and e.get("type") == "node":
            lamps.append([_r5(e["lat"]), _r5(e["lon"])])
        elif tags.get("amenity") == "police":
            c = _center(e)
            if c:
                police.append([_r5(c[0]), _r5(c[1]), tags.get("name", "")])
        elif "highway" in tags and "lit" in tags and e.get("geometry"):
            value = tags["lit"].lower()
            target = lit if value in LIT_YES else unlit if value in LIT_NO else None
            if target is None:
                continue
            line = [(g["lat"], g["lon"]) for g in e["geometry"]]
            target.extend([_r5(lat), _r5(lng)] for lat, lng in _densify(line, 15))
        elif (
            tags.get("leisure") == "park"
            or tags.get("landuse") == "forest"
            or tags.get("natural") == "wood"
        ) and e.get("bounds"):
            b = e["bounds"]
            dark.append(
                [_r5(b["minlat"]), _r5(b["minlon"]), _r5(b["maxlat"]), _r5(b["maxlon"]), tags.get("name", "")]
            )
    return {"lamps": lamps, "police": police, "lit": lit, "unlit": unlit, "dark_areas": dark}


# --- Sources de données -----------------------------------------------------

_snapshot_state = {"loaded": False, "data": None}


def load_snapshot():
    """Données enregistrées de la métropole lilloise (chargées une seule fois)."""
    if not _snapshot_state["loaded"]:
        _snapshot_state["loaded"] = True
        try:
            with gzip.open(SNAPSHOT_PATH, "rt", encoding="utf-8") as f:
                raw = json.load(f)
            _snapshot_state["data"] = SafetyData(**raw)
            log.info("Données de sûreté chargées : %s", _snapshot_state["data"].counts)
        except FileNotFoundError:
            log.warning("Pas de fichier %s : score via Overpass uniquement.", SNAPSHOT_PATH.name)
        except (OSError, ValueError, TypeError) as exc:
            log.error("Fichier de données de sûreté illisible (%s) : ignoré.", exc)
    return _snapshot_state["data"]


def snapshot_info():
    data = load_snapshot()
    if data is None:
        return None
    return {"bbox": data.bbox, "generated_at": data.generated_at, "counts": data.counts}


def fetch_overpass(bbox, *, timeout_s=None, budget_s=OVERPASS_BUDGET_S):
    """Éléments bruts d'Overpass pour la zone, en essayant chaque instance
    tant que le budget de temps le permet. Lève UpstreamError en cas d'échec."""
    query = overpass_query(bbox, timeout_s or 15)
    read_timeout = timeout_s or OVERPASS_READ_TIMEOUT
    last_error = None
    deadline = time.monotonic() + budget_s
    for url in OVERPASS_URLS:
        remaining = deadline - time.monotonic()
        if remaining < 2:
            break
        try:
            payload = request_json(
                "Overpass",
                "POST",
                url,
                data={"data": query},
                timeout=(OVERPASS_CONNECT_TIMEOUT, min(read_timeout, remaining)),
            )
        except UpstreamError as exc:
            last_error = exc
            continue
        # Une instance en panne peut répondre 200 avec une page d'erreur ou
        # un JSON sans "elements" : on passe alors à la suivante.
        if not isinstance(payload, dict) or "elements" not in payload:
            last_error = UpstreamError("Overpass", "réponse inattendue")
            continue
        return payload["elements"]
    raise last_error or UpstreamError("Overpass", "aucune instance disponible")


def safety_data_for(bbox):
    """Données pour la zone : fichier local s'il la couvre, sinon Overpass."""
    snapshot = load_snapshot()
    if snapshot is not None and snapshot.covers(bbox):
        return snapshot
    cached = _poi_cache.get(bbox)
    if cached is not None:
        return cached
    data = SafetyData(**parse_overpass(fetch_overpass(bbox)))
    _poi_cache.set(bbox, data)
    return data


# --- Score ------------------------------------------------------------------

def is_night(hour):
    return hour >= NIGHT_START_H or hour < NIGHT_END_H


def current_hour():
    return datetime.now(TIMEZONE).hour


def _runs(samples, flags):
    """Portions continues du trajet où flags est vrai, en listes de [lat, lng]."""
    runs, current = [], []
    for point, flag in zip(samples, flags):
        if flag:
            current.append([round(point[0], 6), round(point[1], 6)])
        elif current:
            runs.append(current)
            current = []
    if current:
        runs.append(current)
    return [r for r in runs if len(r) >= 2]


def score_route(coordinates, data, night):
    """Score (20-98) et explications pour un tracé GeoJSON ([lng, lat])."""
    samples = _sample_route(coordinates)
    lighting = [data.lighting_at(lat, lng) for lat, lng in samples]
    dark = [
        light < 1 and data.in_dark_area(lat, lng) is not None
        for (lat, lng), light in zip(samples, lighting)
    ]
    lit_ratio = sum(lighting) / len(samples)
    dark_ratio = sum(dark) / len(samples)

    police = sorted(
        (min(_haversine_m(lat, lng, p_lat, p_lng) for lat, lng in samples), p_lat, p_lng, name)
        for p_lat, p_lng, name in data.police
    )
    nearest_police = police[0][0] if police else None
    police_bonus = max(0.0, 8 - nearest_police / 250) if nearest_police is not None else 0.0

    if night:
        # La nuit, l'éclairage compte double et les parcs sombres sont à éviter.
        score = 30 + 55 * lit_ratio - 30 * dark_ratio + police_bonus
    else:
        score = 55 + 30 * lit_ratio - 5 * dark_ratio + police_bonus

    # Éléments affichés sur la carte pour expliquer le score.
    lamps = {}
    for lat, lng in samples:
        for _, p in data.lamps.near(lat, lng, LAMP_RADIUS_M):
            lamps[p] = True
        if len(lamps) >= 300:
            break

    return {
        "score": round(min(98, max(20, score))),
        "lit_ratio": round(lit_ratio, 2),
        "dark_ratio": round(dark_ratio, 2),
        "nearest_police_m": round(nearest_police) if nearest_police is not None else None,
        "lamps": [list(p) for p in lamps],
        "police": [
            {"lat": p_lat, "lng": p_lng, "name": name or "Commissariat", "distance_m": round(d)}
            for d, p_lat, p_lng, name in police[:3]
            if d <= POLICE_SHOW_RADIUS_M
        ],
        "unlit_segments": _runs(samples, [light == 0 for light in lighting]),
        "dark_segments": _runs(samples, dark),
    }


def compute_safety(coordinate_lists, night):
    """Score détaillé de chaque tracé, ou None si les données de sûreté sont
    indisponibles : mieux vaut l'afficher clairement que d'inventer un score."""
    if not coordinate_lists:
        return []
    try:
        data = safety_data_for(_bbox(coordinate_lists))
    except UpstreamError:
        return None
    return [score_route(coords, data, night) for coords in coordinate_lists]
