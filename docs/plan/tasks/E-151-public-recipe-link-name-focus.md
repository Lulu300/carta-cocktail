---
id: E-151
title: "Garder le nom de la recette lisible quand son lien reçoit le focus au clavier"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: []
touches: [frontend/src/pages/public/PublicCocktailItem.tsx, frontend/src/pages/public/PublicCocktailItem.test.tsx, frontend/src/index.css, e2e/tests/search.public.spec.ts]
sources: []
branch:
pr:
---

## Contexte

En liste et en grille, chaque [carte de cocktail](../../../frontend/src/pages/public/PublicCocktailItem.tsx) du [menu public](../../../frontend/src/pages/public/MenuPublicPage.tsx) forme un lien. La barre collante peut en masquer le titre au clavier. Un visiteur voit alors un morceau du contour, un ingrédient ou le nom de la recette suivante et risque d’ouvrir la mauvaise fiche.

## Problème constaté

Sur `6888be57340af791b733588adf2a8c4d8abbfa00`, Chromium 159 sans interface, API simulée, invité, français sombre, mouvement réduit, sans injection de styles. Régler la police standard du navigateur à 32 px avant navigation (200 %). Repartir du haut dans un contexte neuf pour chaque vue à 320 × 553 puis 320 × 812 px.

1. Sur la carte « Été » du site « 🍸 Carta », placer « Lime 1 » à « Lime 10 » dans « Aperitif » et « Lime 11 » à « Lime 20 » dans « Classics ». Ces recettes disponibles et sans photo ont la description « Orange and lime » et l’ingrédient « Lime ». Ajouter « Kiwi » et « Peach », une par section.
2. Après chargement des polices, aller au champ par Tab, saisir « Lime » et attendre les 20 résultats. Garder la liste par défaut ou atteindre « Vue grille » par Tab et appuyer sur Entrée. Continuer par Tab jusqu’à « Disponibles ». Laisser le filtre éteint.
3. Appuyer trois fois sur Tab pour atteindre les recettes 1, 2 et 3, puis trois fois sur Maj+Tab pour revenir aux recettes 2 et 1 et au filtre. Attendre la stabilisation à chaque arrêt, sans molette ni autre action.

Les dix arrivées sur les liens à chaque hauteur se répartissent ainsi, hors filtre. Les nombres indiquent la hauteur dégagée du texte du titre, en pixels CSS sur 51.

| Vue et hauteur | Tab 1 | Tab 2 | Tab 3 | Maj+Tab 2 | Maj+Tab 1 |
|---|---:|---:|---:|---:|---:|
| Liste 553 | 0 | 51 | 0 | 0 | 0 |
| Grille 553 | 0 | 8,38 | 0 | 0 | 0 |
| Liste 812 | 51 | 51 | 51 | 0 | 0 |
| Grille 812 | 51 | 51 | 51 | 0 | 51 |

À 553 px, huit titres sont entièrement masqués et un seul est entier. À 812 px, les six titres sont entiers à l’aller, puis trois des quatre retours masquent le titre. En liste, au retour de « Lime 3 » à « Lime 2 », la position verticale reste à 1 127 px. Le titre du lien focalisé va de 272,38 à 323,38 px derrière la barre qui finit à 364 px. Le « Lime » visible dans le contour est l’ingrédient. « Lime 3 » appartient au lien suivant.

## Ce qu'il faut faire

Reproduire sur la base de travail et rendre le nom lisible à l’arrivée du focus au clavier dans les deux sens et les deux vues. Préserver la présentation et la navigation existantes. Laisser le visiteur faire défiler librement après cette arrivée.

## Critères d'acceptation

