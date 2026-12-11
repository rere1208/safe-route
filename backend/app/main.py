import math
import time

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .accounts import router as accounts_router
from .shares import router as shares_router
from .safety import compute_safety, current_hour, is_night, snapshot_info
from .upstream import RateLimiter, TTLCache, UpstreamError, request_json

app = FastAPI(title="Safe Route API")
app.include_router(accounts_router)
app.include_router(shares_router)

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
# Serveur OSRM avec un vrai profil piéton (FOSSGIS / OpenStreetMap
# Allemagne), puis le serveur de démonstration en secours : ce dernier ne
# calcule qu'en voiture (sens interdits, détours), on recalcule alors au
# moins la durée à vitesse de marche.
OSRM_FOOT_URL = "https://routing.openstreetmap.de/routed-foot/route/v1/driving"
OSRM_DEMO_URL = "https://router.project-osrm.org/route/v1/foot"
WALKING_SPEED_MPS = 1.3  # ~4,7 km/h

OSRM_TIMEOUT = (5, 12)
# Temps maximal consacré à la recherche d'un itinéraire alternatif : au-delà,
# on renvoie l'itinéraire principal seul plutôt que de faire attendre.
ALTERNATIVE_BUDGET_S = 10

SERVICE_MESSAGES = {
    "Nominatim": "Le service de recherche d'adresses est momentanément indisponible. Réessaie dans un instant.",
    "OSRM": "Le service de calcul d'itinéraire est momentanément indisponible. Réessaie dans un instant.",
}

# Règle d'usage de Nominatim : au plus 1 requête par seconde. Le cache évite
# de redemander les mêmes adresses (autocomplétion, recherches répétées).
_nominatim_limiter = RateLimiter(min_interval_s=1.0)
_geocode_cache = TTLCache(ttl_seconds=24 * 3600, maxsize=512)
_reverse_cache = TTLCache(ttl_seconds=24 * 3600, maxsize=512)
_route_cache = TTLCache(ttl_seconds=600, maxsize=128)


