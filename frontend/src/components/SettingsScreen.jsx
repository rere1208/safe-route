import { AVATARS, saveSettings } from "../settings";

export default function SettingsScreen({ settings, onChange, onBack }) {
  function update(patch) {
    const next = { ...settings, ...patch };
    saveSettings(next);
    onChange(next);
  }

  return (
    <div className="result-screen">
      <div className="result-header">
        <button className="back-button" onClick={onBack} aria-label="Retour">
          ←
        </button>
        <span>PARAMÈTRES</span>
      </div>

      <div className="settings-content">
        <div className="settings-section">
          <div className="settings-label">Guidage vocal</div>
          <label className="settings-switch">
            <input
              type="checkbox"
              checked={settings.voiceEnabled}
              onChange={(e) => update({ voiceEnabled: e.target.checked })}
            />
            <span>{settings.voiceEnabled ? "Activé" : "Désactivé"}</span>
          </label>
        </div>

        <div className="settings-section">
          <div className="settings-label">Avatar de navigation</div>
          <div className="avatar-options">
            {Object.entries(AVATARS).map(([key, { emoji, label }]) => (
              <button
                key={key}
                type="button"
                className={`avatar-option ${
                  settings.avatar === key ? "avatar-option-selected" : ""
                }`}
                onClick={() => update({ avatar: key })}
              >
                <span className="avatar-emoji">{emoji}</span>
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
