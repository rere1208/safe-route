"""Comptes utilisateurs et lieux enregistrés (domicile, voiture garée).

Stockage SQLite (bibliothèque standard, aucun serveur à installer). Les mots
de passe sont hachés avec PBKDF2-SHA256 et un sel propre à chaque compte ;
la connexion renvoie un jeton aléatoire, à envoyer ensuite dans l'en-tête
`Authorization: Bearer <jeton>`. Un jeton est révoqué à la déconnexion.
"""

import hashlib
import hmac
import logging
import os
import re
import secrets
import sqlite3
import threading
import smtplib
import time
from contextlib import contextmanager
from email.message import EmailMessage
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field, field_validator

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "saferoute.db"
PBKDF2_ITERATIONS = 200_000
TOKEN_TTL_S = 30 * 24 * 3600  # une connexion reste valable 30 jours
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

RESET_CODE_TTL_S = 15 * 60
RESET_MAX_ATTEMPTS = 5

PlaceKind = Literal["home", "work", "car"]

log = logging.getLogger("saferoute.accounts")

router = APIRouter()
_lock = threading.Lock()


def db_path() -> Path:
    return Path(os.environ.get("SAFEROUTE_DB", DEFAULT_DB_PATH))


@contextmanager
def connect():
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    with _lock:
        conn = sqlite3.connect(path)
        conn.row_factory = sqlite3.Row
        try:
            _init(conn)
            yield conn
            conn.commit()
        finally:
            conn.close()


