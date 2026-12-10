import { useState } from "react";
import { timeAgo } from "../account";
import { shortLabel } from "../history";
import { AVATARS, THEMES, saveSettings } from "../settings";
import PlaceSheet from "./PlaceSheet";
import AccountSheet from "./AccountSheet";
import {
  IconArrowRight,
  IconAuto,
  IconBack,
  IconCar,
  IconHome,
  IconLock,
  IconLogout,
  IconStar,
  IconMoon,
  IconSun,
  IconTrash,
  IconUser,
  IconVolume,
} from "./Icons";

const THEME_ICONS = { auto: IconAuto, light: IconSun, dark: IconMoon };

export default function SettingsScreen({
  settings,
  onChange,
  onBack,
  session,
  onSignOut,
  onSavePlace,
  onRemovePlace,
  onChangePassword,
  onDeleteAccount,
}) {
  const [editing, setEditing] = useState(null); // "home" | "work" | null
  const [accountSheet, setAccountSheet] = useState(null); // "password" | "delete" | null
  const places = session?.places ?? {};
  const isUser = session?.mode === "user";

  function update(patch) {
    const next = { ...settings, ...patch };
    saveSettings(next);
    onChange(next);
  }

  return (
    <div className="screen">
      <header className="topbar">
        <button type="button" className="icon-btn" onClick={onBack} aria-label="Retour">
          <IconBack />
        </button>
        <h1>Paramètres</h1>
        <span className="topbar-spacer" />
      </header>

      <div className="settings-body">
        <section>
          <h2 className="group-title">Compte</h2>
          <div className="group-card">
            <div className="row row-static">
              <span className="row-icon avatar-initial">
                {isUser ? session.user.name.charAt(0).toUpperCase() : <IconUser size={20} />}
              </span>
              <span className="row-text">
                <strong>{isUser ? session.user.name : "Sans compte"}</strong>
                <small>
                  {isUser
                    ? session.user.email
                    : "Tes lieux restent sur cet appareil uniquement"}
                </small>
              </span>
            </div>
            <button type="button" className="row row-button" onClick={onSignOut}>
              <span className="row-icon row-icon-muted">
                {isUser ? <IconLogout size={20} /> : <IconArrowRight size={20} />}
              </span>
              <span className="row-text">
                <strong>{isUser ? "Se déconnecter" : "Se connecter ou créer un compte"}</strong>
                {!isUser && <small>Retrouve ton domicile et ta voiture partout</small>}
              </span>
            </button>
            {isUser && (
              <button type="button" className="row row-button" onClick={() => setAccountSheet("password")}>
                <span className="row-icon row-icon-muted">
                  <IconLock size={20} />
                </span>
                <span className="row-text">
                  <strong>Changer le mot de passe</strong>
                </span>
              </button>
            )}
            {isUser && (
              <button
                type="button"
                className="row row-button row-danger"
                onClick={() => setAccountSheet("delete")}
              >
                <span className="row-icon badge-danger">
                  <IconTrash size={20} />
                </span>
                <span className="row-text">
                  <strong>Supprimer mon compte</strong>
                  <small>Efface toutes tes données du serveur</small>
                </span>
              </button>
            )}
          </div>
        </section>

        <section>
          <h2 className="group-title">Mes lieux</h2>
          <div className="group-card">
            <button type="button" className="row row-button" onClick={() => setEditing("home")}>
              <span className="row-icon place-home">
                <IconHome size={20} />
              </span>
              <span className="row-text">
                <strong>Domicile</strong>
                <small>{places.home ? shortLabel(places.home.label) : "Non renseigné, touche pour l'ajouter"}</small>
              </span>
            </button>
            <button type="button" className="row row-button" onClick={() => setEditing("work")}>
              <span className="row-icon place-work">
                <IconStar size={20} />
              </span>
              <span className="row-text">
                <strong>Travail / École</strong>
                <small>{places.work ? shortLabel(places.work.label) : "Non renseigné, touche pour l'ajouter"}</small>
              </span>
            </button>
            <div className="row row-static">
              <span className="row-icon place-car">
                <IconCar size={20} />
              </span>
              <span className="row-text">
                <strong>Ma voiture</strong>
                <small>
                  {places.car
                    ? `Garée ${timeAgo(places.car.saved_at)} · ${shortLabel(places.car.label)}`
                    : "Utilise « Je me gare ici » sur l'accueil"}
                </small>
              </span>
              {places.car && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => onRemovePlace("car")}
                  aria-label="Oublier la position de la voiture"
                >
                  <IconTrash size={18} />
                </button>
              )}
            </div>
          </div>
        </section>

        <section>
          <h2 className="group-title">Navigation</h2>
          <div className="group-card">
            <label className="row">
              <span className="row-icon">
                <IconVolume size={20} />
              </span>
              <span className="row-text">
                <strong>Guidage vocal</strong>
                <small>Annonce chaque changement de direction</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                checked={settings.voiceEnabled}
                onChange={(e) => update({ voiceEnabled: e.target.checked })}
              />
            </label>
          </div>
        </section>

        <section>
          <h2 className="group-title">Avatar sur la carte</h2>
          <div className="choice-grid" role="radiogroup" aria-label="Avatar">
            {Object.entries(AVATARS).map(([key, { emoji, label }]) => {
              const selected = settings.avatar === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`choice avatar-${key} ${selected ? "selected" : ""}`}
                  onClick={() => update({ avatar: key })}
                >
                  <span className="avatar-emoji">{emoji}</span>
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <h2 className="group-title">Apparence</h2>
          <div className="segmented" role="radiogroup" aria-label="Thème">
            {Object.entries(THEMES).map(([key, label]) => {
              const Icon = THEME_ICONS[key];
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={settings.theme === key}
                  onClick={() => update({ theme: key })}
                >
                  <Icon size={16} />
                  {label}
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <h2 className="group-title">À propos</h2>
          <div className="group-card about">
            <strong>SafeRoute</strong> — projet Open Innovation EPSI, groupe 5.
            <br />
            Itinéraires piétons classés selon l&apos;éclairage public et la proximité des
            commissariats. Cartes et données © contributeurs OpenStreetMap. Photos de
            l&apos;accueil : Wikimedia Commons (auteurs et licences indiqués sous chaque photo).
          </div>
        </section>
      </div>
      {editing && (
        <PlaceSheet
          kind={editing}
          current={places[editing] ?? null}
          onSave={(place) => onSavePlace(editing, place)}
          onRemove={() => onRemovePlace(editing)}
          onClose={() => setEditing(null)}
        />
      )}
      {accountSheet && (
        <AccountSheet
          mode={accountSheet}
          onChangePassword={onChangePassword}
          onDeleteAccount={onDeleteAccount}
          onClose={() => setAccountSheet(null)}
        />
      )}
    </div>
  );
}
