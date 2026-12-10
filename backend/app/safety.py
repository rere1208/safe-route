import math
import time

from .upstream import TTLCache, UpstreamError, request_json

# Plusieurs instances publiques d'Overpass : si la première est saturée ou en
# panne, on essaie la suivante avant de renoncer.
OVERPASS_URLS = (
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
)
OVERPASS_CONNECT_TIMEOUT = 5
OVERPASS_READ_TIMEOUT = 20
# Temps total accordé à Overpass, toutes instances confondues : au-delà, on
# renvoie les trajets sans score plutôt que de faire attendre l'utilisateur.
OVERPASS_BUDGET_S = 25
LAMP_RADIUS_M = 40  # distance max à un lampadaire pour considérer un point "éclairé"
BBOX_BUFFER_DEG = 0.003
BBOX_PRECISION = 3  # arrondi de la zone (~100 m) pour que le cache serve souvent

# Les lampadaires et commissariats bougent rarement : 1 h de cache suffit.
_poi_cache = TTLCache(ttl_seconds=3600, maxsize=128)


def _bbox(coordinate_lists, buffer_deg=BBOX_BUFFER_DEG):
    """Rectangle englobant de plusieurs tracés GeoJSON ([lng, lat]), élargi et
    arrondi vers l'extérieur."""
    lats = [c[1] for coords in coordinate_lists for c in coords]
    lngs = [c[0] for coords in coordinate_lists for c in coords]
    factor = 10**BBOX_PRECISION
    return (
        math.floor((min(lats) - buffer_deg) * factor) / factor,
        math.floor((min(lngs) - buffer_deg) * factor) / factor,
        math.ceil((max(lats) + buffer_deg) * factor) / factor,
        math.ceil((max(lngs) + buffer_deg) * factor) / factor,
    )


def _haversine_m(lat1, lng1, lat2, lng2):
    r = 6371000
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _sample_points(coordinates, max_samples=30):
    step = max(1, len(coordinates) // max_samples)
    return coordinates[::step] or coordinates


def fetch_safety_pois(bbox):
    """Lampadaires et commissariats dans la zone, via Overpass (avec cache et
    instances de secours). Lève UpstreamError si aucune instance ne répond."""
    cached = _poi_cache.get(bbox)
    if cached is not None:
        return cached

    south, west, north, east = bbox
    bbox_str = f"{south},{west},{north},{east}"
    query = (
        "[out:json][timeout:15];"
        f'(node["highway"="street_lamp"]({bbox_str});'
        f'node["amenity"="police"]({bbox_str}););'
        "out;"
    )

    last_error = None
    deadline = time.monotonic() + OVERPASS_BUDGET_S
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
                timeout=(OVERPASS_CONNECT_TIMEOUT, min(OVERPASS_READ_TIMEOUT, remaining)),
            )
        except UpstreamError as exc:
            last_error = exc
            continue

        # Une instance en panne peut répondre 200 avec une page d'erreur ou
        # un JSON sans "elements" : on passe alors à la suivante.
        if not isinstance(payload, dict) or "elements" not in payload:
            last_error = UpstreamError("Overpass", "réponse inattendue")
            continue

        elements = payload["elements"]
        lamps = [e for e in elements if e.get("tags", {}).get("highway") == "street_lamp"]
        police = [e for e in elements if e.get("tags", {}).get("amenity") == "police"]
        result = (lamps, police)
        _poi_cache.set(bbox, result)
        return result

    raise last_error or UpstreamError("Overpass", "aucune instance disponible")


def score_route(coordinates, lamps, police):
    """Score de sécurité (20-98) basé sur l'éclairage public et la proximité
    d'un commissariat le long du trajet. coordinates: liste de [lng, lat]
    (format GeoJSON renvoyé par OSRM)."""
    samples = _sample_points(coordinates)

    if lamps:
        lit_count = sum(
            1
            for lng, lat in samples
            if min(_haversine_m(lat, lng, l["lat"], l["lon"]) for l in lamps) <= LAMP_RADIUS_M
        )
        lighting_ratio = lit_count / len(samples)
    else:
        lighting_ratio = 0.0

    if police:
        mid_lng, mid_lat = samples[len(samples) // 2]
        nearest_police_m = min(_haversine_m(mid_lat, mid_lng, p["lat"], p["lon"]) for p in police)
        police_bonus = max(0, 10 - nearest_police_m / 200)
    else:
        police_bonus = 0

    score = 45 + 45 * lighting_ratio + police_bonus
    return round(min(98, max(20, score)))


def compute_safety_scores(coordinate_lists):
    """Score de chaque tracé, en une seule requête Overpass pour tous.
    Renvoie None si les données de sécurité sont indisponibles : mieux vaut
    l'afficher clairement que d'inventer un score."""
    if not coordinate_lists:
        return []
    try:
        lamps, police = fetch_safety_pois(_bbox(coordinate_lists))
    except UpstreamError:
        return None
    return [score_route(coords, lamps, police) for coords in coordinate_lists]
