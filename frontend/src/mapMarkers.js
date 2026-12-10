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
