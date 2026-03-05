from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import requests

app = FastAPI(title="Safe Route API")

# Autoriser le frontend React
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

class LatLng(BaseModel):
    lat: float
    lng: float

class RouteRequest(BaseModel):
    start: LatLng
    end: LatLng

@app.get("/health")
def health():
    return {"status": "ok"}

@app.post("/route")
def route(data: RouteRequest):

    url = f"https://router.project-osrm.org/route/v1/foot/{data.start.lng},{data.start.lat};{data.end.lng},{data.end.lat}?overview=full&geometries=geojson"

    response = requests.get(url)
    result = response.json()

    return result