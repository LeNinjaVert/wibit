# My Park CDLD — configurateur 3D de parcs aquatiques gonflables (MVP)

> Nom de travail neutre (défini dans `src/brand.ts`), pas une appellation officielle de la marque.

Outil web de conception de parcs aquatiques gonflables, construit sur le catalogue **Wibit**, inspiré de Boaz Create :
catalogue de modules en 3D, assemblage par aimantation, devis estimatif en temps réel,
contrôle des règles de sécurité et — **fonction différenciante** — un générateur de
**parcs aléatoires cohérents** (🎲).

> MVP de démonstration destiné à être présenté à Wibit Sports. Les modèles 3D sont des
> reconstructions procédurales à partir des dimensions du catalogue public ; prix,
> capacités et ancrages sont des estimations. Après accord, on branchera les fichiers 3D
> et la grille tarifaire officiels.

## Démarrer

```bash
npm install
```

```bash
npm run dev
```

Puis ouvrir l'URL affichée (par défaut http://localhost:5173). Pour les comptes et l'enregistrement
en ligne, lancer aussi l'API dans un second terminal :

```bash
npm run dev:api
```

Production : `npm run build` puis `npm start` (serveur Node : site + API). Sans `DATABASE_URL`,
les comptes et parcs sont stockés dans `data/db.json` ; avec `DATABASE_URL`, dans PostgreSQL.
Définir `SESSION_SECRET` (chaîne aléatoire) en production. Tests : `npm test`.

Administration : les comptes dont l'e-mail figure dans `ADMIN_EMAILS` (liste séparée par des virgules)
deviennent administrateurs à leur prochaine connexion ; l'interface est sur `/admin`.
`ADMIN_EMAIL` + `ADMIN_PASSWORD` garantissent un compte administrateur : créé au démarrage s'il
n'existe pas, et remis sur ce mot de passe à chaque démarrage. `SEED_DEMO=1` charge les données de
démonstration au démarrage s'il n'y en a pas encore.
`GOOGLE_CLIENT_ID` (identifiant client OAuth « Application Web », public) active « Continuer avec Google » dans
les fenêtres de connexion ; sans lui, le bouton n'apparaît pas. Dans la console Google Cloud, déclarer l'adresse
du site dans « Origines JavaScript autorisées ». Un compte déjà ouvert avec la même adresse n'est relié à Google
qu'après saisie de son mot de passe.
Données de démonstration (comptes fictifs `@demo.parkcraft.fr`, société suffixée « (démo) ») :

```bash
npm run seed:demo
```

Ajouter `-- --reset` pour supprimer d'abord les comptes de démonstration existants, ou `-- --if-empty` pour ne rien faire s'il y en a déjà.

Parcours client : deux questions (pour qui, où : lac type ou vrai lac sur la carte), le parc est généré aussitôt, puis « En parler à un conseiller » en un seul formulaire (coordonnées, création du compte, message). La création de compte propose une case, jamais cochée d'avance, pour accepter d'être contacté ; la date de l'accord est gardée, modifiable dans le profil, et l'administration filtre et exporte les comptes à contacter. Pas de connexion obligatoire à l'ouverture.

## Fonctionnalités

