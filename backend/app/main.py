import math

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import requests

from .safety import compute_safety_score

app = FastAPI(title="Safe Route API")

# Autoriser le frontend web (Vite, port variable), l'app native Capacitor
# (qui sert son contenu depuis https://localhost sur Android/iOS), et l'accès
# depuis un autre appareil du même réseau local (ex: test sur iPhone via Wi-Fi).
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"https?://(localhost|\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})(:\d+)?",
    allow_methods=["*"],
    allow_headers=["*"],
)

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"
OSRM_URL = "https://router.project-osrm.org/route/v1/foot"
USER_AGENT = "SafeRoute-EPSI-Demo/1.0"


class LatLng(BaseModel):
    lat: float
    lng: float


class RouteRequest(BaseModel):
    start: LatLng
    end: LatLng


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/geocode")
def geocode(q: str):
    response = requests.get(
        NOMINATIM_URL,
        params={"q": q, "format": "json", "limit": 5},
        headers={"User-Agent": USER_AGENT},
    )
    response.raise_for_status()
    results = response.json()

    if not results:
        raise HTTPException(status_code=404, detail="Adresse introuvable")

    return [
        {
            "label": item["display_name"],
            "lat": float(item["lat"]),
            "lng": float(item["lon"]),
        }
        for item in results
    ]


@app.get("/reverse")
def reverse_geocode(lat: float, lng: float):
    response = requests.get(
        NOMINATIM_REVERSE_URL,
        params={"lat": lat, "lon": lng, "format": "json"},
        headers={"User-Agent": USER_AGENT},
    )
    response.raise_for_status()
    result = response.json()

    if "display_name" not in result:
        raise HTTPException(status_code=404, detail="Adresse introuvable")

    return {
        "label": result["display_name"],
        "lat": float(result["lat"]),
        "lng": float(result["lon"]),
    }


def _osrm_request(coords):
    """coords: liste de (lat, lng), au moins 2 points (départ + arrivée,
    avec d'éventuels points de passage intermédiaires)."""
    coord_str = ";".join(f"{lng},{lat}" for lat, lng in coords)
    url = (
        f"{OSRM_URL}/{coord_str}"
        "?overview=full&geometries=geojson&alternatives=true&steps=true"
    )
    response = requests.get(url, timeout=15)
    response.raise_for_status()
    return response.json().get("routes", [])


MANEUVER_FR = {
    "depart": "Démarrez",
    "arrive": "Vous êtes arrivé à destination",
    "turn": "Tournez",
    "new name": "Continuez",
    "merge": "Rejoignez la voie",
    "roundabout": "Au rond-point, prenez la sortie",
    "rotary": "Au rond-point, prenez la sortie",
    "fork": "Au carrefour, prenez",
    "end of road": "En fin de route, tournez",
    "continue": "Continuez",
    "on ramp": "Prenez la bretelle",
    "off ramp": "Quittez la voie",
}

MODIFIER_FR = {
    "left": "à gauche",
    "right": "à droite",
    "slight left": "légèrement à gauche",
    "slight right": "légèrement à droite",
    "sharp left": "fortement à gauche",
    "sharp right": "fortement à droite",
    "straight": "tout droit",
    "uturn": "et faites demi-tour",
}


def _build_instruction(step):
    maneuver = step.get("maneuver", {})
    mtype = maneuver.get("type")
    modifier = maneuver.get("modifier")
    name = step.get("name") or ""

    if mtype == "depart":
        text = "Démarrez"
        if name:
            text += f" sur {name}"
    elif mtype == "arrive":
        text = "Vous êtes arrivé à destination"
    else:
        verb = MANEUVER_FR.get(mtype, "Continuez")
        mod_text = MODIFIER_FR.get(modifier, "")
        text = f"{verb} {mod_text}".strip()
        if name:
            text += f" sur {name}"

    return {"text": text, "distance": step.get("distance", 0)}


