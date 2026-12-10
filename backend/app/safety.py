import math

import requests

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
LAMP_RADIUS_M = 40  # distance max à un lampadaire pour considérer un point "éclairé"


def _bbox(coordinates, buffer_deg=0.003):
    lats = [c[1] for c in coordinates]
    lngs = [c[0] for c in coordinates]
    return (
        min(lats) - buffer_deg,
        min(lngs) - buffer_deg,
        max(lats) + buffer_deg,
        max(lngs) + buffer_deg,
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


def _fetch_safety_pois(bbox):
    south, west, north, east = bbox
    bbox_str = f"{south},{west},{north},{east}"
    query = (
        "[out:json][timeout:15];"
        f'(node["highway"="street_lamp"]({bbox_str});'
        f'node["amenity"="police"]({bbox_str}););'
        "out;"
    )
    response = requests.post(
        OVERPASS_URL,
        data={"data": query},
        timeout=15,
        headers={"User-Agent": "SafeRoute-EPSI-Demo/1.0"},
    )
    response.raise_for_status()
    elements = response.json().get("elements", [])

    lamps = [e for e in elements if e.get("tags", {}).get("highway") == "street_lamp"]
    police = [e for e in elements if e.get("tags", {}).get("amenity") == "police"]
    return lamps, police


def compute_safety_score(coordinates):
    """Score de sécurité (0-100) basé sur l'éclairage public et la proximité
    d'un commissariat le long du trajet. coordinates: liste de [lng, lat]
    (format GeoJSON renvoyé par OSRM)."""
    try:
        lamps, police = _fetch_safety_pois(_bbox(coordinates))
    except requests.RequestException:
        return 70  # repli neutre si Overpass est indisponible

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
