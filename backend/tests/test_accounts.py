"""Tests des comptes et des lieux enregistrés, sur une base SQLite temporaire."""

import pytest
from fastapi.testclient import TestClient

from app import accounts, main

client = TestClient(main.app)

USER = {"email": "Alice@Exemple.fr", "password": "motdepasse1", "name": "Alice"}


@pytest.fixture(autouse=True)
def temp_db(tmp_path, monkeypatch):
    monkeypatch.setenv("SAFEROUTE_DB", str(tmp_path / "test.db"))
    # Hachage rapide pendant les tests.
    monkeypatch.setattr(accounts, "PBKDF2_ITERATIONS", 1000)


def register(**overrides):
    return client.post("/auth/register", json={**USER, **overrides})


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def test_register_returns_token_and_profile():
    res = register()
    assert res.status_code == 201
    body = res.json()
    assert body["token"]
    assert body["user"] == {"email": "alice@exemple.fr", "name": "Alice"}
    assert body["places"] == {}


def test_register_twice_is_conflict():
    register()
    res = register(email="alice@exemple.fr")
    assert res.status_code == 409


@pytest.mark.parametrize(
    "overrides",
    [{"email": "pas-un-email"}, {"password": "court"}, {"name": "   "}],
)
def test_register_validation(overrides):
    assert register(**overrides).status_code == 422


def test_login_and_wrong_password():
    register()
    ok = client.post("/auth/login", json={"email": "alice@exemple.fr", "password": "motdepasse1"})
    assert ok.status_code == 200
    assert ok.json()["user"]["name"] == "Alice"

    bad = client.post("/auth/login", json={"email": "alice@exemple.fr", "password": "faux"})
    assert bad.status_code == 401
    unknown = client.post("/auth/login", json={"email": "bob@exemple.fr", "password": "x"})
    assert unknown.status_code == 401


def test_password_is_not_stored_in_clear():
    register()
    with accounts.connect() as conn:
        stored = conn.execute("SELECT password_hash FROM users").fetchone()[0]
    assert "motdepasse1" not in stored
    assert accounts.verify_password("motdepasse1", stored)


def test_me_requires_valid_token():
    assert client.get("/me").status_code == 401
    assert client.get("/me", headers=auth("inconnu")).status_code == 401


def test_places_crud():
    token = register().json()["token"]
    home = {"label": "12 rue de Paris, Lille", "lat": 50.63, "lng": 3.06}

    res = client.put("/me/places/home", json=home, headers=auth(token))
    assert res.status_code == 200
    assert res.json()["home"]["label"] == home["label"]

    car = {"label": "Ma voiture", "lat": 50.64, "lng": 3.07}
    client.put("/me/places/car", json=car, headers=auth(token))
    # Remplacer la position de la voiture garde un seul enregistrement.
    client.put("/me/places/car", json={**car, "lat": 50.65}, headers=auth(token))

    places = client.get("/me", headers=auth(token)).json()["places"]
    assert set(places) == {"home", "car"}
    assert places["car"]["lat"] == 50.65

    res = client.delete("/me/places/car", headers=auth(token))
    assert set(res.json()) == {"home"}


def test_unknown_place_kind_rejected():
    token = register().json()["token"]
    res = client.put(
        "/me/places/bureau", json={"label": "x", "lat": 0, "lng": 0}, headers=auth(token)
    )
    assert res.status_code == 422


def test_logout_revokes_token():
    token = register().json()["token"]
    assert client.post("/auth/logout", headers=auth(token)).status_code == 204
    assert client.get("/me", headers=auth(token)).status_code == 401


def test_places_are_private_to_each_user():
    alice = register().json()["token"]
    bob = register(email="bob@exemple.fr", name="Bob").json()["token"]
    client.put("/me/places/home", json={"label": "Chez Alice", "lat": 1, "lng": 1}, headers=auth(alice))
    assert client.get("/me", headers=auth(bob)).json()["places"] == {}
