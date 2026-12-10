import { useEffect, useRef, useState } from "react";
import { Geolocation } from "@capacitor/geolocation";
import { geocodeAddress, reverseGeocode } from "../api";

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

    debounceRef.current = setTimeout(async () => {
      try {
        const results = await geocodeAddress(value);
        setSuggestions(results);
        setOpen(true);
      } catch {
        setSuggestions([]);
      }
    }, 400);

    return () => clearTimeout(debounceRef.current);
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

    try {
      const position = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 10000,
      });
      const place = await reverseGeocode(position.coords.latitude, position.coords.longitude);
      handleSelect(place);
    } catch (err) {
      setLocateError(err.message || "Position refusée ou indisponible.");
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
