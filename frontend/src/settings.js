const STORAGE_KEY = "saferoute_settings";

export const DEFAULT_SETTINGS = {
  voiceEnabled: true,
  avatar: "pedestrian", // "pedestrian" | "python"
  theme: "auto", // "auto" (suit le téléphone) | "light" | "dark"
};

export const THEMES = {
  auto: "Automatique",
  light: "Clair",
  dark: "Sombre",
};

/** Applique le thème choisi à toute la page (voir [data-theme] dans App.css). */
export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === "light" || theme === "dark") {
    root.dataset.theme = theme;
  } else {
    delete root.dataset.theme;
  }
}

export const AVATARS = {
  pedestrian: { emoji: "🚶", label: "Piéton" },
  python: { emoji: "🐍", label: "Python" },
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // stockage indisponible (ex: navigation privée) : on continue sans persister
  }
}
