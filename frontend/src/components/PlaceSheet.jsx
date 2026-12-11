import { useEffect, useState } from "react";
import { geocodeAddress } from "../api";
import AddressInput from "./AddressInput";
import { PLACE_KINDS } from "../account";
import { IconAlert, IconClose, IconHome, IconSpinner, IconStar, IconTrash } from "./Icons";

const KIND_ICONS = { home: IconHome, work: IconStar };

/** Fenêtre (feuille du bas) pour enregistrer ou supprimer un lieu (domicile, travail). */
export default function PlaceSheet({ kind = "home", current, onSave, onRemove, onClose }) {
  const { title, placeholder } = PLACE_KINDS[kind];
  const Icon = KIND_ICONS[kind] ?? IconHome;
  const [text, setText] = useState(current?.label ?? "");
  const [selected, setSelected] = useState(current ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function handleSave(e) {
    e.preventDefault();
    if (!text.trim()) {
      setError("Indique une adresse.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      let place = selected?.label === text ? selected : null;
      if (!place) {
        const results = await geocodeAddress(text);
        if (!results?.length) throw new Error(`Adresse introuvable : "${text.trim()}"`);
        place = results[0];
      }
      await onSave(place);
      onClose();
    } catch (err) {
      setError(err.message || "Enregistrement impossible, réessaie.");
      setBusy(false);
    }
  }

  async function handleRemove() {
    setBusy(true);
    try {
      await onRemove();
      onClose();
    } catch (err) {
      setError(err.message || "Suppression impossible, réessaie.");
      setBusy(false);
    }
  }

  return (
    <div className="modal-layer" role="presentation" onClick={onClose}>
      <form
        className="modal-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="place-sheet-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSave}
        noValidate
      >
        <span className="sheet-handle" aria-hidden="true" />
        <div className="modal-head">
          <span className={`place-badge place-${kind}`}>
            <Icon size={22} />
          </span>
          <h2 id="place-sheet-title">{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            <IconClose size={20} />
          </button>
        </div>

        <AddressInput
          placeholder={placeholder}
          value={text}
          selectedLabel={selected?.label}
          onChange={setText}
          onSelect={setSelected}
          showLocate
        />

        {error && (
          <p className="alert alert-error" role="alert">
            <IconAlert size={18} />
            <span>{error}</span>
          </p>
        )}

        <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={busy}>
          {busy ? <IconSpinner /> : "Enregistrer"}
        </button>
        {current && (
          <button type="button" className="btn btn-secondary btn-block" onClick={handleRemove} disabled={busy}>
            <IconTrash size={18} /> Supprimer cette adresse
          </button>
        )}
      </form>
    </div>
  );
}
