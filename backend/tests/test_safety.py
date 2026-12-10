"""Tests du score de sûreté (sans réseau)."""

import pytest
from fastapi.testclient import TestClient

from app import main, safety

client = TestClient(main.app)

# Petite rue de Lille, d'ouest en est (GeoJSON [lng, lat]), ~300 m.
STREET = [[3.0600, 50.6300], [3.0642, 50.6300]]
POINTS = [(50.6300, 3.0600 + i * 0.0001) for i in range(43)]


def data(**kwargs):
    return safety.SafetyData(**kwargs)


def test_lit_street_scores_higher_than_unlit_street():
    lit = safety.score_route(STREET, data(lit=POINTS), night=True)
    unlit = safety.score_route(STREET, data(unlit=POINTS), night=True)
    unknown = safety.score_route(STREET, data(), night=True)
    assert lit["lit_ratio"] == 1
    assert unlit["lit_ratio"] == 0
    assert lit["score"] > unknown["score"] > unlit["score"]
    assert unlit["unlit_segments"], "les portions non éclairées sont renvoyées pour la carte"


def test_lamps_count_as_lighting_and_are_listed():
    result = safety.score_route(STREET, data(lamps=POINTS[::5]), night=True)
    assert result["lit_ratio"] > 0.9
    assert len(result["lamps"]) == len(POINTS[::5])


def test_dark_park_is_penalised_at_night_more_than_by_day():
    park = [[50.6295, 3.0590, 50.6305, 3.0650, "Parc"]]
    d = data(dark_areas=park)
    night = safety.score_route(STREET, d, night=True)
    day = safety.score_route(STREET, d, night=False)
    assert night["dark_ratio"] == 1
    assert night["dark_segments"]
    baseline_night = safety.score_route(STREET, data(), night=True)["score"]
    baseline_day = safety.score_route(STREET, data(), night=False)["score"]
    assert baseline_night - night["score"] > baseline_day - day["score"]


def test_lit_path_through_park_is_not_dark():
    park = [[50.6295, 3.0590, 50.6305, 3.0650, "Parc"]]
    result = safety.score_route(STREET, data(lit=POINTS, dark_areas=park), night=True)
    assert result["dark_ratio"] == 0


def test_police_nearby_gives_bonus_and_is_shown():
    near = safety.score_route(STREET, data(police=[[50.6302, 3.0620, "Commissariat central"]]), night=True)
    none = safety.score_route(STREET, data(), night=True)
    assert near["score"] > none["score"]
    assert near["police"][0]["name"] == "Commissariat central"
    assert near["nearest_police_m"] < 50


@pytest.mark.parametrize("hour,expected", [(22, True), (3, True), (7, False), (14, False), (19, False)])
def test_is_night(hour, expected):
    assert safety.is_night(hour) is expected


def test_parse_overpass_reads_lit_streets_parks_and_police():
    elements = [
        {"type": "node", "lat": 50.63, "lon": 3.06, "tags": {"highway": "street_lamp"}},
        {
            "type": "way",
            "tags": {"highway": "residential", "lit": "yes"},
            "geometry": [{"lat": 50.63, "lon": 3.06}, {"lat": 50.63, "lon": 3.062}],
        },
        {
            "type": "way",
            "tags": {"highway": "footway", "lit": "no"},
            "geometry": [{"lat": 50.64, "lon": 3.06}, {"lat": 50.64, "lon": 3.061}],
        },
        {
            "type": "way",
            "tags": {"amenity": "police", "name": "Hôtel de police"},
            "bounds": {"minlat": 50.62, "minlon": 3.05, "maxlat": 50.622, "maxlon": 3.052},
        },
        {
            "type": "way",
            "tags": {"leisure": "park", "name": "Jardin"},
            "bounds": {"minlat": 50.6, "minlon": 3.0, "maxlat": 50.61, "maxlon": 3.01},
        },
    ]
    parsed = safety.parse_overpass(elements)
    assert len(parsed["lamps"]) == 1
    assert len(parsed["lit"]) > 5  # rue découpée en points tous les 15 m
    assert parsed["unlit"]
    assert parsed["police"] == [[50.621, 3.051, "Hôtel de police"]]
    assert parsed["dark_areas"][0][-1] == "Jardin"


def test_snapshot_is_used_without_calling_overpass(monkeypatch):
    snapshot = data(lit=POINTS, bbox=(50.5, 3.0, 50.7, 3.2))
    monkeypatch.setattr(safety, "load_snapshot", lambda: snapshot)

    def no_network(*_args, **_kwargs):
        raise AssertionError("Overpass ne doit pas être appelé dans la zone enregistrée")

    monkeypatch.setattr(safety, "fetch_overpass", no_network)
    result = safety.compute_safety([STREET], night=True)
    assert result[0]["lit_ratio"] == 1


def test_lille_snapshot_file_loads():
    # Le fichier livré avec l'appli doit être lisible et couvrir le centre de Lille.
    safety._snapshot_state.update(loaded=False, data=None)
    snapshot = safety.load_snapshot()
    assert snapshot is not None
    assert snapshot.covers((50.62, 3.04, 50.65, 3.08))
    assert snapshot.counts["lit"] > 1000


def test_route_uses_client_hour(monkeypatch):
    monkeypatch.setattr(safety, "load_snapshot", lambda: data(lit=POINTS, bbox=(50.5, 3.0, 50.7, 3.2)))
    route = {
        "distance": 300,
        "duration": 220,
        "geometry": {"type": "LineString", "coordinates": STREET},
        "legs": [{"steps": []}],
    }
    monkeypatch.setattr(main, "_osrm_request", lambda _coords: [route])
    monkeypatch.setattr(main, "_find_alternative", lambda *_: None)
    main._route_cache.clear()
    body = {"start": {"lat": 50.63, "lng": 3.06}, "end": {"lat": 50.63, "lng": 3.0642}}

    night = client.post("/route", json={**body, "hour": 23}).json()
    day = client.post("/route", json={**body, "hour": 12}).json()
    assert night["night"] is True and day["night"] is False
    assert night["routes"][0]["safety"]["lit_ratio"] == 1
