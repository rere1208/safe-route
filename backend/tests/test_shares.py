"""Partage de trajet en direct."""

import pytest
from fastapi.testclient import TestClient

from app import main, shares

client = TestClient(main.app)

BODY = {
    "name": "Alice",
    "destination": {"label": "Maison", "lat": 50.64, "lng": 3.07},
    "position": {"lat": 50.63, "lng": 3.06},
    "remaining_s": 600,
    "route": [[50.63, 3.06], [50.635, 3.065], [50.64, 3.07]],
}


@pytest.fixture(autouse=True)
def temp_db(tmp_path, monkeypatch):
    monkeypatch.setenv("SAFEROUTE_DB", str(tmp_path / "test.db"))


def create():
    res = client.post("/share", json=BODY)
    assert res.status_code == 201
    return res.json()


def update(share, key=None, **overrides):
    body = {"position": {"lat": 50.635, "lng": 3.065}, "remaining_s": 300, **overrides}
    return client.put(f"/share/{share['id']}", json=body, headers={"X-Share-Key": key or share["secret"]})


def test_viewer_sees_progress_until_arrival():
    share = create()
    seen = client.get(f"/share/{share['id']}").json()
    assert seen["name"] == "Alice"
    assert seen["status"] == "walking"
    assert seen["route"][0] == [50.63, 3.06]
    assert "secret" not in seen

    assert update(share).status_code == 200
    seen = client.get(f"/share/{share['id']}").json()
    assert seen["position"] == {"lat": 50.635, "lng": 3.065}
    assert seen["remaining_s"] == 300

    update(share, status="arrived", remaining_s=0)
    # Après l'arrivée, plus aucune mise à jour n'est prise en compte.
    update(share, status="walking")
    assert client.get(f"/share/{share['id']}").json()["status"] == "arrived"


def test_update_requires_secret():
    share = create()
    assert update(share, key="mauvaise-cle").status_code == 403
    res = client.put(
        f"/share/{share['id']}", json={"position": {"lat": 0, "lng": 0}, "remaining_s": 0}
    )
    assert res.status_code == 403


def test_unknown_or_expired_share(monkeypatch):
    assert client.get("/share/inconnu").status_code == 404
    share = create()
    monkeypatch.setattr(shares, "SHARE_TTL_S", -1)
    assert client.get(f"/share/{share['id']}").status_code == 404


def test_invalid_status_rejected():
    share = create()
    assert update(share, status="perdu").status_code == 422
