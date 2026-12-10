import { useEffect, useState } from "react";
import HomeScreen from "./components/HomeScreen";
import ResultScreen from "./components/ResultScreen";
import NavigationScreen from "./components/NavigationScreen";
import SettingsScreen from "./components/SettingsScreen";
import AuthScreen from "./components/AuthScreen";
import TrackScreen from "./components/TrackScreen";
import ErrorBoundary from "./components/ErrorBoundary";
import { applyTheme, loadSettings } from "./settings";
import { useAccount } from "./account";
import { IconWifiOff } from "./components/Icons";
import "./App.css";

function useOnlineStatus() {
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

function Screens() {
  const {
    session,
    signIn,
    continueAsGuest,
    signOut,
    setPlace,
    removePlace,
    changePassword,
    deleteAccount,
  } = useAccount();
  const [trip, setTrip] = useState(null);
  const [activeTrip, setActiveTrip] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState(loadSettings);
  // Dernière recherche : l'accueil la réaffiche quand on revient en arrière.
  const [lastQuery, setLastQuery] = useState({ from: null, to: null });

  useEffect(() => {
    applyTheme(settings.theme);
  }, [settings.theme]);

  function handleComputed(result) {
    setLastQuery({ from: result.start, to: result.end });
    setTrip(result);
  }

  if (!session) {
    return <AuthScreen onSignedIn={signIn} onGuest={continueAsGuest} />;
  }

  if (showSettings) {
    return (
      <SettingsScreen
        settings={settings}
        onChange={setSettings}
        onBack={() => setShowSettings(false)}
        session={session}
        onSignOut={() => {
          setShowSettings(false);
          signOut();
        }}
        onSavePlace={setPlace}
        onRemovePlace={removePlace}
        onChangePassword={changePassword}
        onDeleteAccount={async (password) => {
          await deleteAccount(password);
          setShowSettings(false);
        }}
      />
    );
  }

  if (!trip) {
    return (
      <HomeScreen
        initialFrom={lastQuery.from}
        initialTo={lastQuery.to}
        userName={session.mode === "user" ? session.user.name : null}
        places={session.places ?? {}}
        onSavePlace={setPlace}
        onRemovePlace={removePlace}
        onComputed={handleComputed}
        onOpenSettings={() => setShowSettings(true)}
      />
    );
  }

  if (activeTrip) {
    return (
      <NavigationScreen
        trip={activeTrip}
        settings={settings}
        userName={session.mode === "user" ? session.user.name : null}
        onExit={() => setActiveTrip(null)}
      />
    );
  }

  return <ResultScreen trip={trip} onBack={() => setTrip(null)} onStart={setActiveTrip} />;
}

// Lien de suivi envoyé à un proche : https://…/?suivi=<id>
const TRACK_ID = new URLSearchParams(window.location.search).get("suivi");

export default function App() {
  const online = useOnlineStatus();

  if (TRACK_ID) {
    return (
      <ErrorBoundary>
        <TrackScreen shareId={TRACK_ID} />
      </ErrorBoundary>
    );
  }

  return (
    <>
      {!online && (
        <div className="offline-banner" role="status">
          <IconWifiOff size={16} />
          Hors ligne : les recherches et le calcul d&apos;itinéraire sont indisponibles.
        </div>
      )}
      <ErrorBoundary>
        <Screens />
      </ErrorBoundary>
    </>
  );
}
