import { useState } from "react";
import HomeScreen from "./components/HomeScreen";
import ResultScreen from "./components/ResultScreen";
import NavigationScreen from "./components/NavigationScreen";
import SettingsScreen from "./components/SettingsScreen";
import { loadSettings } from "./settings";
import "./App.css";

export default function App() {
  const [trip, setTrip] = useState(null);
  const [activeTrip, setActiveTrip] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState(loadSettings);

  if (showSettings) {
    return (
      <SettingsScreen
        settings={settings}
        onChange={setSettings}
        onBack={() => setShowSettings(false)}
      />
    );
  }

  if (!trip) {
    return <HomeScreen onComputed={setTrip} onOpenSettings={() => setShowSettings(true)} />;
  }

  if (activeTrip) {
    return (
      <NavigationScreen trip={activeTrip} settings={settings} onExit={() => setActiveTrip(null)} />
    );
  }

  return <ResultScreen trip={trip} onBack={() => setTrip(null)} onStart={setActiveTrip} />;
}
