import { useEffect, useRef, useState } from "react";
import { Geolocation } from "@capacitor/geolocation";
import { geocodeAddress, isAbortError, reverseGeocode } from "../api";
import { geolocationErrorMessage } from "../geo";

export default function AddressInput({
  placeholder,
  dotColor,
  value,
  onChange,
  onSelect,
  showLocate = false,
}) {
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState("");
  const debounceRef = useRef(null);
  const lastSelectedRef = useRef(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (!value || value.trim().length < 3 || value === lastSelectedRef.current) {
      setSuggestions([]);
      return;
    }

    // Annule la recherche précédente : sans ça, une réponse lente à une
    // ancienne saisie pourrait écraser les suggestions de la saisie actuelle.
    const controller = new AbortController();

    debounceRef.current = setTimeout(async () => {
      try {
        const results = await geocodeAddress(value, { signal: controller.signal });
        setSuggestions(results);
        setOpen(true);
      } catch (err) {
        if (!isAbortError(err)) setSuggestions([]);
      }
    }, 400);

    return () => {
      clearTimeout(debounceRef.current);
      controller.abort();
    };
  }, [value]);

  function handleSelect(item) {
    lastSelectedRef.current = item.label;
    onSelect(item);
    onChange(item.label);
    setOpen(false);
    setSuggestions([]);
  }

  function handleChange(e) {
    lastSelectedRef.current = null;
    onChange(e.target.value);
    onSelect(null);
  }

  async function handleLocate() {
    setLocateError("");
    setLocating(true);

    let position;
    try {
      position = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 30000,
      });
    } catch (err) {
      setLocateError(geolocationErrorMessage(err));
      setLocating(false);
      return;
    }

    const { latitude: lat, longitude: lng } = position.coords;
    try {
      handleSelect(await reverseGeocode(lat, lng));
    } catch {
      // Le GPS a fonctionné : même sans adresse lisible, on peut partir de
      // ces coordonnées plutôt que de bloquer l'utilisateur.
      handleSelect({ label: "Ma position", lat, lng });
    } finally {
      setLocating(false);
    }
  }

  return (
    <div className="address-input">
      <label className="home-input">
        <span className={`dot ${dotColor}`} />
        <input
          type="text"
          placeholder={placeholder}
          value={value}
          onChange={handleChange}
          onFocus={() => suggestions.length > 0 && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
        />
        {showLocate && (
          <button
            type="button"
            className="locate-button"
            onClick={handleLocate}
            disabled={locating}
            aria-label="Utiliser ma position"
            title="Utiliser ma position"
          >
            {locating ? "…" : "📍"}
          </button>
        )}
      </label>

      {locateError && <p className="home-error">{locateError}</p>}

      {open && suggestions.length > 0 && (
        <ul className="address-suggestions">
          {suggestions.map((s, i) => (
            <li key={i} onMouseDown={() => handleSelect(s)}>
              {s.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
