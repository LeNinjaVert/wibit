#!/bin/sh
# Entraîne le générateur : scripts/train/all.sh <dossier> [tours] [demandes] [tentatives]
# Chaque tour construit et note demandes × tentatives parcs ; la politique finale est <dossier>/politique.json.
d=$1; tours=${2:-6}; n=${3:-220}; t=${4:-16}; mkdir -p "$d"
echo '{"modules":{},"pairs":{},"recipe":{}}' > "$d/politique.json"
for r in $(seq 1 "$tours"); do
  seq 0 3 | xargs -P 4 -I{} npx vite-node scripts/train/pool.ts "$d/politique.json" "tour$r" "$n" "$t" {}/4 "$d/$r-{}.json"
  npx vite-node scripts/train/fit.ts "$d/politique.json" "$d/suivante.json" "$d/$r"-[0-3].json && mv "$d/suivante.json" "$d/politique.json"
done
