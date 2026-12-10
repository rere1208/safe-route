// Mise en forme à la française des durées, distances et heures.

export function formatMinutes(seconds) {
  return Math.max(1, Math.round(seconds / 60));
}

export function formatDuration(seconds) {
  const minutes = formatMinutes(seconds);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h} h ${String(m).padStart(2, "0")}`;
}

export function formatDistance(meters) {
  if (meters < 950) {
    // Arrondi à 10 m : plus lisible en marchant qu'un chiffre au mètre près.
    return `${Math.max(0, Math.round(meters / 10) * 10)} m`;
  }
  return `${(meters / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} km`;
}

export function formatArrival(secondsFromNow, now = new Date()) {
  const arrival = new Date(now.getTime() + secondsFromNow * 1000);
  return arrival.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}
