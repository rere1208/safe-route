"""Serveur de production : l'appli web et l'API à la même adresse.

- l'API (app.main) est servie sous /api, comme le serveur Vite le fait en
  développement : le frontend n'a donc rien à configurer ;
- l'appli construite (frontend/dist) est servie à la racine, y compris les
  liens de suivi partagés (/?suivi=…).

Lancement : uvicorn app.server:app --host 0.0.0.0 --port 8000
(le dossier de l'appli construite se règle avec FRONTEND_DIST).
"""

import logging
import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from .main import app as api

logging.basicConfig(level=logging.INFO)

DEFAULT_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
FRONTEND_DIST = Path(os.environ.get("FRONTEND_DIST", DEFAULT_DIST))

app = FastAPI(title="SafeRoute", docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/api", api)

if (FRONTEND_DIST / "index.html").is_file():
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")
else:
    logging.getLogger("saferoute").warning(
        "Appli web introuvable dans %s : seule l'API (/api) est servie.", FRONTEND_DIST
    )