def _init(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            created_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            expires_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS password_resets (
            user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            code_hash TEXT NOT NULL,
            expires_at REAL NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS places (
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            kind TEXT NOT NULL,
            label TEXT NOT NULL,
            lat REAL NOT NULL,
            lng REAL NOT NULL,
            saved_at REAL NOT NULL,
            PRIMARY KEY (user_id, kind)
        );
        """
    )


# --- Mots de passe et jetons ------------------------------------------------

def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _algo, iterations, salt_hex, digest_hex = stored.split("$")
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode(), bytes.fromhex(salt_hex), int(iterations)
        )
    except ValueError:
        return False
    return hmac.compare_digest(digest.hex(), digest_hex)


def _token_hash(token: str) -> str:
    # On ne stocke que l'empreinte du jeton : une fuite de la base ne permet
    # pas de se connecter à la place des utilisateurs.
    return hashlib.sha256(token.encode()).hexdigest()


def _new_session(conn: sqlite3.Connection, user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    now = time.time()
    conn.execute("DELETE FROM sessions WHERE expires_at < ?", (now,))
    conn.execute(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
        (_token_hash(token), user_id, now + TOKEN_TTL_S),
    )
    return token


# --- Schémas ----------------------------------------------------------------

def _normalize_email(value: str) -> str:
    value = value.strip().lower()
    if not EMAIL_RE.match(value):
        raise ValueError("Adresse e-mail invalide.")
    return value


class Credentials(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return _normalize_email(value)


class Registration(Credentials):
    name: str = Field(min_length=1, max_length=60)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Indique ton prénom.")
        return value


class ForgotRequest(BaseModel):
    email: str = Field(max_length=254)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return _normalize_email(value)


class ResetRequest(ForgotRequest):
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    new_password: str = Field(min_length=8, max_length=128)


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class AccountDeletion(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class PlaceIn(BaseModel):
    label: str = Field(min_length=1, max_length=300)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


# --- Utilisateur courant ----------------------------------------------------

def _bearer_token(authorization: str | None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Connexion requise.")
    return authorization.split(" ", 1)[1].strip()


def current_user(authorization: str | None = Header(default=None)) -> dict:
    token = _bearer_token(authorization)
    with connect() as conn:
        row = conn.execute(
            """SELECT users.id, users.email, users.name FROM sessions
               JOIN users ON users.id = sessions.user_id
               WHERE sessions.token_hash = ? AND sessions.expires_at > ?""",
            (_token_hash(token), time.time()),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=401, detail="Session expirée, reconnecte-toi.")
    return dict(row)


def _places(conn: sqlite3.Connection, user_id: int) -> dict:
    rows = conn.execute(
        "SELECT kind, label, lat, lng, saved_at FROM places WHERE user_id = ?", (user_id,)
    ).fetchall()
    return {row["kind"]: {k: row[k] for k in ("label", "lat", "lng", "saved_at")} for row in rows}


def _profile(conn: sqlite3.Connection, user: dict) -> dict:
    return {
        "user": {"email": user["email"], "name": user["name"]},
        "places": _places(conn, user["id"]),
    }


# --- Routes -----------------------------------------------------------------

@router.post("/auth/register", status_code=201)
def register(body: Registration):
    with connect() as conn:
        try:
            cursor = conn.execute(
                "INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)",
                (body.email, body.name, hash_password(body.password), time.time()),
            )
        except sqlite3.IntegrityError:
            raise HTTPException(
                status_code=409, detail="Un compte existe déjà avec cette adresse e-mail."
            ) from None
        user = {"id": cursor.lastrowid, "email": body.email, "name": body.name}
        token = _new_session(conn, user["id"])
        return {"token": token, **_profile(conn, user)}


@router.post("/auth/login")
def login(body: Credentials):
    with connect() as conn:
        row = conn.execute(
            "SELECT id, email, name, password_hash FROM users WHERE email = ?", (body.email,)
        ).fetchone()
        if row is None or not verify_password(body.password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="E-mail ou mot de passe incorrect.")
        user = dict(row)
        token = _new_session(conn, user["id"])
        return {"token": token, **_profile(conn, user)}


def _send_reset_email(email: str, code: str) -> bool:
    """Envoie le code par e-mail si un serveur SMTP est configuré
    (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM)."""
    host = os.environ.get("SMTP_HOST")
    if not host:
        return False
    msg = EmailMessage()
    msg["Subject"] = "SafeRoute : ton code de réinitialisation"
    msg["From"] = os.environ.get("SMTP_FROM", os.environ.get("SMTP_USER", "saferoute@localhost"))
    msg["To"] = email
    msg.set_content(
        f"Bonjour,\n\nTon code pour choisir un nouveau mot de passe SafeRoute : {code}\n"
        "Il est valable 15 minutes.\n\nSi tu n'as rien demandé, ignore ce message."
    )
    try:
        with smtplib.SMTP(host, int(os.environ.get("SMTP_PORT", "587")), timeout=10) as smtp:
            smtp.starttls()
            if os.environ.get("SMTP_USER"):
                smtp.login(os.environ["SMTP_USER"], os.environ.get("SMTP_PASSWORD", ""))
            smtp.send_message(msg)
        return True
    except (OSError, smtplib.SMTPException) as exc:
        log.error("Envoi de l'e-mail de réinitialisation impossible : %s", exc)
        return False


@router.post("/auth/forgot", status_code=202)
def forgot_password(body: ForgotRequest):
    """Envoie un code à 6 chiffres. Réponse identique que le compte existe ou
    non, pour ne pas révéler quelles adresses sont inscrites."""
    with connect() as conn:
        row = conn.execute("SELECT id FROM users WHERE email = ?", (body.email,)).fetchone()
        if row is not None:
            code = f"{secrets.randbelow(1_000_000):06d}"
            conn.execute(
                """INSERT INTO password_resets (user_id, code_hash, expires_at, attempts)
                   VALUES (?, ?, ?, 0)
                   ON CONFLICT (user_id) DO UPDATE SET code_hash = excluded.code_hash,
                     expires_at = excluded.expires_at, attempts = 0""",
                (row["id"], _token_hash(code), time.time() + RESET_CODE_TTL_S),
            )
            if not _send_reset_email(body.email, code):
                # Sans serveur d'e-mail (développement) : le code est dans la console du backend.
                log.warning("Code de réinitialisation pour %s : %s", body.email, code)
                print(f"[SafeRoute] Code de réinitialisation pour {body.email} : {code}", flush=True)
    return {"detail": "Si un compte existe avec cette adresse, un code vient d'être envoyé."}


@router.post("/auth/reset")
def reset_password(body: ResetRequest):
    invalid = HTTPException(status_code=400, detail="Code invalide ou expiré.")
    with connect() as conn:
        row = conn.execute(
            """SELECT users.id, users.email, users.name, r.code_hash, r.expires_at, r.attempts
               FROM users JOIN password_resets r ON r.user_id = users.id
               WHERE users.email = ?""",
            (body.email,),
        ).fetchone()
        if row is None or row["expires_at"] < time.time() or row["attempts"] >= RESET_MAX_ATTEMPTS:
            raise invalid
        if not hmac.compare_digest(row["code_hash"], _token_hash(body.code)):
            conn.execute(
                "UPDATE password_resets SET attempts = attempts + 1 WHERE user_id = ?", (row["id"],)
            )
            conn.commit()
            raise invalid
        conn.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            (hash_password(body.new_password), row["id"]),
        )
        conn.execute("DELETE FROM password_resets WHERE user_id = ?", (row["id"],))
        # Nouveau mot de passe : toutes les anciennes connexions sont fermées.
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (row["id"],))
        user = {"id": row["id"], "email": row["email"], "name": row["name"]}
        token = _new_session(conn, user["id"])
        return {"token": token, **_profile(conn, user)}


@router.post("/auth/logout", status_code=204)
def logout(authorization: str | None = Header(default=None)):
    token = _bearer_token(authorization)
    with connect() as conn:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_token_hash(token),))


@router.get("/me")
def me(user: dict = Depends(current_user)):
    with connect() as conn:
        return _profile(conn, user)


@router.post("/me/password", status_code=204)
def change_password(
    body: PasswordChange,
    user: dict = Depends(current_user),
    authorization: str | None = Header(default=None),
):
    with connect() as conn:
        stored = conn.execute("SELECT password_hash FROM users WHERE id = ?", (user["id"],)).fetchone()
        if not verify_password(body.current_password, stored["password_hash"]):
            raise HTTPException(status_code=403, detail="Mot de passe actuel incorrect.")
        conn.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            (hash_password(body.new_password), user["id"]),
        )
        # Les autres appareils sont déconnectés ; celui-ci reste connecté.
        conn.execute(
            "DELETE FROM sessions WHERE user_id = ? AND token_hash != ?",
            (user["id"], _token_hash(_bearer_token(authorization))),
        )


@router.delete("/me", status_code=204)
def delete_account(body: AccountDeletion, user: dict = Depends(current_user)):
    """Supprime le compte et toutes ses données (droit à l'effacement, RGPD)."""
    with connect() as conn:
        stored = conn.execute("SELECT password_hash FROM users WHERE id = ?", (user["id"],)).fetchone()
        if not verify_password(body.password, stored["password_hash"]):
            raise HTTPException(status_code=403, detail="Mot de passe incorrect.")
        for table in ("places", "sessions", "password_resets"):
            conn.execute(f"DELETE FROM {table} WHERE user_id = ?", (user["id"],))
        conn.execute("DELETE FROM users WHERE id = ?", (user["id"],))


@router.put("/me/places/{kind}")
def save_place(kind: PlaceKind, body: PlaceIn, user: dict = Depends(current_user)):
    with connect() as conn:
        conn.execute(
            """INSERT INTO places (user_id, kind, label, lat, lng, saved_at)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT (user_id, kind) DO UPDATE SET
                 label = excluded.label, lat = excluded.lat,
                 lng = excluded.lng, saved_at = excluded.saved_at""",
            (user["id"], kind, body.label, body.lat, body.lng, time.time()),
        )
        return _places(conn, user["id"])


@router.delete("/me/places/{kind}")
def delete_place(kind: PlaceKind, user: dict = Depends(current_user)):
    with connect() as conn:
        conn.execute("DELETE FROM places WHERE user_id = ? AND kind = ?", (user["id"], kind))
        return _places(conn, user["id"])
