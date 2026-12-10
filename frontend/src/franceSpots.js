import { useEffect, useState } from "react";

// Photos de beaux endroits de France affichées en fond de l'accueil et de la
// page de connexion. Toutes viennent de Wikimedia Commons, sous licence libre :
// l'auteur et la licence sont affichés avec chaque photo, comme ces licences
// l'exigent, avec un lien vers la page d'origine. Les fichiers sont dans
// public/spots (réduits à 1080 px) pour s'afficher vite, même hors ligne.
const page = (file) => `https://commons.wikimedia.org/wiki/File:${file}`;

export const FRANCE_SPOTS = [
  {
    name: "Le Mont-Saint-Michel",
    region: "Normandie",
    image: "/spots/mont-saint-michel.jpg",
    credit: "Lynx1211, CC BY-SA 4.0",
    source: page("Mont_St_Michel_in_the_afternoon.jpg"),
  },
  {
    name: "Les gorges du Verdon",
    region: "Provence-Alpes-Côte d'Azur",
    image: "/spots/verdon.jpg",
    credit: "kallerna, CC BY-SA 4.0",
    source: page("Verdon_Gorge_1.jpg"),
  },
  {
    name: "Annecy",
    region: "Auvergne-Rhône-Alpes",
    image: "/spots/annecy.jpg",
    credit: "Roman Boed, CC BY 2.0",
    source: page("Annecy,_France_(37635411615).jpg"),
  },
  {
    name: "La cité de Carcassonne",
    region: "Occitanie",
    image: "/spots/carcassonne.jpg",
    credit: "Chensiyuan, CC BY-SA 4.0",
    source: page("1_carcassonne_aerial_2016.jpg"),
  },
  {
    name: "La Petite Venise, Colmar",
    region: "Grand Est",
    image: "/spots/colmar.jpg",
    credit: "Svein-Magne Tunli, CC BY-SA 4.0",
    source: page("La_Petite_Venise_Colmar_Alsace_tunliweb_04.jpg"),
  },
  {
    name: "La dune du Pilat",
    region: "Nouvelle-Aquitaine",
    image: "/spots/dune-du-pilat.jpg",
    credit: "Larrousiney, CC BY-SA 3.0",
    source: page("DunePyla.JPG"),
  },
  {
    name: "Le château de Chambord",
    region: "Centre-Val de Loire",
    image: "/spots/chambord.jpg",
    credit: "Benh LIEU SONG, CC BY-SA 3.0",
    source: page("Chambord_Castle_Northwest_facade.jpg"),
  },
  {
    name: "Gordes",
    region: "Provence-Alpes-Côte d'Azur",
    image: "/spots/gordes.jpg",
    credit: "Jean-Christophe Benoist, CC BY 3.0",
    source: page("Gordes_pano.jpg"),
  },
  {
    name: "La calanque d'En-Vau",
    region: "Bouches-du-Rhône",
    image: "/spots/en-vau.jpg",
    credit: "kallerna, CC BY-SA 4.0",
    source: page("En-Vau_calanque_1.jpg"),
  },
  {
    name: "Le pont du Gard",
    region: "Occitanie",
    image: "/spots/pont-du-gard.jpg",
    credit: "Benh LIEU SONG, CC BY-SA 3.0",
    source: page("Pont_du_Gard_BLS.jpg"),
  },
  {
    name: "Rocamadour",
    region: "Occitanie",
    image: "/spots/rocamadour.jpg",
    credit: "Velvet, CC BY-SA 4.0",
    source: page("Rocamadour_vue_cote.JPG"),
  },
  {
    name: "La tour Eiffel",
    region: "Paris",
    image: "/spots/tour-eiffel.jpg",
    credit: "Benh LIEU SONG, domaine public",
    source: page("Tour_Eiffel_Wikimedia_Commons.jpg"),
  },
];

/**
 * Fait défiler les photos : renvoie la photo affichée et la précédente (qui
 * reste dessous pendant le fondu). Commence sur une photo au hasard.
 */
export function useSpotRotation(intervalMs = 7000) {
  const [state, setState] = useState(() => ({
    index: Math.floor(Math.random() * FRANCE_SPOTS.length),
    previous: null,
  }));

  useEffect(() => {
    const next = (state.index + 1) % FRANCE_SPOTS.length;
    // Précharge la suivante pour que le fondu ne montre jamais une image vide.
    const img = new Image();
    img.src = FRANCE_SPOTS[next].image;
    const timer = setTimeout(() => setState({ index: next, previous: state.index }), intervalMs);
    return () => clearTimeout(timer);
  }, [state.index, intervalMs]);

  return { spot: FRANCE_SPOTS[state.index], index: state.index, previous: state.previous };
}
