const SIZE = 64;
const STROKE = 7;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function scoreColor(score) {
  if (score >= 75) return "var(--safe)";
  if (score >= 60) return "var(--alt)";
  return "var(--fast)";
}

/** Jauge circulaire du score de sécurité (0-100), ou « n/d » si inconnu. */
export default function ScoreRing({ score }) {
  const known = typeof score === "number";
  const value = known ? Math.max(0, Math.min(100, score)) : 0;
  const offset = CIRCUMFERENCE * (1 - value / 100);

  return (
    <div
      className="score-ring"
      role="img"
      aria-label={known ? `Score de sécurité : ${value} sur 100` : "Score de sécurité indisponible"}
    >
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
        <circle
          className="score-ring-track"
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          strokeWidth={STROKE}
        />
        {known && (
          <circle
            className="score-ring-value"
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            fill="none"
            style={{ stroke: scoreColor(value) }}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={offset}
          />
        )}
      </svg>
      <div className="score-ring-label">
        <strong style={{ color: known ? scoreColor(value) : "var(--text-3)" }}>
          {known ? value : "—"}
        </strong>
        <span>{known ? "sûreté" : "n/d"}</span>
      </div>
    </div>
  );
}
