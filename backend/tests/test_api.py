"""Tests de l'API sans réseau : les appels aux services externes sont
remplacés par des réponses simulées."""

import pytest
from fastapi.testclient import TestClient

from app import main, safety
from app.upstream import TTLCache, UpstreamError

client = TestClient(main.app)

# Petit tracé GeoJSON ([lng, lat]) à Lille.
LINE_A = [[3.0570, 50.6290], [3.0580, 50.6300], [3.0590, 50.6310]]
LINE_B = [[3.0570, 50.6290], [3.0560, 50.6305], [3.0590, 50.6310]]


def osrm_route(coords, distance, duration):
    return {
        "distance": distance,
        "duration": duration,
        "geometry": {"type": "LineString", "coordinates": coords},
        "legs": [
            {
                "steps": [
                    {"maneuver": {"type": "depart"}, "name": "Rue A", "distance": distance / 2},
                    {"maneuver": {"type": "turn", "modifier": "left"}, "name": "Rue B", "distance": distance / 2},
                    {"maneuver": {"type": "arrive"}, "name": "", "distance": 0},
                ]
            }
        ],
    }


ROUTE_BODY = {"start": {"lat": 50.629, "lng": 3.057}, "end": {"lat": 50.631, "lng": 3.059}}


@pytest.fixture(autouse=True)
def reset_state(monkeypatch):
    """Caches vides et pas d'attente de limitation de débit entre les tests."""
    for cache in (main._geocode_cache, main._reverse_cache, main._route_cache, safety._poi_cache):
        cache.clear()
    monkeypatch.setattr(main._nominatim_limiter, "wait", lambda: None)
    # Sans le fichier de données de Lille : ces tests vérifient le recours à Overpass.
    monkeypatch.setattr(safety, "load_snapshot", lambda: None)


def fake_upstream(handlers):
    """handlers: {service: callable(method, url, kwargs) -> json | Exception}."""
    calls = []

    def fake(service, method, url, **kwargs):
        calls.append((service, url, kwargs))
        result = handlers[service](method, url, kwargs)
        if isinstance(result, Exception):
            raise result
        return result

    fake.calls = calls
    return fake


def install(monkeypatch, handlers):
    fake = fake_upstream(handlers)
    monkeypatch.setattr(main, "request_json", fake)
    monkeypatch.setattr(safety, "request_json", fake)
    return fake


# ---------- /geocode ----------


def test_geocode_returns_results_and_uses_cache(monkeypatch):
    fake = install(
        monkeypatch,
        {"Nominatim": lambda *_: [{"display_name": "Lille", "lat": "50.63", "lon": "3.06"}]},
    )
    first = client.get("/geocode", params={"q": "Lille"})
    second = client.get("/geocode", params={"q": "  lille "})

    assert first.status_code == 200
    assert first.json() == [{"label": "Lille", "lat": 50.63, "lng": 3.06}]
    assert second.json() == first.json()
    assert len(fake.calls) == 1  # la 2e recherche vient du cache


def test_geocode_not_found(monkeypatch):
    install(monkeypatch, {"Nominatim": lambda *_: []})
    response = client.get("/geocode", params={"q": "zzzzzz"})
    assert response.status_code == 404
    assert response.json()["detail"] == "Adresse introuvable"


def test_geocode_rejects_too_short_query():
    assert client.get("/geocode", params={"q": "a"}).status_code == 422


def test_geocode_service_down_gives_clear_503(monkeypatch):
    install(monkeypatch, {"Nominatim": lambda *_: UpstreamError("Nominatim", "injoignable")})
    response = client.get("/geocode", params={"q": "Lille"})
    assert response.status_code == 503
    assert "adresses" in response.json()["detail"]


# ---------- /reverse ----------


def test_reverse_rejects_invalid_coordinates():
    assert client.get("/reverse", params={"lat": 200, "lng": 3}).status_code == 422


def test_reverse_not_found(monkeypatch):
    install(monkeypatch, {"Nominatim": lambda *_: {"error": "Unable to geocode"}})
    response = client.get("/reverse", params={"lat": 0, "lng": 0})
    assert response.status_code == 404


# ---------- /route ----------


def lamps_along(coords):
    return {
        "elements": [
            {"type": "node", "lat": lat, "lon": lng, "tags": {"highway": "street_lamp"}}
            for lng, lat in coords
        ]
    }


def test_route_ranks_best_lit_route_as_safe(monkeypatch):
    # B est plus rapide mais seul A est éclairé : A doit être recommandé.
    install(
        monkeypatch,
        {
            "OSRM": lambda *_: {
                "code": "Ok",
                "routes": [osrm_route(LINE_B, 300, 200), osrm_route(LINE_A, 320, 240)],
            },
            "Overpass": lambda *_: lamps_along(LINE_A),
        },
    )
    response = client.post("/route", json=ROUTE_BODY)
    data = response.json()

    assert response.status_code == 200
    assert data["safety_available"] is True
    assert [r["type"] for r in data["routes"]] == ["safe", "fast"]
    assert data["routes"][0]["geometry"]["coordinates"] == LINE_A
    assert data["routes"][0]["score"] > data["routes"][1]["score"]
    turn = data["routes"][0]["steps"][1]
    assert turn["text"] == "Tournez à gauche sur Rue B"
    assert (turn["type"], turn["modifier"]) == ("turn", "left")


