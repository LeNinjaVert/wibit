# Personnes de la visite (mode Play)

`public/people/people.bin` contient les corps, le squelette et les mouvements utilisés pendant la
visite. Il est fabriqué une fois, hors ligne ; l'application se contente de le lire
(`src/people/data.ts`) au premier lancement de la visite.

## Refaire le fichier

```bash
node scripts/people/bake.mjs <makehuman>/makehuman/data <cmu-mocap>/data
```

- `bake.mjs` : 10 corpulences, vêtements, gilet, cheveux, trois niveaux de détail ;
- `clips.mjs` : 40 mouvements choisis et bouclés ; `bvh.mjs` : lecture des captations ;
- `preview.ts` : planche de contrôle (à ouvrir avec le serveur de développement) ;
- `publics.ts` : vignettes « Pour qui ? » de la fenêtre « Un parc sur mesure » (`public/publics/`).

## Sources et droits

- **Corps, squelette, poids** : MakeHuman, domaine public (CC0).
- **Mouvements** : CMU Graphics Lab Motion Capture Database, utilisables dans un produit commercial
  (les données seules ne se revendent pas). « The data used in this project was obtained from
  mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. »
- Vêtements, gilets, cheveux, visages, eau, ciel et arbres : créés pour ce projet.
