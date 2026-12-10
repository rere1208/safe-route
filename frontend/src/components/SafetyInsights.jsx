import { formatDistance } from "../format";
import { IconAlert, IconBulb, IconShield } from "./Icons";

/** Petites pastilles qui expliquent le score d'un trajet. */
export default function SafetyInsights({ safety, night }) {
  if (!safety) return null;
  const litPercent = Math.round(safety.lit_ratio * 100);
  return (
    <div className="insights">
      <span className={`insight ${litPercent >= 80 ? "good" : litPercent >= 50 ? "" : "bad"}`}>
        <IconBulb size={13} /> Éclairé à {litPercent} %
      </span>
      {safety.nearest_police_m != null && safety.nearest_police_m <= 1500 && (
        <span className="insight">
          <IconShield size={13} /> Police à {formatDistance(safety.nearest_police_m)}
        </span>
      )}
      {safety.dark_ratio > 0 && (
        <span className={`insight ${night ? "bad" : ""}`}>
          <IconAlert size={13} /> Parc ou bois sombre
        </span>
      )}
    </div>
  );
}
