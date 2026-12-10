import { useEffect, useId, useRef, useState } from "react";
import { Geolocation } from "@capacitor/geolocation";
import { geocodeAddress, isAbortError, reverseGeocode } from "../api";
import { geolocationErrorMessage } from "../geo";
import { IconClose, IconLocate, IconSpinner } from "./Icons";

function splitLabel(label) {
  const parts = label.split(",").map((p) => p.trim());
  return { main: parts.slice(0, 2).join(", "), sub: parts.slice(2, 5).join(", ") };
}

function PinIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  );
}

export default function AddressInput({
  placeholder,
  value,
  selectedLabel,
  onChange,
  onSelect,
  showLocate = false,
}) {
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState("");
  const debounceRef = useRef(null);
  const inputRef = useRef(null);
  const listId = useId();

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);

    // Rien à chercher si le champ contient déjà l'adresse choisie.
    if (!value || value.trim().length < 3 || value === selectedLabel) {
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
        setActive(-1);
        // N'ouvre la liste que si l'utilisateur est encore dans ce champ
        // (pas après avoir validé le formulaire, par exemple).
        setOpen(document.activeElement === inputRef.current);
      } catch (err) {
        if (!isAbortError(err)) setSuggestions([]);
      }
    }, 350);

    return () => {
      clearTimeout(debounceRef.current);
      controller.abort();
    };
  }, [value, selectedLabel]);

  function handleSelect(item) {
    onSelect(item);
    onChange(item.label);
    setOpen(false);
    setSuggestions([]);
  }

  function handleChange(e) {
    onChange(e.target.value);
    onSelect(null);
    setLocateError("");
  }

  function handleClear() {
    onChange("");
    onSelect(null);
    setSuggestions([]);
    setLocateError("");
  }

  function handleKeyDown(e) {
    if (!open || suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault();
      handleSelect(suggestions[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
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

  const showList = open && suggestions.length > 0;

  return (
    <div className="addr">
      <div className="addr-field">
        <input
          ref={inputRef}
          className="addr-input"
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={placeholder}
          aria-label={placeholder}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={() => suggestions.length > 0 && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
        />
        {value && !locating && (
          <button type="button" className="addr-action" onClick={handleClear} aria-label="Effacer">
            <IconClose size={18} />
          </button>
        )}
        {showLocate && (
          <button
            type="button"
            className="addr-action addr-locate"
            onClick={handleLocate}
            disabled={locating}
            aria-label="Utiliser ma position"
            title="Utiliser ma position"
          >
            {locating ? <IconSpinner size={18} /> : <IconLocate size={20} />}
          </button>
        )}
      </div>

      {locateError && <p className="field-error">{locateError}</p>}

      {showList && (
        <ul className="suggestions" id={listId} role="listbox">
          {suggestions.map((s, i) => {
            const { main, sub } = splitLabel(s.label);
            return (
              <li
                key={`${s.lat},${s.lng},${i}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className="suggestion"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelect(s);
                }}
              >
                <span className="suggestion-icon">
                  <PinIcon />
                </span>
                <span className="suggestion-text">
                  <span className="suggestion-main">{main}</span>
                  {sub && <span className="suggestion-sub">{sub}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
