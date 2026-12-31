---
id: E-98
title: "Séparer le nombre de résultats de la loupe avec le texte à 200 %"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [E-108]
touches: [frontend/src/pages/public/MenuSearchBar.tsx, frontend/src/pages/public/MenuPublicPage.test.tsx, e2e/tests/public-layout.spec.ts]
sources: ["14-audit.md §S1", "14-audit.md §Accords"]
branch: feature/E-98-search-count-200-percent
pr: 521
---

## Contexte

Constat fait pendant [E-91](E-91-recipe-text-200-percent.md). Pendant une recherche dans le menu public, `MenuSearchBar.tsx` affiche le nombre de résultats à la fin du champ.

## Problème constaté

Mesuré sur `ee8df55c`, avec la recherche « zzzz » sans résultat, à 375 px et texte à 200 %. Positions en pixels, identiques en anglais et en français sauf la fin du compte :

| Élément | Gauche à droite | Haut à bas |
|---|---|---|
| Barre de recherche | 32 à 229 | 400 à 496 |
| Champ | 32 à 386 | 400 à 496 |
| Loupe | 56 à 96 | 428 à 468 |
| Compte, ligne 1 (« 0 ») | 32 à 50 | 411 à 445 |
| Compte, ligne 2 (« results » / « résultat ») | 32 à 121 / 131 | 451 à 485 |
| Bouton d’affichage voisin | 254 à 334 | 408 à 488 |

1. Le compte passe sur deux lignes et la seconde couvre la loupe sur 40 × 17 px.
2. Le champ dépasse sa barre, passe sous le bouton d’affichage et porte la page à 386 px. Ses marges internes (80 px à gauche, 272 px à droite) et ses bordures font déjà ses 354 px.

À 100 %, rien de tel à 320, 375, 768 et 1280 px. Le bouton qui efface la recherche est dans le champ : c’est voulu.

## Ce qu'il faut faire

- Laisser le champ rétrécir avec sa barre quand le texte est agrandi.
- Placer le compte pour qu’il ne couvre ni la loupe, ni la saisie, ni le bouton d’effacement.

## Critères d'acceptation

- [x] À 375 px et texte à 200 %, une recherche sans résultat laisse la page dans la fenêtre, dans les deux langues.
- [x] Le compte ne couvre ni la loupe, ni la saisie, ni le bouton d’effacement.
- [x] Le compte reste annoncé (`aria-live`) et la présentation à taille normale ne change pas.

## Tests à ajouter ou adapter

Étendre `public-layout.spec.ts` : la recherche filtre dans la page, aucune requête en plus n’est attendue.

## Points d'attention

- Non mesuré : une recherche avec des résultats, le texte à 150 %, 320 px à 200 %, et l’état sans recherche. Les relever avant de corriger.
- Le compte n’utilise pas `LiveResultCount`, à cause du budget du chargement public. Il n’y reste que 14 octets (139 986 octets sur 140 000, mesurés sur l’arbre frontend `2d6124f1`), à remesurer avant tout ajout.
- Mesures faites dans Chromium seul, avec une API simulée et le texte agrandi par la racine.

## Journal

