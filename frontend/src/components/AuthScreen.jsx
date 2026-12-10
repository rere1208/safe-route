import { useState } from "react";
import shield from "../assets/shield.png";
import { login, register } from "../api";
import { useSpotRotation } from "../franceSpots";
import PhotoBackdrop, { PhotoCredit } from "./PhotoBackdrop";
import {
  IconAlert,
  IconArrowRight,
  IconEye,
  IconEyeOff,
  IconLock,
  IconMail,
  IconSpinner,
  IconUser,
} from "./Icons";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MIN_PASSWORD = 8;

function validate(mode, { name, email, password }) {
  if (mode === "register" && !name.trim()) return "Indique ton prénom.";
  if (!EMAIL_RE.test(email.trim())) return "Adresse e-mail invalide.";
  if (mode === "register" && password.length < MIN_PASSWORD) {
    return `Le mot de passe doit contenir au moins ${MIN_PASSWORD} caractères.`;
  }
  if (!password) return "Indique ton mot de passe.";
  return "";
}

export default function AuthScreen({ onSignedIn, onGuest }) {
  const { spot, index, previous } = useSpotRotation(6500);
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const isRegister = mode === "register";

  function update(field) {
    return (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  }

  function switchMode(next) {
    setMode(next);
    setError("");
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (loading) return;
    const problem = validate(mode, form);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setLoading(true);
    try {
      const payload = { email: form.email.trim(), password: form.password };
      const result = isRegister
        ? await register({ ...payload, name: form.name.trim() })
        : await login(payload);
      await onSignedIn(result);
    } catch (err) {
      setError(err.message || "Une erreur est survenue, réessaie.");
      setLoading(false);
    }
  }

  return (
    <div className="screen auth">
      <PhotoBackdrop index={index} previous={previous} className="auth-backdrop" />

      <div className="auth-content">
        <header className="auth-brand">
          <img src={shield} alt="" className="auth-logo" />
          <h1>SafeRoute</h1>
          <p>Rentre à pied, chez toi ou à ta voiture, par le chemin le plus sûr.</p>
        </header>

        <PhotoCredit spot={spot} className="auth-credit" />

        <form className="auth-card" onSubmit={handleSubmit} noValidate>
          <div className="auth-tabs" role="tablist" aria-label="Connexion ou inscription">
            <span className={`auth-tabs-pill ${isRegister ? "right" : ""}`} aria-hidden="true" />
            <button
              type="button"
              role="tab"
              aria-selected={!isRegister}
              onClick={() => switchMode("login")}
            >
              Se connecter
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isRegister}
              onClick={() => switchMode("register")}
            >
              Créer un compte
            </button>
          </div>

          <div className="auth-fields" key={mode}>
            {isRegister && (
              <label className="auth-field">
                <IconUser size={20} />
                <input
                  type="text"
                  placeholder="Prénom"
                  autoComplete="given-name"
                  value={form.name}
                  onChange={update("name")}
                  maxLength={60}
                />
              </label>
            )}
            <label className="auth-field">
              <IconMail size={20} />
              <input
                type="email"
                inputMode="email"
                placeholder="Adresse e-mail"
                autoComplete="email"
                autoCapitalize="none"
                value={form.email}
                onChange={update("email")}
              />
            </label>
            <label className="auth-field">
              <IconLock size={20} />
              <input
                type={showPassword ? "text" : "password"}
                placeholder={isRegister ? `Mot de passe (${MIN_PASSWORD} caractères min.)` : "Mot de passe"}
                autoComplete={isRegister ? "new-password" : "current-password"}
                value={form.password}
                onChange={update("password")}
              />
              <button
                type="button"
                className="auth-eye"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
              >
                {showPassword ? <IconEyeOff size={20} /> : <IconEye size={20} />}
              </button>
            </label>
          </div>

          {error && (
            <p className="alert alert-error" role="alert">
              <IconAlert size={18} />
              <span>{error}</span>
            </p>
          )}

          <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={loading}>
            {loading ? (
              <>
                <IconSpinner /> {isRegister ? "Création du compte…" : "Connexion…"}
              </>
            ) : (
              <>
                {isRegister ? "Créer mon compte" : "Se connecter"} <IconArrowRight />
              </>
            )}
          </button>

          <button type="button" className="auth-guest" onClick={onGuest} disabled={loading}>
            Continuer sans compte
          </button>
        </form>
      </div>
    </div>
  );
}
