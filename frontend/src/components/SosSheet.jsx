import { useEffect } from "react";
import { IconClose, IconMail, IconPhone } from "./Icons";

function mapLink({ lat, lng }) {
  const la = lat.toFixed(5);
  const ln = lng.toFixed(5);
  return `https://www.openstreetmap.org/?mlat=${la}&mlon=${ln}#map=18/${la}/${ln}`;
}

/**
 * Aide d'urgence pendant le trajet : appel du 17 ou du 112 en un toucher, et
 * SMS prérempli avec la position (le téléphone demande le destinataire).
 */
export default function SosSheet({ position, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const smsBody = encodeURIComponent(
    `J'ai besoin d'aide. Ma position : ${mapLink(position)}`
  );

  return (
    <div className="modal-layer" role="presentation" onClick={onClose}>
      <div
        className="modal-sheet sos-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sos-title"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="sheet-handle" aria-hidden="true" />
        <div className="modal-head">
          <span className="sos-badge" aria-hidden="true">
            SOS
          </span>
          <h2 id="sos-title">Besoin d&apos;aide ?</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            <IconClose size={20} />
          </button>
        </div>

        <a className="sos-action sos-police" href="tel:17">
          <IconPhone size={22} />
          <span>
            <strong>Appeler la police</strong>
            <small>17 · gratuit, 24 h/24</small>
          </span>
        </a>
        <a className="sos-action sos-urgence" href="tel:112">
          <IconPhone size={22} />
          <span>
            <strong>Appeler les urgences</strong>
            <small>112 · numéro d&apos;urgence européen</small>
          </span>
        </a>
        <a className="sos-action sos-sms" href={`sms:?&body=${smsBody}`}>
          <IconMail size={22} />
          <span>
            <strong>Envoyer ma position par SMS</strong>
            <small>À un proche, avec un lien vers la carte</small>
          </span>
        </a>
        <a className="sos-action sos-sms" href={`sms:114?&body=${smsBody}`}>
          <IconMail size={22} />
          <span>
            <strong>SMS au 114</strong>
            <small>Urgences par SMS, si tu ne peux pas parler</small>
          </span>
        </a>
      </div>
    </div>
  );
}
