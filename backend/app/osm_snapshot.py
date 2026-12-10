"""Télécharge les données de sûreté (éclairage, commissariats, parcs) d'une
zone depuis OpenStreetMap et les enregistre dans app/data/osm_lille.json.gz.

Le score de sûreté s'en sert en priorité : il reste disponible et rapide même
quand Overpass est saturé. À relancer de temps en temps (une fois par mois
suffit) pour profiter des mises à jour d'OpenStreetMap :

    python -m app.osm_snapshot
    python -m app.osm_snapshot --bbox 50.55,2.90,50.75,3.25   (zone sud,ouest,nord,est)
"""

import argparse
import gzip
import json
import sys
from datetime import datetime, timezone

from .safety import SNAPSHOT_PATH, fetch_overpass, parse_overpass
from .upstream import UpstreamError

# Métropole européenne de Lille (sud, ouest, nord, est).
DEFAULT_BBOX = (50.55, 2.90, 50.75, 3.25)


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")  # accents lisibles dans la console Windows
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--bbox", help="sud,ouest,nord,est (par défaut : métropole lilloise)")
    args = parser.parse_args(argv)
    bbox = tuple(float(v) for v in args.bbox.split(",")) if args.bbox else DEFAULT_BBOX
    if len(bbox) != 4:
        parser.error("--bbox attend 4 nombres : sud,ouest,nord,est")

    print(f"Téléchargement des données OpenStreetMap pour {bbox}… (jusqu'à quelques minutes)")
    try:
        elements = fetch_overpass(bbox, timeout_s=180, budget_s=900)
    except UpstreamError as exc:
        print(f"Échec : {exc}. Réessaie plus tard (Overpass est peut-être saturé).", file=sys.stderr)
        return 1

    data = parse_overpass(elements)
    data["bbox"] = list(bbox)
    data["generated_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    SNAPSHOT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(SNAPSHOT_PATH, "wt", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"), ensure_ascii=False)

    counts = {k: len(v) for k, v in data.items() if isinstance(v, list) and k != "bbox"}
    size_kb = SNAPSHOT_PATH.stat().st_size // 1024
    print(f"Enregistré dans {SNAPSHOT_PATH} ({size_kb} Ko) : {counts}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
