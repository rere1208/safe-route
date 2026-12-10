import { useState } from "react";
import shield from "../assets/shield.png";
import { forgotPassword, login, register, resetPassword } from "../api";
import { useSpotRotation } from "../franceSpots";
import PhotoBackdrop, { PhotoCredit } from "./PhotoBackdrop";
import {
  IconAlert,
  IconArrowRight,
  IconBack,
  IconEye,
  IconEyeOff,
  IconLock,
  IconMail,
  IconSpinner,
  IconUser,
} from "./Icons";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MIN_PASSWORD = 8;

function validate(mode, { name, email, password, code }) {
  if (mode === "register" && !name.trim()) return "Indique ton prénom.";
  if (!EMAIL_RE.test(email.trim())) return "Adresse e-mail invalide.";
  if (mode === "forgot") return "";
  if (mode === "reset" && !/^\d{6}$/.test(code.trim())) return "Le code contient 6 chiffres.";
  if ((mode === "register" || mode === "reset") && password.length < MIN_PASSWORD) {
    return `Le mot de passe doit contenir au moins ${MIN_PASSWORD} caractères.`;
  }
  if (!password) return "Indique ton mot de passe.";
  return "";
}

const SUBMIT_LABELS = {
  login: ["Se connecter", "Connexion…"],
  register: ["Créer mon compte", "Création du compte…"],
  forgot: ["Recevoir un code", "Envoi…"],
  reset: ["Changer le mot de passe", "Enregistrement…"],
};

export default function AuthScreen({ onSignedIn, onGuest }) {
  const { spot, index, previous } = useSpotRotation(6500);
  const [mode, setMode] = useState("login"); // "login" | "register" | "forgot" | "reset"
  const [form, setForm] = useState({ name: "", email: "", password: "", code: "" });
  const [info, setInfo] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const isRegister = mode === "register";
  const isRecovery = mode === "forgot" || mode === "reset";

  function update(field) {
    return (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  }

  function switchMode(next) {
    setMode(next);
    setError("");
    setInfo("");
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
      const email = form.email.trim();
      if (mode === "forgot") {
        await forgotPassword(email);
        setMode("reset");
        setForm((f) => ({ ...f, password: "", code: "" }));
        setInfo(`Si un compte existe pour ${email}, un code à 6 chiffres vient d'y être envoyé.`);
        setLoading(false);
        return;
      }
      const result =
        mode === "reset"
          ? await resetPassword({ email, code: form.code.trim(), newPassword: form.password })
          : isRegister
            ? await register({ email, password: form.password, name: form.name.trim() })
            : await login({ email, password: form.password });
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
          {isRecovery ? (
            <div className="auth-recovery-head">
              <button
                type="button"
                className="icon-btn"
                onClick={() => switchMode("login")}
                aria-label="Retour à la connexion"
              >
                <IconBack size={20} />
              </button>
              <h2>Mot de passe oublié</h2>
            </div>
          ) : (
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
          )}

          {info && <p className="alert alert-success">{info}</p>}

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
            {mode === "reset" && (
              <label className="auth-field">
                <IconLock size={20} />
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="Code reçu (6 chiffres)"
                  maxLength={6}
                  value={form.code}
                  onChange={update("code")}
                />
              </label>
            )}
            {mode !== "forgot" && (
              <label className="auth-field">
                <IconLock size={20} />
                <input
                  type={showPassword ? "text" : "password"}
                  placeholder={
                    mode === "reset"
                      ? `Nouveau mot de passe (${MIN_PASSWORD} caractères min.)`
                      : isRegister
                        ? `Mot de passe (${MIN_PASSWORD} caractères min.)`
                        : "Mot de passe"
                  }
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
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
            )}
            {mode === "login" && (
              <button type="button" className="auth-forgot" onClick={() => switchMode("forgot")}>
                Mot de passe oublié ?
              </button>
            )}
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
                <IconSpinner /> {SUBMIT_LABELS[mode][1]}
              </>
            ) : (
              <>
                {SUBMIT_LABELS[mode][0]} <IconArrowRight />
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
