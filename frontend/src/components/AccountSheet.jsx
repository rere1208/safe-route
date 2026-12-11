import { useEffect, useState } from "react";
import { IconAlert, IconClose, IconLock, IconSpinner, IconTrash } from "./Icons";

const MIN_PASSWORD = 8;

/**
 * Fenêtre du bas pour changer son mot de passe (mode "password") ou
 * supprimer son compte (mode "delete", après confirmation par mot de passe).
 */
export default function AccountSheet({ mode, onChangePassword, onDeleteAccount, onClose }) {
  const isDelete = mode === "delete";
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!current) {
      setError(isDelete ? "Confirme avec ton mot de passe." : "Indique ton mot de passe actuel.");
      return;
    }
    if (!isDelete && next.length < MIN_PASSWORD) {
      setError(`Le nouveau mot de passe doit contenir au moins ${MIN_PASSWORD} caractères.`);
      return;
    }
    setError("");
    setBusy(true);
    try {
      if (isDelete) {
        await onDeleteAccount(current);
      } else {
        await onChangePassword(current, next);
        setDone(true);
        setTimeout(onClose, 1400);
      }
    } catch (err) {
      setError(err.message || "Une erreur est survenue, réessaie.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-layer" role="presentation" onClick={onClose}>
      <form
        className="modal-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-sheet-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        noValidate
      >
        <span className="sheet-handle" aria-hidden="true" />
        <div className="modal-head">
          <span className={`place-badge ${isDelete ? "badge-danger" : "place-home"}`}>
            {isDelete ? <IconTrash size={22} /> : <IconLock size={22} />}
          </span>
          <h2 id="account-sheet-title">{isDelete ? "Supprimer mon compte" : "Changer le mot de passe"}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            <IconClose size={20} />
          </button>
        </div>

        {isDelete && (
          <p className="modal-text">
            Ton compte, ton domicile, tes lieux et ta voiture enregistrés seront effacés
            définitivement du serveur. Cette action est irréversible.
          </p>
        )}

        <label className="auth-field">
          <IconLock size={20} />
          <input
            type="password"
            placeholder={isDelete ? "Ton mot de passe" : "Mot de passe actuel"}
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </label>
        {!isDelete && (
          <label className="auth-field">
            <IconLock size={20} />
            <input
              type="password"
              placeholder={`Nouveau mot de passe (${MIN_PASSWORD} caractères min.)`}
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </label>
        )}

        {error && (
          <p className="alert alert-error" role="alert">
            <IconAlert size={18} />
            <span>{error}</span>
          </p>
        )}
        {done && <p className="alert alert-success">Mot de passe changé. Tes autres appareils sont déconnectés.</p>}

        <button
          type="submit"
          className={`btn btn-block btn-lg ${isDelete ? "btn-danger" : "btn-primary"}`}
          disabled={busy || done}
        >
          {busy ? <IconSpinner /> : isDelete ? "Supprimer définitivement" : "Enregistrer"}
        </button>
      </form>
    </div>
  );
}
