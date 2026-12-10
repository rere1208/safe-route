import { useState } from "react";
import logo from "../assets/logo.png";
import { geocodeAddress, fetchRoutes } from "../api";
import AddressInput from "./AddressInput";

import { haversineMeters } from "../geo";

const MIN_TRIP_METERS = 20;

async function resolvePlace(text, selected) {
  if (selected) return selected;
  const results = await geocodeAddress(text);
  if (!results?.length) {
    throw new Error(`Adresse introuvable : "${text.trim()}"`);
  }
  return results[0];
}

export default function HomeScreen({ onComputed, onOpenSettings }) {
  const [fromText, setFromText] = useState("");
  const [toText, setToText] = useState("");
  const [fromPlace, setFromPlace] = useState(null);
  const [toPlace, setToPlace] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    if (!fromText.trim() || !toText.trim()) {
      setError("Merci de renseigner un départ et une destination.");
      return;
    }

    setError("");
    setLoading(true);
    try {
      const [start, end] = await Promise.all([
        resolvePlace(fromText, fromPlace),
        resolvePlace(toText, toPlace),
      ]);

      if (haversineMeters(start.lat, start.lng, end.lat, end.lng) < MIN_TRIP_METERS) {
        throw new Error("Le départ et la destination sont au même endroit.");
      }

      const { routes, safety_available: safetyAvailable = true } = await fetchRoutes(
        { lat: start.lat, lng: start.lng },
        { lat: end.lat, lng: end.lng }
      );
      if (!routes?.length) {
        throw new Error("Aucun itinéraire trouvé entre ces deux adresses.");
      }

      onComputed({ start, end, routes, safetyAvailable });
    } catch (err) {
      setError(err.message || "Une erreur est survenue, réessaie.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="home-screen">
      <div className="home-card">
        <button
          type="button"
          className="settings-button"
          onClick={onOpenSettings}
          aria-label="Paramètres"
          title="Paramètres"
        >
          ⚙
        </button>

        <img src={logo} alt="SafeRoute" className="home-logo" />

        <form onSubmit={handleSubmit} className="home-form">
          <AddressInput
            placeholder="Point de départ"
            dotColor="dot-green"
            value={fromText}
            onChange={setFromText}
            onSelect={setFromPlace}
            showLocate
          />

          <AddressInput
            placeholder="Destination"
            dotColor="dot-red"
            value={toText}
            onChange={setToText}
            onSelect={setToPlace}
          />

          {error && <p className="home-error">{error}</p>}

          <button type="submit" className="home-submit" disabled={loading}>
            {loading ? "Calcul en cours..." : "Calculer le trajet"}
          </button>
        </form>
      </div>
    </div>
  );
}
