# Base de parcs

`parcs.json` : parcs qui servent à entraîner le générateur et à mesurer ses progrès.

Ces parcs sont **générés**, pas relevés sur le terrain. Les seules références réelles sont les six parcs et les
six parcours de piscine de `src/generator/patterns.ts` : ils fixent le rythme, les secteurs et les carrefours
que la note de conception récompense.

## Comment la base est faite

1. `scripts/train/all.sh <dossier>` construit des milliers de parcs, sur des lacs et des piscines variés, pour les
   quatre publics. À chaque tour, chaque parc est noté (`src/generator/quality.ts`) et les choix des meilleurs
   gagnent du poids (`scripts/train/fit.ts`). Résultat : `src/generator/trained.json`, lu par le générateur.
2. `scripts/train/base.ts` garde les mieux notés, sans erreur ni alerte, distincts (au plus 80 % de modules en
   commun dans un même groupe, deux parcs par demande) et équilibrés entre publics, tailles et plans d'eau.
3. `scripts/train/compare.ts` et `table.mjs` comparent deux versions du générateur sur des demandes jamais vues.

## Format

- `construits` : nombre de parcs construits et notés ; `types` : identifiants des modules.
- `parcs[]` : `n`, `demande` (public, places, intensité), `plan` (longueur, largeur, profondeur, contour `x, z, x, z…`
  en mètres), `note` sur 100 et `details`, `places`, `boucles`, `secteurs`, et `modules` : une suite de
  `indice du type, x, z, rotation en degrés`.
