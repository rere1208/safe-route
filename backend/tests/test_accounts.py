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


# ---------- Mot de passe oublié, changement, suppression ----------


def reset_code(capsys):
    out = capsys.readouterr().out
    return out.strip().rsplit(" ", 1)[-1]


def test_forgot_and_reset_password(capsys):
    old_token = register().json()["token"]
    capsys.readouterr()

    res = client.post("/auth/forgot", json={"email": "alice@exemple.fr"})
    assert res.status_code == 202
    code = reset_code(capsys)
    assert len(code) == 6 and code.isdigit()

    bad = client.post(
        "/auth/reset", json={"email": "alice@exemple.fr", "code": "000000", "new_password": "nouveau-mdp"}
    )
    if code != "000000":
        assert bad.status_code == 400

    ok = client.post(
        "/auth/reset", json={"email": "alice@exemple.fr", "code": code, "new_password": "nouveau-mdp"}
    )
    assert ok.status_code == 200
    assert ok.json()["token"]
    # Anciennes connexions fermées, nouveau mot de passe actif, code à usage unique.
    assert client.get("/me", headers=auth(old_token)).status_code == 401
    login = client.post("/auth/login", json={"email": "alice@exemple.fr", "password": "nouveau-mdp"})
    assert login.status_code == 200
    again = client.post(
        "/auth/reset", json={"email": "alice@exemple.fr", "code": code, "new_password": "encore-autre"}
    )
    assert again.status_code == 400


def test_forgot_does_not_reveal_unknown_email(capsys):
    res = client.post("/auth/forgot", json={"email": "personne@exemple.fr"})
    assert res.status_code == 202
    assert "personne@exemple.fr" not in capsys.readouterr().out


def test_reset_blocked_after_too_many_attempts(capsys):
    register()
    capsys.readouterr()
    client.post("/auth/forgot", json={"email": "alice@exemple.fr"})
    code = reset_code(capsys)
    wrong = "111111" if code != "111111" else "222222"
    for _ in range(accounts.RESET_MAX_ATTEMPTS):
        client.post("/auth/reset", json={"email": "alice@exemple.fr", "code": wrong, "new_password": "nouveau-mdp"})
    res = client.post("/auth/reset", json={"email": "alice@exemple.fr", "code": code, "new_password": "nouveau-mdp"})
    assert res.status_code == 400


def test_change_password_keeps_this_device_only():
    token = register().json()["token"]
    other = client.post("/auth/login", json={"email": "alice@exemple.fr", "password": "motdepasse1"}).json()["token"]

    wrong = client.post(
        "/me/password", json={"current_password": "faux", "new_password": "nouveau-mdp"}, headers=auth(token)
    )
    assert wrong.status_code == 403

    res = client.post(
        "/me/password",
        json={"current_password": "motdepasse1", "new_password": "nouveau-mdp"},
        headers=auth(token),
    )
    assert res.status_code == 204
    assert client.get("/me", headers=auth(token)).status_code == 200
    assert client.get("/me", headers=auth(other)).status_code == 401


def test_delete_account_removes_everything():
    token = register().json()["token"]
    client.put("/me/places/work", json={"label": "Campus", "lat": 50.6, "lng": 3.0}, headers=auth(token))

    wrong = client.request("DELETE", "/me", json={"password": "faux"}, headers=auth(token))
    assert wrong.status_code == 403

    res = client.request("DELETE", "/me", json={"password": "motdepasse1"}, headers=auth(token))
    assert res.status_code == 204
    assert client.get("/me", headers=auth(token)).status_code == 401
    with accounts.connect() as conn:
        assert conn.execute("SELECT COUNT(*) FROM places").fetchone()[0] == 0
    # L'adresse est de nouveau libre.
    assert register().status_code == 201
