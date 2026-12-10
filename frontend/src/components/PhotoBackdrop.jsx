import { FRANCE_SPOTS } from "../franceSpots";

/**
 * Fond photo animé : fondu enchaîné entre deux photos et léger zoom lent
 * (effet « Ken Burns »). Chaque photo garde la même clé tant qu'elle est
 * affichée, pour que son animation ne redémarre pas pendant le fondu.
 */
export default function PhotoBackdrop({ index, previous, className = "" }) {
  const shown = previous == null || previous === index ? [index] : [previous, index];
  return (
    <div className={`photo-backdrop ${className}`} aria-hidden="true">
      {shown.map((i) => (
        <div
          key={i}
          className={`photo-slide ${i === index ? "is-active" : "is-leaving"}`}
          style={{ backgroundImage: `url("${FRANCE_SPOTS[i].image}")` }}
        />
      ))}
      <div className="photo-shade" />
    </div>
  );
}

export function PhotoCredit({ spot, className = "" }) {
  return (
    <a
      key={spot.image}
      className={`photo-credit ${className}`}
      href={spot.source}
      target="_blank"
      rel="noreferrer"
      title={`Photo : ${spot.credit} (Wikimedia Commons)`}
    >
      <strong>{spot.name}</strong>
      <span>
        {spot.region} · © {spot.credit}
      </span>
    </a>
  );
}
