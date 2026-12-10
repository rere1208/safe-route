import L from "leaflet";
import { AVATARS } from "./settings";

// Marqueurs de carte dessinés en CSS (voir .marker-* dans App.css) :
// nets sur tous les écrans, aux couleurs de l'appli, sans images à charger.

export const startIcon = L.divIcon({
  className: "",
  html: '<div class="marker-start"></div>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

export const endIcon = L.divIcon({
  className: "",
  html: '<div class="marker-end"></div>',
  iconSize: [34, 34],
  // La pointe du repère (coin bas-gauche tourné de 45°) tombe sur l'adresse.
  iconAnchor: [17, 40],
});

export function userIcon(avatarKey) {
  const key = AVATARS[avatarKey] ? avatarKey : "pedestrian";
  return L.divIcon({
    className: "",
    html: `<div class="user-marker avatar-${key}"><div class="user-marker-dot"><span class="avatar-emoji">${AVATARS[key].emoji}</span></div></div>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}

export const policeIcon = L.divIcon({
  className: "",
  html: '<div class="marker-police" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/></svg></div>',
  iconSize: [30, 30],
  iconAnchor: [15, 15],
});
