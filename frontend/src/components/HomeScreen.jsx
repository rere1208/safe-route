import { useState } from "react";
import shield from "../assets/shield.png";
import { geocodeAddress, fetchRoutes } from "../api";
import { haversineMeters } from "../geo";
import { addToHistory, clearHistory, loadHistory, shortLabel } from "../history";
import AddressInput from "./AddressInput";
import {
  IconAlert,
  IconArrowRight,
  IconHistory,
  IconSettings,
  IconShield,
  IconSpinner,
  IconSwap,
} from "./Icons";

const MIN_TRIP_METERS = 20;

async function resolvePlace(text, selected) {
  if (selected) return selected;
  const results = await geocodeAddress(text);
  if (!results?.length) {
    throw new Error(`Adresse introuvable : "${text.trim()}"`);
  }
  return results[0];
}

export default function HomeScreen({ initialFrom = null, initialTo = null, onComputed, onOpenSettings }) {
  const [fromText, setFromText] = useState(initialFrom?.label ?? "");
  const [toText, setToText] = useState(initialTo?.label ?? "");
  const [fromPlace, setFromPlace] = useState(initialFrom);
  const [toPlace, setToPlace] = useState(initialTo);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState(loadHistory);

  async function compute(fromValue, fromSelected, toValue, toSelected) {
    if (!fromValue.trim() || !toValue.trim()) {
      setError("Indique un point de départ et une destination.");
      return;
    }

    setError("");
    setLoading(true);
    try {
      const [start, end] = await Promise.all([
        resolvePlace(fromValue, fromSelected),
        resolvePlace(toValue, toSelected),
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

      setHistory(addToHistory(start, end));
      onComputed({ start, end, routes, safetyAvailable });
    } catch (err) {
      setError(err.message || "Une erreur est survenue, réessaie.");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!loading) compute(fromText, fromPlace, toText, toPlace);
  }

  function handleSwap() {
    setFromText(toText);
    setToText(fromText);
    setFromPlace(toPlace);
    setToPlace(fromPlace);
  }

  function handleRecent(item) {
    setFromText(item.from.label);
    setToText(item.to.label);
    setFromPlace(item.from);
    setToPlace(item.to);
    compute(item.from.label, item.from, item.to.label, item.to);
  }

  function handleClearHistory() {
    clearHistory();
    setHistory([]);
  }

  return (
    <div className="screen home">
      <header className="home-top">
        <div className="brand">
          <img src={shield} alt="" className="brand-logo" />
          <div>
            <div className="brand-name">SafeRoute</div>
            <div className="brand-tagline">Rentre en toute sérénité</div>
          </div>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={onOpenSettings}
          aria-label="Paramètres"
          title="Paramètres"
        >
          <IconSettings />
        </button>
      </header>

      <main className="home-main">
        <h1 className="home-title">
          Où vas-tu ?
          <small>On te propose le chemin le plus sûr, pas seulement le plus court.</small>
        </h1>

        <form onSubmit={handleSubmit} className="trip-card" noValidate>
          <div className="trip-fields">
            <div className="trip-rail" aria-hidden="true">
              <span className="rail-dot rail-start" />
              <span className="rail-line" />
              <span className="rail-dot rail-end" />
            </div>

            <div className="trip-inputs">
              <AddressInput
                placeholder="Point de départ"
                value={fromText}
                selectedLabel={fromPlace?.label}
                onChange={setFromText}
                onSelect={setFromPlace}
                showLocate
              />
              <AddressInput
                placeholder="Destination"
                value={toText}
                selectedLabel={toPlace?.label}
                onChange={setToText}
                onSelect={setToPlace}
              />
            </div>

            <button
              type="button"
              className="icon-btn swap-btn"
              onClick={handleSwap}
              aria-label="Inverser départ et destination"
              title="Inverser"
            >
              <IconSwap size={20} />
            </button>
          </div>

          {error && (
            <p className="alert alert-error" role="alert">
              <IconAlert size={18} />
              <span>{error}</span>
            </p>
          )}

          <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={loading}>
            {loading ? (
              <>
                <IconSpinner /> Recherche du trajet le plus sûr…
              </>
            ) : (
              <>
                Trouver mon trajet <IconArrowRight />
              </>
            )}
          </button>
        </form>

        {history.length > 0 && (
          <section aria-labelledby="recent-title">
            <div className="section-head">
              <h2 id="recent-title">Récents</h2>
              <button type="button" className="link-btn" onClick={handleClearHistory}>
                Effacer
              </button>
            </div>
            <ul className="recent-list">
              {history.map((item) => (
                <li key={`${item.from.lat},${item.from.lng}-${item.to.lat},${item.to.lng}`}>
                  <button
                    type="button"
                    className="recent-item"
                    onClick={() => handleRecent(item)}
                    disabled={loading}
                  >
                    <span className="recent-icon">
                      <IconHistory size={20} />
                    </span>
                    <span className="recent-text">
                      <strong>{shortLabel(item.to.label)}</strong>
                      <small>depuis {shortLabel(item.from.label)}</small>
                    </span>
                    <IconArrowRight size={18} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="home-hint">
          <IconShield size={18} />
          <span>
            Le score de sûreté tient compte de l&apos;éclairage public le long du trajet et de la
            proximité d&apos;un commissariat (données OpenStreetMap).
          </span>
        </p>
      </main>
    </div>
  );
}
