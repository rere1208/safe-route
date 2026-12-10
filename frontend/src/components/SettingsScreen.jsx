import { AVATARS, THEMES, saveSettings } from "../settings";
import { IconAuto, IconBack, IconMoon, IconSun, IconVolume } from "./Icons";

const THEME_ICONS = { auto: IconAuto, light: IconSun, dark: IconMoon };

export default function SettingsScreen({ settings, onChange, onBack }) {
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
            commissariats. Cartes et données © contributeurs OpenStreetMap.
          </div>
        </section>
      </div>
    </div>
  );
}