| Fonction | Détail |
| --- | --- |
| Catalogue | 88 modules Wibit (Fun, MatchTrack, WatchLine, Technique, Autonomes) avec dimensions, hauteur et profondeur officielles, vignettes 3D, recherche et filtres. |
| Scène 3D | Plan d'eau paramétrable (longueur, largeur, profondeur), plage de sable texturée, berge immergée, écume, pelouse, ciel, ombres, grille, ligne de sécurité 3 m. |
| Créer un projet | Fenêtre d'accueil en trois cartes illustrées (captures du moteur 3D, `public/start/`) : **Bac à sable** (lac imaginaire), **Piscine** (bassin carrelé 25 × 12,5 m, 25 × 15 m ou 50 × 25 m, profondeur 2 m, marge de 1,5 m aux parois, lignes de nage, margelle, plage dallée) et **Vrai terrain** (carte : adresse, géolocalisation « Me localiser », vraie forme du lac). Chaque carte démarre avec un parc généré. En dessous : connexion (ou « Ouvrir un de mes parcs ») et description du projet par écrit. |
| Dernières générations | Panneau « Modèles de parcs » : les 3 dernières générations aléatoires (miniature, modules, capacité, prix) pour revenir à une proposition, puis les modèles. |
| Piscine | Bassin carrelé (lignes de nage, margelle, échelles inox, plots de départ), plage dallée, haie, local technique, arbres. « Modèles de piscine » (seuls modèles affichés en mode piscine) : 3 pour les bassins de 25 m (« Mercredi des enfants », « Challenge 25 m » chronométré, « Famille 25 m ») et 3 pour 50 m (« Kids Splash », « Fun Pool », « SportsPool ») ; ils s'appliquent au bassin affiché sans en changer les dimensions. Pas de carte ni de GPS en mode piscine. |
| Aménagements | Gradins 3 et 5 rangs, transats et parasol, chaise de surveillance, jardinières (panneau Plan d'eau). Disponibles seulement en mode piscine, posés par défaut autour du bassin. Masqués pendant la conception : visibles en mode Play (cinématique), quand le panneau Plan d'eau est ouvert, ou via Affichage. Clic pour sélectionner, glisser pour déplacer, R pour pivoter, Suppr pour retirer. Hors règles et hors devis. |
| Drapeau de départ | Outil drapeau (D) : clic sur la berge (calé sur le bord de l'eau) ou en pleine eau (drapeau sur une bouée, l'accès est posé à cet endroit) pour fixer le départ du parc. Le parc existant est recalé d'un bloc (accès au drapeau, sortie vers le large) ; s'il ne tient pas à cet endroit, un nouveau parc est généré depuis le drapeau. Les générations suivantes (bouton, modèles, assistant) démarrent toutes au drapeau. |
| Modes séparés | Piscine d'un côté, lacs et sites réels de l'autre : dernières générations, modèles, projets enregistrés (« Mes projets de piscine » / « de parc ») et assistant (exemples, réponses rapides, cahier des charges) ne se mélangent pas. En piscine, « Remodeler le bassin » (forme libre ou bouton « Forme lagon ») ; un bassin de forme libre n'a pas de lignes de nage ni de plots. |
| Plage en cinématique | Pendant la visite, sur un lac ou un vrai terrain : petit ponton en bois jusqu'au début de l'eau devant l'accès, caisse et file d'attente, vendeur de glaces, palmiers ; un plan de caméra « arrivée à la plage » les montre. |
| Visuels officiels | `npm run refs:wibit` lit la page « All modules » de wibitsports.com et écrit `src/catalog/references.json` (89 modules : référence, dimensions, hauteur, profondeur, rendu produit, photos). L'inspecteur d'un module affiche son visuel officiel. |
| Modèles 3D | Les 89 modules sont dessinés en code, sans fichier 3D externe : `src/models/handmade.ts`, `fun.ts` (GuardTower, Dome, Bend, DipBars, Deck3, Hop, WiggleBoard), `obstacles.ts` et `builders.ts`, d'après les rendus officiels et les dimensions des fiches. Les postes des maîtres-nageurs sont dans `src/catalog/posts.ts` (GuardTower : plateforme du milieu, sous le toit). |
| Catalogue 2D / 3D | Page `/catalogue` (lien « Fiches 2D / 3D » dans le catalogue de l'outil) : pour chaque module, rendu produit officiel à côté de sa version 3D, dimensions officielles et de l'outil, hauteur, profondeur, capacité, prix ; recherche, filtres par gamme, visionneuse 3D en rotation libre, impression / PDF. |
| Site réel | « Partir de mon site réel » (fenêtre de démarrage ou panneau Plan d'eau) : recherche d'adresse ou de lac, navigation libre sur carte satellite (uniquement pour choisir l'endroit), point posé à l'endroit du parc. Le contour réel du plan d'eau est détecté (OpenStreetMap / Overpass, ou contour du lac trouvé par la recherche) ou dessiné à la main. Par défaut le plan d'eau entier (jusqu'à 1,5 km) devient l'espace aquatique du projet ; au-delà, une zone de travail orientée sur la berge la plus proche, avec les vraies berges autour. La 3D garde le décor stylisé habituel (sable, herbe) : seule la géographie est reprise. Géoréférencé (plan d'ancrage GPS exact). |
| Écrire : une demande | Bouton jaune « Écrivez votre parc » (« Écrire » sur téléphone, et lien dans la fenêtre de départ), premier onglet du panneau, à gauche du parc : le client écrit sa demande en français (« budget 500 000 €, 200 personnes, parcours sportif chronométré »), l'assistant rassemble le cahier des charges au fil de la conversation (budget, capacité, public, intensité, toboggan, boucle, parcours chronométré d'un seul tenant, taille du plan d'eau), pose les questions qui manquent, affiche une fiche récapitulative ; le bouton « Proposer ce parc » (ou « Proposer un parc d'après notre échange », ou une demande comme « vas-y, propose ») génère le parc et le résume (capacité atteinte, budget, longueur du parcours, points forts) ; relances « moins cher », « plus grand », « une autre version »… Compréhension locale par défaut ; avec `ANTHROPIC_API_KEY` sur le serveur, Claude interprète les demandes libres (limité à 20 messages/min et 200/jour par adresse IP). |
| Rivage remodelable | Clic sur la plage (ou touche B) : glisser les points du rivage, en ajouter / supprimer ; crique, avancée de terre, berge irrégulière. Règles, générateur et stylo respectent le nouveau contour. |
| Édition | Glisser-déposer depuis le catalogue, clic = accrocher au module sélectionné, aimantation des connexions (Alt pour désactiver), rotation R / Maj+R, Ctrl+D, Suppr, flèches, multi-sélection Maj+clic, annuler / rétablir. |
| Contrôle des règles | 15 règles (chevauchement, distance au bord, profondeur, zones de glisse, anti-coincement, accès, transitions de hauteur, enchaînements, surveillance, public…) — cliquer sur une alerte sélectionne les modules concernés. |
| Devis | Total HT, capacité, emprise, nomenclature, produits à prévoir (ancrages, bouées, gilets, bateau). |
| Générateur | « Parc surprise » (un clic) ou « Sur mesure » (réglages). Les modules sortent de l'eau l'un après l'autre, puis une carte propose un autre parc, la visite ou l'enregistrement. Parc cohérent selon public, capacité, intensité, boucle InfinityLoop, grand toboggan, modules autonomes. Déterministe par graine. |
| Stylo main levée | Bouton « Stylo » (touche P) : le tracé est redressé et interprété (ligne droite, segments avec virages à 45° / 90°, arcs, boucle fermée), puis rempli de modules alignés et réellement connectés, selon les règles du générateur. Commencer près d'une connexion libre prolonge un parc existant. Annulable en un Ctrl+Z. |
| Budget | Budget maximum dans le générateur (produits à prévoir inclus). |
| Mes parcs & mes modules | Un seul panneau, deux onglets : « Mes projets » (parcs enregistrés, import) et « Mes modules » (client connecté) : bibliothèque des modules possédés, un passeport par module (n° de série, mise en service, statut, emplacement, prochain contrôle, historique des contrôles et réparations avec coûts, impression, export CSV) ; propositions à partir de ces modules : réagencement sans achat, ou avec un budget complémentaire (ex. +20 000 €) : agrandir le parc actuel ou deux nouveaux agencements, avec la liste des modules à acheter. **Usage et usure** : chaque passeport tient l'utilisation d'une saison type (jours d'ouverture, heures par jour, fréquentation) et les saisons relevées (heures réelles) ; l'usure est estimée d'après une durée de vie de référence par type de module (3 500 h pour la glisse et les tours, 4 500 h pour les obstacles, 6 000 h pour les bases et jonctions, valeurs de travail) et les réparations (+4 % chacune), d'où la saison pour laquelle un module neuf sera nécessaire (filtre « À remplacer »). L'admin voit les modules de chaque client, et l'écran **Parc installé** agrège tous les clients : remplacements à prévoir par saison et par module (stock à anticiper, export CSV), clients à contacter pour un renouvellement, modules les plus achetés (projets gagnés, devis en cours, parc déclaré). Ancien onglet « Saison prochaine » remplacé : Stock de modules possédés (import .json / .csv « module ; quantité » ou parc affiché) ; « Agrandir le parc affiché » avec un budget (ex. +50 000 €) ; « Nouvelle composition avec mon stock ». |
| Plan d'ancrage | Position GPS + azimut du large ; export GPX (GPS Garmin, traceurs, Navionics, OsmAnd), KML (Google Earth, téléphone), CSV et plan imprimable. Ancres numérotées dans l'ordre de pose (tournée en bateau). |
| Visiter | Baigneurs animés (parcours, pauses, trampolines, sauts, toboggans, nage, groupes d'amis), fréquentation 10–100 % de la capacité, caméra cinématique ou libre. |
| Comptes | Fenêtre de connexion à l'ouverture (ou « Continuer sans compte »), inscription avec société et téléphone, « Mes parcs » enregistrés en ligne, import d'un parc existant. |
| Demande de devis | Bouton « En parler à un conseiller », dans le bilan du parc : le parc est enregistré dans le compte du client et transmis à l'équipe commerciale avec son message. |
| Écrire : un mot sur l'eau | Deuxième onglet du même panneau, carte en tête des Modèles, ou la demande « écris BONJOUR » : lettres (A à Z), chiffres, `! ? . - + ♥` composés en modules et lisibles vus de dessus (`src/generator/letters.ts`). 24 caractères, retour à la ligne automatique, plan d'eau agrandi si besoin (jamais un vrai lac ni une piscine), marche de remontée sur chaque lettre, postes de surveillance en option. Chaque lettre est un parcours : toboggans aux extrémités, jeux entre les nœuds, trois versions par signe pour que deux lettres identiques diffèrent ; trois ambiances (« Toboggans et jeux », « Sensations fortes », « Modules plats »). Les garnitures sont calculées par `npx vite-node scripts/letters/compose.ts` et rangées dans `src/generator/letters.json`. |
| Administration (`/admin`) | **Aujourd'hui** : ce qu'il y a à faire (demandes sans réponse, actions prévues, fins d'essai, aide à proposer). **Prospects** : fiches par étape (nouveau, projet, échange demandé, proposition envoyée, gagné, perdu), à glisser ou à changer dans la fiche ; l'étape suit l'activité tant que l'équipe ne la fixe pas, et une nouvelle demande la rouvre. **Clients pro** : accès, essai, utilisation, contrôles et remplacements de modules ; jamais de devis. Fiche commune : échanges notés, prochaine action datée, notes, projets, modules, historique. Une personne qui n'a ni accepté d'être contactée ni rien demandé n'apparaît pas dans les choses à faire. Aussi : vue d'ensemble, projets et propositions (chiffrage imprimable), parc installé, galerie, catalogue, comptes. |
| Modèles de parcs | Kids Lagoon, Family Beach, AquaTrack, SportsPark XL, Lake Resort. |
| Exports | Devis PDF (impression), liste Excel (CSV), projet JSON, capture PNG, lien de partage (projet encodé dans l'URL). Sauvegarde automatique dans le navigateur. |

## Architecture

```
src/
  catalog/modules.ts     catalogue Wibit : dimensions, ports de connexion, zones d'eau libre, estimations
  core/                  géométrie 2D (rotation, OBB, aimantation), graphe de connexions
  rules/validate.ts      moteur de règles R01–R15 + statistiques / devis
  generator/             générateur de parcs (grammaire + retour arrière + sélection par score)
  models/builders.ts     modèles 3D dessinés en code (three.js)
  scene/                 viewport 3D (interaction, surcouches), vignettes du catalogue
  editor/store.ts        état, sélection, historique
  ui/, io/               panneaux, dialogues, exports
docs/REGLES.md           règles de conception proposées (à valider avec Wibit)
```

Le moteur (catalogue, règles, générateur) n'a **aucune dépendance à three.js** : il est
testable en Node et réutilisable côté serveur.

### Modifier un modèle 3D

`buildModel(spec)` dans `src/models/builders.ts` est le seul point d'entrée. Repère : x = longueur,
z = largeur, y = hauteur, ligne d'eau en y = 0. `tests/models.test.ts` vérifie les 89 modules.