- 2026-12-23 — Créée pendant E-91, identifiant réservé par le coordinateur.
- 2026-12-25 — La marge de 14 octets est une mesure historique. Attendre E-108 avant tout ajout au JavaScript public et remesurer le premier chargement sous le plafond de 140 000 octets.
- 2026-12-31 — Reprise sur `491408ab` après #518, E-108 terminée. Le propriétaire a autorisé ce jour l’essai 1/3 pour cette modification d’affichage à faible risque. Des tests précis y remplacent seulement le passage réel de `verify --targeted`. Le complet sur la tête finale, la CI, les seuils et la relecture indépendante restent obligatoires. Retour aux deux passages si la correction sort de la présentation.
- 2026-12-31 — Phase préparatoire, sans correction produit ni exécution des essais. Le parcours `public-layout` contrôle désormais à 375 px, à 100 et 200 %, en anglais et en français, ce que couvre le compte, la place de la saisie, l’effacement et la présentation normale. Aucune navigation ni requête ajoutée dans le code, coût réel à relever sur pile. Restent à mesurer avant de corriger les cas des points d’attention et le premier chargement. Dernière valeur connue, relevée pendant E-145, 139 961 octets sur 140 000.
- 2026-12-31 — Extension de `touches` à `SectionBlock.tsx`, avant de le modifier. Texte agrandi et recherche en cours, le compte placé sous le champ ajoute une ligne à la barre collante. Un essai sans cette extension cache de 32 à 42 px du titre atteint par la navigation des sections, à 150 et 200 %. Seule la marge de défilement change, et seulement quand la fenêtre est étroite en rem. Elle reste identique à taille normale. Le changement reste de la présentation, l’essai 1/3 se poursuit.
- 2026-12-31 — Extension retirée. Sur `67fa32b7`, cette marge fait perdre le lien de section actif dans 11 des 56 cas relevés, de 125 à 200 %. Le compte occupe désormais l’espace déjà présent sous le champ. La barre garde sa hauteur, `SectionBlock.tsx` et la structure du champ reviennent à la version de `491408ab`.
- 2026-12-31 — Base mesurée avant de corriger, build réel dans Chromium sans interface, API simulée, 256 cas en français et en anglais, texte agrandi par la racine puis par le réglage du navigateur. À 375 px et 200 %, le compte couvre la loupe avec 0, 1 ou 119 résultats, le champ passe de 98 px sous le bouton d’affichage, la page atteint 386 px et il ne reste aucune place pour la saisie. À 150 %, le champ passe déjà de 13 px sous le bouton. À 320 px, la loupe est couverte dès 150 %. Sans recherche, aucun défaut.
- 2026-12-31 — Correction sur `fa119047`. Sous 13 rem de large, le champ rétrécit et le compte passe dessous. Sous 6 rem, la loupe décorative s’efface, soit à 320 et 360 px avec le texte à 200 %. Aucun défaut sur les mêmes 256 cas, ni sur 816 combinaisons de largeurs et de tailles. À 100 %, 192 captures en clair et en sombre identiques au pixel près. Il reste 27 px pour la saisie à 375 px et 200 %, environ une lettre et demie. Le texte défile dans le champ.
- 2026-12-31 — Navigation contrôlée avec deux sections et une recherche à 375 px et 200 %. Le titre de la seconde section s’arrête à 4,3 px sous la barre, comme sur la base. Le parcours versionné n’a qu’une section et ne suit pas cette navigation. Il vérifie à la place que la barre garde sa hauteur pendant la recherche, sans requête. Cette assertion échoue sur `67fa32b7`.
- 2026-12-31 — JavaScript initial gzip niveau 9 de 138 821 octets sur la base à 138 903, marge de 1 097 sur 140 000. La marge de 39 octets relevée pendant E-145 précédait les fusions suivantes. CSS public de 14 339 à 14 510, précache de 20 fichiers sans administration. Restent le parcours sur pile avec son coût en requêtes, le complet, la CI et la relecture. Autres moteurs et lecteur d’écran non essayés.
- 2026-12-31 — Précisions sur `fa119047`. La comparaison des pixels sort en code 1, car un second passage de la base diffère du premier sur 3 des 192 captures, sans cause établie. Les 192 captures de la correction sont identiques au premier passage. Sans navigation de sections, à 150 et 200 %, la boîte du compte dépasse le bas de la barre de 5 à 8 px dans 88 des 256 cas. Aucun recouvrement constaté. Dans les 64 cas avec l’interrupteur « Disponibles », celui-ci reste 13 à 17 px plus bas. Non mesuré, le contenu qui défile sous la barre. L’annonce est contrôlée par la région conservée et son attribut, pas avec un lecteur d’écran. Le retour par Maj+Tab dans Firefox relève d’[E-150](E-150-public-available-filter-focus.md).
- 2026-12-31 — Après #520, `b552f6c1` fusionne `ed76b6cc` dans `d70809e5`. Les deux deltas sont inchangés, sans conflit. Sur cette fusion, les mêmes assertions du parcours passent sur le build réel et l’API simulée, les 256 cas restent sans défaut, le titre de la seconde section reste à 4,3 px sous la barre et 385 tests ciblés passent. JavaScript initial de 138 898 octets, marge de 1 102, CSS de 14 510, précache de 20 fichiers. Le ciblé réel n’a pas été lancé, selon la dérogation de l’essai 1/3. Clôture documentaire pour la PR #521. Le complet sur le dernier commit, avec le parcours sur pile et son coût en requêtes, et la relecture portent sur cette PR.
