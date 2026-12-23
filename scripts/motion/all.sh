#!/bin/sh
# Mesure tout le catalogue en parallèle : scripts/motion/all.sh <dossier> [secondes]
d=$1; s=${2:-20}; mkdir -p "$d"
seq 1 11 | xargs -P 4 -I{} npx vite-node scripts/motion/bench.ts "$s" {}/11 "$d/{}.json"
npx vite-node scripts/motion/total.ts "$d"
