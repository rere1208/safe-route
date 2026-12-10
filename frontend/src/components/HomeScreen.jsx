import { useEffect, useState } from "react";
import shield from "../assets/shield.png";
import { geocodeAddress, fetchRoutes } from "../api";
import { greeting, timeAgo } from "../account";
import { useSpotRotation } from "../franceSpots";
import { haversineMeters } from "../geo";
import { addToHistory, clearHistory, loadHistory, shortLabel } from "../history";
import { getCurrentPlace } from "../locate";
import AddressInput from "./AddressInput";
import PhotoBackdrop, { PhotoCredit } from "./PhotoBackdrop";
import PlaceSheet from "./PlaceSheet";
import {
  IconAlert,
  IconArrowRight,
  IconCar,
  IconCheck,
  IconEdit,
  IconHistory,
  IconHome,
  IconParking,
  IconSettings,
  IconShield,
  IconSpinner,
  IconStar,
  IconSwap,
  IconTrash,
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

export default function HomeScreen({
  initialFrom = null,
  initialTo = null,
  userName = null,
  places = {},
  onSavePlace,
  onRemovePlace,
  onComputed,
  onOpenSettings,
}) {
  const { spot, index: spotIndex, previous: spotPrevious } = useSpotRotation();
  const [fromText, setFromText] = useState(initialFrom?.label ?? "");
  const [toText, setToText] = useState(initialTo?.label ?? "");
  const [fromPlace, setFromPlace] = useState(initialFrom);
  const [toPlace, setToPlace] = useState(initialTo);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState(loadHistory);
  // Raccourci en cours : "home" | "car" | "park" (géolocalisation + calcul).
  const [busy, setBusy] = useState(null);
  const [editing, setEditing] = useState(null); // "home" | "work" | null
  const [toast, setToast] = useState(null);

  const home = places.home ?? null;
  const work = places.work ?? null;
  const car = places.car ?? null;

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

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

      const { routes, safety_available: safetyAvailable = true, night = false } = await fetchRoutes(
        { lat: start.lat, lng: start.lng },
        { lat: end.lat, lng: end.lng }
      );
      if (!routes?.length) {
        throw new Error("Aucun itinéraire trouvé entre ces deux adresses.");
      }

      setHistory(addToHistory(start, end));
      onComputed({ start, end, routes, safetyAvailable, night });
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

  /** Itinéraire depuis la position actuelle vers le domicile ou la voiture. */
  async function goTo(kind, target) {
    if (loading || busy) return;
    setError("");
    setBusy(kind);
    try {
      const here = await getCurrentPlace();
      setFromText(here.label);
      setFromPlace(here);
      setToText(target.label);
      setToPlace(target);
      await compute(here.label, here, target.label, target);
    } catch (err) {
      setError(err.message || "Position indisponible pour le moment.");
    } finally {
      setBusy(null);
    }
  }

  /** « Je me gare ici » : enregistre la position actuelle comme celle de la voiture. */
  async function park() {
    if (busy) return;
    setError("");
    setBusy("park");
    try {
      const here = await getCurrentPlace("Ma voiture");
      await onSavePlace("car", here);
      setToast("Position de ta voiture enregistrée");
    } catch (err) {
      setError(err.message || "Impossible d'enregistrer la position de ta voiture.");
    } finally {
      setBusy(null);
    }
  }

  async function forgetCar() {
    try {
      await onRemovePlace("car");
      setToast("Voiture récupérée, bonne route !");
    } catch (err) {
      setError(err.message || "Suppression impossible, réessaie.");
    }
  }

  function handleClearHistory() {
    clearHistory();
    setHistory([]);
  }

  return (
    <div className="screen home">
      <PhotoBackdrop index={spotIndex} previous={spotPrevious} className="home-hero" />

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
          {userName ? (
            <>
              <span className="home-hello">
                {greeting()} {userName}
              </span>
              Où vas-tu ?
            </>
          ) : (
            "Où vas-tu ?"
          )}
          <small>On te propose le chemin le plus sûr, pas seulement le plus court.</small>
        </h1>

        <PhotoCredit spot={spot} />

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
            {loading && !busy ? (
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

        <section aria-labelledby="places-title" className="places">
          <div className="section-head">
            <h2 id="places-title">Mes raccourcis</h2>
          </div>
          <div className="place-grid">
            <div className="place-tile">
              <button
                type="button"
                className="place-main"
                onClick={() => (home ? goTo("home", home) : setEditing("home"))}
                disabled={Boolean(busy) || loading}
              >
                <span className="place-badge place-home">
                  {busy === "home" ? <IconSpinner size={22} /> : <IconHome size={24} />}
                </span>
                <strong>{home ? "Rentrer chez moi" : "Mon domicile"}</strong>
                <small>{home ? shortLabel(home.label) : "Ajoute ton adresse"}</small>
              </button>
              {home && (
                <div className="place-actions">
                  <button type="button" onClick={() => setEditing("home")} disabled={Boolean(busy)}>
                    <IconEdit size={16} /> Modifier
                  </button>
                </div>
              )}
            </div>

            <div className="place-tile">
              <button
                type="button"
                className="place-main"
                onClick={() => (work ? goTo("work", work) : setEditing("work"))}
                disabled={Boolean(busy) || loading}
              >
                <span className="place-badge place-work">
                  {busy === "work" ? <IconSpinner size={22} /> : <IconStar size={24} />}
                </span>
                <strong>Travail / École</strong>
                <small>{work ? shortLabel(work.label) : "Ajoute une adresse"}</small>
              </button>
              {work && (
                <div className="place-actions">
                  <button type="button" onClick={() => setEditing("work")} disabled={Boolean(busy)}>
                    <IconEdit size={16} /> Modifier
                  </button>
                </div>
              )}
            </div>

            <div className={`place-tile wide ${car ? "has-car" : ""}`}>
              <button
                type="button"
                className="place-main"
                onClick={() => (car ? goTo("car", car) : park())}
                disabled={Boolean(busy) || loading}
              >
                <span className="place-badge place-car">
                  {busy === "car" || busy === "park" ? (
                    <IconSpinner size={22} />
                  ) : car ? (
                    <IconCar size={24} />
                  ) : (
                    <IconParking size={24} />
                  )}
                </span>
                <strong>{car ? "Retour à ma voiture" : "Je me gare ici"}</strong>
                <small>
                  {car
                    ? `Garée ${timeAgo(car.saved_at)} · ${shortLabel(car.label)}`
                    : "Enregistre où tu laisses ta voiture"}
                </small>
              </button>
              {car && (
                <div className="place-actions">
                  <button type="button" onClick={park} disabled={Boolean(busy)}>
                    <IconParking size={16} /> Garée ici
                  </button>
                  <button type="button" onClick={forgetCar} disabled={Boolean(busy)}>
                    <IconTrash size={16} /> Récupérée
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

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

      {toast && (
        <div className="home-toast" role="status">
          <span className="home-toast-check">
            <IconCheck size={18} />
          </span>
          {toast}
        </div>
      )}

      {editing && (
        <PlaceSheet
          kind={editing}
          current={places[editing] ?? null}
          onSave={(place) => onSavePlace(editing, place)}
          onRemove={() => onRemovePlace(editing)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