def test_route_without_safety_data_does_not_invent_a_score(monkeypatch):
    install(
        monkeypatch,
        {
            "OSRM": lambda *_: {
                "code": "Ok",
                "routes": [osrm_route(LINE_A, 320, 240), osrm_route(LINE_B, 300, 200)],
            },
            "Overpass": lambda *_: UpstreamError("Overpass", "injoignable"),
        },
    )
    data = client.post("/route", json=ROUTE_BODY).json()

    assert data["safety_available"] is False
    assert [r["type"] for r in data["routes"]] == ["fast", "alt"]
    assert data["routes"][0]["duration"] == 200  # classé par durée
    assert all(r["score"] is None for r in data["routes"])


def test_route_tries_overpass_mirror(monkeypatch):
    def overpass(_method, url, _kwargs):
        if url == safety.OVERPASS_URLS[0]:
            return UpstreamError("Overpass", "HTTP 504")
        return lamps_along(LINE_A)

    fake = install(
        monkeypatch,
        {
            "OSRM": lambda *_: {"code": "Ok", "routes": [osrm_route(LINE_A, 320, 240), osrm_route(LINE_B, 300, 200)]},
            "Overpass": overpass,
        },
    )
    data = client.post("/route", json=ROUTE_BODY).json()

    assert data["safety_available"] is True
    overpass_urls = [url for service, url, _ in fake.calls if service == "Overpass"]
    assert overpass_urls == list(safety.OVERPASS_URLS[:2])


def test_route_skips_overpass_instance_with_unexpected_payload(monkeypatch):
    # Instance en panne qui répond 200 avec un contenu sans "elements".
    def overpass(_method, url, _kwargs):
        if url == safety.OVERPASS_URLS[0]:
            return {"remark": "runtime error"}
        return lamps_along(LINE_A)

    install(
        monkeypatch,
        {
            "OSRM": lambda *_: {"code": "Ok", "routes": [osrm_route(LINE_A, 320, 240), osrm_route(LINE_B, 300, 200)]},
            "Overpass": overpass,
        },
    )
    data = client.post("/route", json=ROUTE_BODY).json()
    assert data["safety_available"] is True


def test_route_no_route_found(monkeypatch):
    install(monkeypatch, {"OSRM": lambda *_: {"code": "NoRoute", "routes": []}})
    response = client.post("/route", json=ROUTE_BODY)
    assert response.status_code == 404


def test_route_osrm_down_gives_clear_503(monkeypatch):
    install(monkeypatch, {"OSRM": lambda *_: UpstreamError("OSRM", "injoignable")})
    response = client.post("/route", json=ROUTE_BODY)
    assert response.status_code == 503
    assert "itinéraire" in response.json()["detail"]


def test_route_single_osrm_route_gets_forced_alternative(monkeypatch):
    def osrm(_method, url, _kwargs):
        via_point = url.count(";") == 2
        if via_point:
            return {"code": "Ok", "routes": [osrm_route(LINE_B, 400, 300)]}
        return {"code": "Ok", "routes": [osrm_route(LINE_A, 320, 240)]}

    install(monkeypatch, {"OSRM": osrm, "Overpass": lambda *_: lamps_along(LINE_A)})
    data = client.post("/route", json=ROUTE_BODY).json()
    assert len(data["routes"]) == 2


def test_route_rejects_invalid_coordinates():
    body = {"start": {"lat": 95, "lng": 3}, "end": {"lat": 50, "lng": 3}}
    assert client.post("/route", json=body).status_code == 422


# ---------- utilitaires ----------


def test_ttl_cache_expires_and_evicts(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr("app.upstream.time.monotonic", lambda: now[0])
    cache = TTLCache(ttl_seconds=10, maxsize=2)
    cache.set("a", 1)
    cache.set("b", 2)
    cache.set("c", 3)  # "a" est évincé (taille max 2)
    assert cache.get("a") is None
    assert cache.get("b") == 2
    now[0] += 11
    assert cache.get("b") is None  # expiré


def test_route_falls_back_to_demo_osrm_with_walking_duration(monkeypatch):
    def osrm(_method, url, _kwargs):
        if url.startswith(main.OSRM_FOOT_URL):
            return UpstreamError("OSRM", "HTTP 503")
        # Le serveur de démonstration calcule en voiture : 650 m en 60 s.
        return {"code": "Ok", "routes": [osrm_route(LINE_A, 650, 60), osrm_route(LINE_B, 700, 70)]}

    fake = install(monkeypatch, {"OSRM": osrm, "Overpass": lambda *_: lamps_along(LINE_A)})
    data = client.post("/route", json=ROUTE_BODY).json()
    urls = [url for service, url, _ in fake.calls if service == "OSRM"]
    assert urls[0].startswith(main.OSRM_FOOT_URL) and urls[1].startswith(main.OSRM_DEMO_URL)
    durations = {round(r["distance"]): r["duration"] for r in data["routes"]}
    assert durations[650] == 650 / main.WALKING_SPEED_MPS