class LatLng(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class RouteRequest(BaseModel):
    start: LatLng
    end: LatLng
    # Heure locale de l'utilisateur (0-23) : la nuit, le score privilégie
    # davantage l'éclairage et pénalise les parcs. Par défaut, heure de Paris.
    hour: int | None = Field(default=None, ge=0, le=23)


@app.exception_handler(UpstreamError)
def upstream_error_handler(_request: Request, exc: UpstreamError):
    message = SERVICE_MESSAGES.get(exc.service, "Un service externe est indisponible.")
    return JSONResponse(status_code=503, content={"detail": message})


@app.get("/health")
def health():
    return {"status": "ok", "safety_data": snapshot_info()}


def _nominatim(url, params):
    _nominatim_limiter.wait()
    return request_json("Nominatim", "GET", url, params={**params, "format": "json"})


@app.get("/geocode")
def geocode(q: str = Query(min_length=2, max_length=200)):
    query = " ".join(q.split())
    cache_key = query.lower()
    results = _geocode_cache.get(cache_key)
    if results is None:
        raw = _nominatim(NOMINATIM_URL, {"q": query, "limit": 5, "accept-language": "fr"})
        results = [
            {
                "label": item["display_name"],
                "lat": float(item["lat"]),
                "lng": float(item["lon"]),
            }
            for item in raw
            if "lat" in item and "lon" in item
        ]
        _geocode_cache.set(cache_key, results)

    if not results:
        raise HTTPException(status_code=404, detail="Adresse introuvable")
    return results


@app.get("/reverse")
def reverse_geocode(
    lat: float = Query(ge=-90, le=90),
    lng: float = Query(ge=-180, le=180),
):
    # ~1 m de précision : suffisant, et permet au cache de servir.
    cache_key = (round(lat, 5), round(lng, 5))
    result = _reverse_cache.get(cache_key)
    if result is None:
        raw = _nominatim(
            NOMINATIM_REVERSE_URL, {"lat": lat, "lon": lng, "accept-language": "fr"}
        )
        if "display_name" not in raw:
            raise HTTPException(status_code=404, detail="Adresse introuvable")
        result = {
            "label": raw["display_name"],
            "lat": float(raw["lat"]),
            "lng": float(raw["lon"]),
        }
        _reverse_cache.set(cache_key, result)
    return result


def _osrm_request(coords):
    """coords: liste de (lat, lng), au moins 2 points (départ + arrivée,
    avec d'éventuels points de passage intermédiaires)."""
    coord_str = ";".join(f"{lng},{lat}" for lat, lng in coords)
    params = {
        "overview": "full",
        "geometries": "geojson",
        "alternatives": "true",
        "steps": "true",
    }
    try:
        payload = request_json(
            "OSRM", "GET", f"{OSRM_FOOT_URL}/{coord_str}", params=params, timeout=OSRM_TIMEOUT
        )
        walking_profile = True
    except UpstreamError:
        payload = request_json(
            "OSRM", "GET", f"{OSRM_DEMO_URL}/{coord_str}", params=params, timeout=OSRM_TIMEOUT
        )
        walking_profile = False
    if payload.get("code") not in (None, "Ok"):
        # NoRoute, NoSegment… : pas d'itinéraire possible, ce n'est pas une panne.
        return []
    routes = payload.get("routes", [])
    if not walking_profile:
        for r in routes:
            r["duration"] = r["distance"] / WALKING_SPEED_MPS
    return routes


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

    # type/modifier : permettent à l'appli d'afficher la bonne flèche.
    return {
        "text": text,
        "distance": step.get("distance", 0),
        "type": mtype,
        "modifier": modifier,
    }


def _extract_steps(osrm_route):
    """Concatène les étapes de tous les legs (segments entre deux points de
    passage). On retire les "arrivée"/"départ" intermédiaires qui ne
    correspondent qu'à un point de détour technique, pas à une vraie
    destination."""
    legs = osrm_route.get("legs", [])
    steps = []
    for leg_index, leg in enumerate(legs):
        leg_steps = leg.get("steps", [])
        for step in leg_steps:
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
    autant proposer un détour absurde (ex: traverser tout un parc/canal).
    S'arrête au bout de ALTERNATIVE_BUDGET_S secondes."""
    deadline = time.monotonic() + ALTERNATIVE_BUDGET_S
    for offset_m in (40, 80, 150):
        for sign in (1, -1):
            if time.monotonic() > deadline:
                return None
            via_lat, via_lng = _offset_point(start, end, offset_m=offset_m * sign)
            coords = [(start.lat, start.lng), (via_lat, via_lng), (end.lat, end.lng)]
            try:
                candidates = _osrm_request(coords)
            except UpstreamError:
                continue
            if not candidates:
                continue
            candidate = candidates[0]
            distinct_enough = abs(candidate["distance"] - primary["distance"]) > 30
            reasonable = candidate["distance"] <= primary["distance"] * 1.4 + 200
            if distinct_enough and reasonable:
                return candidate
    return None


def _route_key(data: RouteRequest, night: bool):
    return (
        round(data.start.lat, 5),
        round(data.start.lng, 5),
        round(data.end.lat, 5),
        round(data.end.lng, 5),
        night,
    )


@app.post("/route")
def route(data: RouteRequest):
    night = is_night(data.hour if data.hour is not None else current_hour())
    cache_key = _route_key(data, night)
    cached = _route_cache.get(cache_key)
    if cached is not None:
        return cached

    osrm_routes = _osrm_request(
        [(data.start.lat, data.start.lng), (data.end.lat, data.end.lng)]
    )[:2]
    if not osrm_routes:
        raise HTTPException(status_code=404, detail="Aucun itinéraire piéton trouvé entre ces deux points")

    # OSRM ne propose souvent aucune alternative pour un trajet piéton court :
    # on force le calcul d'un second itinéraire via un point de détour pour
    # toujours pouvoir comparer deux options (un trajet sûr et un trajet
    # alternatif, même quand le réseau n'offre qu'un chemin évident).
    if len(osrm_routes) == 1:
        alternative = _find_alternative(data.start, data.end, osrm_routes[0])
        if alternative:
            osrm_routes.append(alternative)

    # Score de sûreté (éclairage, commissariats, parcs la nuit) de chaque
    # itinéraire, avec les éléments qui l'expliquent pour la carte.
    details = compute_safety([r["geometry"]["coordinates"] for r in osrm_routes], night)
    safety_available = details is not None

    if safety_available:
        # Le mieux noté devient le trajet "recommandé".
        ranked = sorted(
            zip(details, osrm_routes), key=lambda item: item[0]["score"], reverse=True
        )
        best_duration = ranked[0][1]["duration"]
        types = ["safe"] + [
            "fast" if r["duration"] < best_duration else "alt" for _, r in ranked[1:]
        ]
    else:
        # Sans données de sécurité, on ne prétend pas recommander un trajet
        # "sûr" : on classe simplement par durée.
        ranked = sorted(((None, r) for r in osrm_routes), key=lambda item: item[1]["duration"])
        types = ["fast"] + ["alt"] * (len(ranked) - 1)

    routes = [
        {
            "type": route_type,
            "duration": osrm_route["duration"],
            "distance": osrm_route["distance"],
            "score": detail["score"] if detail else None,
            "safety": detail,
            "geometry": osrm_route["geometry"],
            "steps": _extract_steps(osrm_route),
        }
        for route_type, (detail, osrm_route) in zip(types, ranked)
    ]

    result = {"routes": routes, "safety_available": safety_available, "night": night}
    # On ne met en cache que les réponses complètes, pour retenter le score
    # de sécurité au prochain appel s'il manquait.
    if safety_available:
        _route_cache.set(cache_key, result)
    return result