- [ ] À 320 × 553 et 320 × 812 px dans le scénario décrit, à chacune des cinq arrivées par vue et par hauteur, le lien attendu a le focus, son indicateur de focus est perceptible et son nom entier est lisible sous la barre et dans la fenêtre. Vérifier notamment « Lime 2 » au retour depuis « Lime 3 ».
- [ ] À 375 × 553 et 375 × 812 px en liste, le premier Tab depuis le filtre dégage le nom entier à 200 %. Conserver les témoins lisibles à 100 % aux deux largeurs et hauteurs.
- [ ] Si le nom tient dans la zone dégagée, toutes ses lignes sont lisibles à l’arrivée. Pour un nom plus haut que cette zone, au moins une ligne complète est lisible si la place le permet. La suite reste accessible par défilement manuel, sans retour forcé, perte de focus ni troncature ajoutée.
- [ ] Conserver l’ordre de tabulation, la recherche, le compte, les sections, la vue et l’état du filtre, sans défilement horizontal ni requête supplémentaires au passage du focus. Entrée ouvre la bonne recette. Le retour à la carte conserve la recherche et la position.

## Tests à ajouter ou adapter

- Montrer l’échec puis la réussite en navigateur. Dans le [parcours de recherche](../../../e2e/tests/search.public.spec.ts), examiner la visite à deux sections avant activation du filtre. Vérifier que la recherche conserve les deux sections et que la géométrie reproduit la coupe. Réutiliser les libellés et les [aides clavier](../../../e2e/support/keyboard.ts). Rétablir fenêtre, taille du texte, vue mémorisée et état du menu pour la suite. Mesurer le [quota](../../../scripts/test-stack/README.md#adding-a-journey) avant tout ajout.
- Reprendre aussi les témoins sur API simulée. Attendre les polices et des positions stables sans imposer le focus, déplacer la page ni attendre un changement de défilement. Vérifier la destination et le titre exact de niveau 2 dans le lien focalisé. Comparer les fragments de son texte au bas réel de la barre, à la fenêtre et aux limites du lien. Contrôler le recouvrement et comparer les captures. Le [contrôle du haut du contour](../../../e2e/support/layout.ts) ne suffit pas.
- Couvrir un nom long, y compris sans espace. Préserver dans les [tests du composant](../../../frontend/src/pages/public/PublicCocktailItem.test.tsx) le titre dans le lien, sa destination et l’accès aux recettes indisponibles. Conserver les contrôles de [F-22](F-22-available-only-filter.md) et d’[E-75](E-75-restore-menu-search.md).

## Points d'attention

- Il reste 189 ou 448 px sous les barres pour des cartes de 367,98 px en liste et 454,48 px en grille. Ne pas exiger toute la carte ou les quatre côtés du contour quand ils ne tiennent pas. Garder un seul arrêt clavier par lien et les retours à la ligne d’[E-96](E-96-menu-names-cut.md).
- Le trajet complet a été mesuré à 320 px et 200 % seulement. Les témoins à 375 px ou à 100 % portent sur le premier passage en liste. Compléter les parcours dans les deux thèmes, en français et anglais, en mouvement normal et réduit sur les moteurs de la [matrice](../../agents/frontend.md#playwright). Distinguer police standard du navigateur et agrandissement de la racine CSS.
- Préserver les ancres de section et la navigation horizontale d’[E-125](E-125-section-nav-focus-offscreen-after-enter-tab.md). Planifier les modifications du parcours l’une après l’autre avec E-148 (indicateur de section) et E-150 (filtre focalisé). Faire de même pour [la feuille commune](../../../frontend/src/index.css) avec [E-145](E-145-public-location-text-and-dialog.md).
- Remesurer l’espace libre après toute modification de l’en-tête, du filtre ou de la barre, notamment pour [E-98](E-98-search-count-200-percent.md). Mesurer le chargement public sur la base effective et après correction. Respecter les 140 000 octets de JavaScript gzip et le précache, sans présumer du gain d’[E-144](E-144-public-js-headroom-after-menu.md).

## Journal

- 2026-12-30 — À 320 et 375 × 553 px en liste à 200 %, « Lime 1 » disparaît dès le premier Tab depuis le filtre, avant toute molette. Un essai modifiant seulement le filtre laisse cette coupe inchangée. À 320 px, un second relevé sans injection confirme le défaut en liste et en grille et le retrouve au retour par Maj+Tab même à 812 px de haut.
