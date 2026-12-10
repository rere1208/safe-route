import { Geolocation } from "@capacitor/geolocation";
import { reverseGeocode } from "./api";
import { geolocationErrorMessage } from "./geo";

/**
 * Position actuelle avec une adresse lisible si possible.
 * Lève une Error au message compréhensible si le GPS échoue ; si seule la
 * recherche d'adresse échoue, renvoie quand même les coordonnées.
 */
export async function getCurrentPlace(fallbackLabel = "Ma position") {
  let position;
  try {
    position = await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 30000,
    });
  } catch (err) {
    throw new Error(geolocationErrorMessage(err), { cause: err });
  }

  const { latitude: lat, longitude: lng } = position.coords;
  try {
    const place = await reverseGeocode(lat, lng);
    return { label: place.label, lat, lng };
  } catch {
    return { label: fallbackLabel, lat, lng };
  }
}