def _extract_steps(osrm_route):
    """Concatène les étapes de tous les legs (segments entre deux points de
    passage). On retire les "arrivée"/"départ" intermédiaires qui ne
    correspondent qu'à un point de détour technique, pas à une vraie
    destination."""
    legs = osrm_route.get("legs", [])
    steps = []
    for leg_index, leg in enumerate(legs):
        leg_steps = leg.get("steps", [])
        for step_index, step in enumerate(leg_steps):
            mtype = step.get("maneuver", {}).get("type")
            is_intermediate_arrive = mtype == "arrive" and leg_index < len(legs) - 1
            is_intermediate_depart = mtype == "depart" and leg_index > 0
            if is_intermediate_arrive or is_intermediate_depart:
                continue
            steps.append(_build_instruction(step))
    return steps


def _offset_point(start: LatLng, end: LatLng, offset_m: float):
    """Point situé au milieu du segment start→end, décalé perpendiculairement
    de `offset_m` mètres. Utilisé pour forcer OSRM à calculer un itinéraire
    structurellement différent quand il ne propose aucune alternative."""
    mid_lat = (start.lat + end.lat) / 2
    mid_lng = (start.lng + end.lng) / 2

    dx = end.lng - start.lng
    dy = end.lat - start.lat
    length = math.hypot(dx, dy) or 1e-9
    perp_x, perp_y = -dy / length, dx / length

    meters_per_deg_lat = 111320
    meters_per_deg_lng = 111320 * math.cos(math.radians(mid_lat)) or 1e-9

    return (
        mid_lat + perp_y * offset_m / meters_per_deg_lat,
        mid_lng + perp_x * offset_m / meters_per_deg_lng,
    )


def _find_alternative(start: LatLng, end: LatLng, primary):
    """Essaie des détours (à droite puis à gauche, du plus petit au plus
    grand) pour obtenir un second itinéraire distinct du premier, sans pour
    autant proposer un détour absurde (ex: traverser tout un parc/canal)."""
    for offset_m in (40, 80, 150):
        for sign in (1, -1):
            via_lat, via_lng = _offset_point(start, end, offset_m=offset_m * sign)
            coords = [(start.lat, start.lng), (via_lat, via_lng), (end.lat, end.lng)]
            try:
                candidates = _osrm_request(coords)
            except requests.RequestException:
                continue
            if not candidates:
                continue
            candidate = candidates[0]
            distinct_enough = abs(candidate["distance"] - primary["distance"]) > 30
            reasonable = candidate["distance"] <= primary["distance"] * 1.4 + 200
            if distinct_enough and reasonable:
                return candidate
    return None


@app.post("/route")
def route(data: RouteRequest):
    osrm_routes = _osrm_request([(data.start.lat, data.start.lng), (data.end.lat, data.end.lng)])[:2]
    if not osrm_routes:
        raise HTTPException(status_code=404, detail="Aucun itinéraire trouvé")

    # OSRM ne propose souvent aucune alternative pour un trajet piéton court :
    # on force le calcul d'un second itinéraire via un point de détour pour
    # toujours pouvoir comparer deux options (comme demandé : un trajet sûr
    # et un trajet alternatif, même quand le réseau routier n'offre qu'un
    # chemin évident).
    if len(osrm_routes) == 1:
        alternative = _find_alternative(data.start, data.end, osrm_routes[0])
        if alternative:
            osrm_routes.append(alternative)

    # Score de sécurité réel (éclairage public + proximité commissariat) pour
    # chaque itinéraire. Le mieux noté devient le trajet "recommandé".
    scored_routes = [
        (compute_safety_score(osrm_route["geometry"]["coordinates"]), osrm_route)
        for osrm_route in osrm_routes
    ]
    scored_routes.sort(key=lambda item: item[0], reverse=True)

    best_duration = scored_routes[0][1]["duration"]

    routes = []
    for rank, (score, osrm_route) in enumerate(scored_routes):
        if rank == 0:
            route_type = "safe"
        elif osrm_route["duration"] < best_duration:
            route_type = "fast"
        else:
            route_type = "alt"

        routes.append(
            {
                "type": route_type,
                "duration": osrm_route["duration"],
                "distance": osrm_route["distance"],
                "score": score,
                "geometry": osrm_route["geometry"],
                "steps": _extract_steps(osrm_route),
            }
        )

    return {"routes": routes}
