"""Partage d'un trajet en direct avec un proche.

Celui qui marche crée un partage et reçoit deux clés : un identifiant public
(à envoyer au proche, qui ouvre le lien de suivi) et une clé secrète,
seule autorisée à mettre à jour la position. Un partage expire au bout de
12 heures ; il n'est jamais lié à un compte, pour rester utilisable sans.
"""

import json
import secrets
import time

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from .accounts import connect

SHARE_TTL_S = 12 * 3600
# Au-delà, la position affichée au proche est signalée comme ancienne.
STALE_AFTER_S = 120

router = APIRouter()


class Point(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class Destination(Point):
    label: str = Field(min_length=1, max_length=300)


class ShareCreate(BaseModel):
    name: str = Field(default="", max_length=60)
    destination: Destination
    position: Point
    remaining_s: float = Field(ge=0, le=24 * 3600)
    route: list[list[float]] = Field(default_factory=list, max_length=5000)


class ShareUpdate(BaseModel):
    position: Point
    remaining_s: float = Field(ge=0, le=24 * 3600)
    status: str = Field(default="walking", pattern="^(walking|arrived|stopped)$")


def _init(conn):
    conn.execute(
        """CREATE TABLE IF NOT EXISTS shares (
            id TEXT PRIMARY KEY,
            secret TEXT NOT NULL,
            name TEXT NOT NULL,
            dest_label TEXT NOT NULL,
            dest_lat REAL NOT NULL,
            dest_lng REAL NOT NULL,
            route TEXT NOT NULL,
            lat REAL NOT NULL,
            lng REAL NOT NULL,
            remaining_s REAL NOT NULL,
            status TEXT NOT NULL,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        )"""
    )
    conn.execute("DELETE FROM shares WHERE created_at < ?", (time.time() - SHARE_TTL_S,))


def _route_json(route):
    # Tracé allégé (1 point sur n) : il ne sert qu'à l'affichage chez le proche.
    step = max(1, len(route) // 400)
    return json.dumps([[round(lat, 5), round(lng, 5)] for lat, lng, *_ in route[::step]])


@router.post("/share", status_code=201)
def create_share(body: ShareCreate):
    share_id = secrets.token_urlsafe(8)
    secret = secrets.token_urlsafe(24)
    now = time.time()
    with connect() as conn:
        _init(conn)
        conn.execute(
            """INSERT INTO shares (id, secret, name, dest_label, dest_lat, dest_lng, route,
               lat, lng, remaining_s, status, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'walking', ?, ?)""",
            (
                share_id,
                secret,
                body.name.strip(),
                body.destination.label,
                body.destination.lat,
                body.destination.lng,
                _route_json(body.route),
                body.position.lat,
                body.position.lng,
                body.remaining_s,
                now,
                now,
            ),
        )
    return {"id": share_id, "secret": secret, "expires_in_s": SHARE_TTL_S}


@router.put("/share/{share_id}")
def update_share(share_id: str, body: ShareUpdate, x_share_key: str | None = Header(default=None)):
    with connect() as conn:
        _init(conn)
        row = conn.execute("SELECT secret, status FROM shares WHERE id = ?", (share_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Partage terminé ou expiré.")
        if not x_share_key or not secrets.compare_digest(row["secret"], x_share_key):
            raise HTTPException(status_code=403, detail="Clé de partage invalide.")
        if row["status"] != "walking":
            # Une fois arrivé ou arrêté, le partage ne bouge plus.
            return {"status": row["status"]}
        conn.execute(
            "UPDATE shares SET lat = ?, lng = ?, remaining_s = ?, status = ?, updated_at = ? WHERE id = ?",
            (body.position.lat, body.position.lng, body.remaining_s, body.status, time.time(), share_id),
        )
    return {"status": body.status}


@router.get("/share/{share_id}")
def read_share(share_id: str):
    with connect() as conn:
        _init(conn)
        row = conn.execute("SELECT * FROM shares WHERE id = ?", (share_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Ce suivi est terminé ou a expiré.")
    now = time.time()
    return {
        "name": row["name"],
        "destination": {"label": row["dest_label"], "lat": row["dest_lat"], "lng": row["dest_lng"]},
        "route": json.loads(row["route"]),
        "position": {"lat": row["lat"], "lng": row["lng"]},
        "remaining_s": row["remaining_s"],
        "status": row["status"],
        "started_at": row["created_at"],
        "updated_at": row["updated_at"],
        "seconds_since_update": round(now - row["updated_at"]),
        "stale": row["status"] == "walking" and now - row["updated_at"] > STALE_AFTER_S,
    }
