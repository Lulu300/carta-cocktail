---
id: E-62
title: "Carte publique : une mise en page qui suit l'écran (grille, page cocktail, sections)"
phase: E
lane: frontend
criticite: haute
effort: M
status: done
owner: agent
depends_on: []
touches: [frontend/src/pages/public/, frontend/src/components/layout/PublicLayout.tsx, frontend/src/components/ui/LanguageSelector.tsx, frontend/src/components/ui/Icon.tsx, frontend/src/utils/menuViewMode.ts, frontend/src/i18n/locales/public/, frontend/AGENTS.md, e2e/tests/public-layout.spec.ts, AGENTS.md]
sources: []
branch: fix/E-62-public-menu-layout
pr: 320
---

## Contexte

L'audit graphique du 2026-11-28 relève des défauts de la carte publique qui ne dépendent pas de la direction artistique : ils se corrigent sous les couleurs et les polices actuelles. La nouvelle palette et les polices viendront dans E-64. Le badge de doses (D1, I4) et l'affichage d'un cocktail indisponible (M11) sont traités par E-63.

## Problème constaté

- **D2.** La carte reste dans `max-w-4xl` (896 px) avec deux colonnes figées : 47 % d'un écran 1920, 35 % d'un 2560. Sur un téléphone, une carte de 400 px de haut par écran : la carte de 12 cocktails mesure 5 675 px à 375 px. La bascule grille/liste prend une ligne à elle seule au-dessus de la recherche.
- **I2.** La page cocktail est une colonne de 640 px à toutes les largeurs : à 1920 px, la photo 16:9 fait 640×360 et la recette passe sous la ligne de flottaison.
- **I3.** Les cocktails rangés dans aucune section forment un bloc titré « Sans section », affiché en premier et en tête de la navigation des sections : un mot d'administrateur lu par le client comme le premier chapitre de la carte.
- **I10.** Le nom du site est tronqué dans l'en-tête mobile (« 🍸 Le Comptoir de … »).
- **M4.** En vue liste, les puces d'ingrédients passent sur deux ou trois lignes : une ligne de la liste mesure 210 px à 375 px.
- **M9.** La navigation des sections est coupée au bord de l'écran sans indiquer qu'elle défile.

## Ce qu'il faut faire

1. Conteneur public `max-w-[88rem]` avec des marges `clamp(1rem, 4vw, 3rem)`, pour la carte et l'accueil.
2. Grille `repeat(auto-fill, minmax(min(100%, 18rem), 1fr))` avec un `gap` fluide ; photos des cartes en 4:3, `GRID_PHOTO_SIZES` recalculé.
3. Sous `sm`, la vue compacte en ligne par défaut (vignette carrée de 88 px) ; un choix du visiteur, mémorisé, reste prioritaire.
4. Bascule grille/liste en icônes, dans la barre collante, à côté de la recherche.
5. Page cocktail : deux colonnes dès `lg`, photo 4:5 collante à gauche, recette à droite, `max-w-[72rem]`.
6. Cocktails sans section à la fin, sans titre, hors de la navigation, quand la carte a d'autres sections.
7. Nom du site sur deux lignes au lieu d'être tronqué sur mobile.
8. Vue liste : ingrédients sur une ligne tronquée séparés par « · », tags masqués.
9. Navigation des sections : masque en dégradé sur les bords.

## Critères d'acceptation

- [x] La carte et l'accueil utilisent le conteneur 88rem et ses marges fluides ; la grille donne 1, 2, 3 et 4 colonnes à 375, 768, 1280 et 1920 px.
- [x] Les photos des cartes sont en 4:3 et `GRID_PHOTO_SIZES` suit la nouvelle grille.
- [x] Sous `sm`, la carte s'ouvre en vue liste (vignette 88 px) ; un choix mémorisé l'emporte sur la largeur.
- [x] La bascule grille/liste, en icônes, est dans la barre collante à côté de la recherche ; `data-testid="public-cocktails-grid-view"` est conservé.
- [x] La page cocktail passe en deux colonnes dès `lg` (photo 4:5 collante, `max-w-[72rem]`) ; l'impression garde une colonne.
- [x] Les cocktails sans section sont à la fin, sans titre et hors de la navigation ; une carte sans section est inchangée.
- [x] Le nom du site n'est plus tronqué dans l'en-tête mobile.
- [x] En vue liste, les ingrédients tiennent sur une ligne tronquée et les tags sont masqués.
- [x] La navigation des sections s'estompe sur ses bords.
- [x] Aucune page publique ne défile horizontalement à 375 px (e2e).
- [x] Ni les couleurs ni les polices ne changent ; le budget du bundle public (140 kB gzip) n'est pas relevé.

## Tests à ajouter ou adapter

- `MenuPublicPage.test.tsx` : grille par défaut à partir de `sm`, liste sur un téléphone, choix mémorisé prioritaire, bascule mémorisée, bascule dans la barre collante, ordre des sections avec le bloc sans section en dernier, sans titre et hors de la navigation.
- `useMenuFilter.test.ts` : ordre des blocs (cartes de cocktails et de bouteilles), bloc sans section seul après une recherche.
- `utils/menuViewMode.test.ts` : largeur, choix mémorisé, valeur invalide, stockage bloqué.
- `PublicCocktailItem.test.tsx` : `sizes` de la grille, photo 4:3, vue liste (ligne d'ingrédients, pas de tags, vignette 88 px).
- `CocktailPublicPage.test.tsx` : `sizes`, deux colonnes et photo collante, page sans photo en une colonne.
- `PublicLayout.test.tsx`, `LanguageSelector.test.tsx`, `SectionNav.test.tsx` : nom sur deux lignes, sélecteur réduit au drapeau, dégradé des bords.
- `e2e/tests/public-layout.spec.ts` : `scrollWidth <= clientWidth` à 375 px sur l'accueil, la carte (liste et grille) et la page cocktail ; vue liste par défaut à 375 px, grille à 1280 px.

## Points d'attention

- La règle « sans section à la fin » s'applique aussi aux cartes de bouteilles à sections : c'est la même fonction (`splitBySection`).
- Un filet (`border-line`) sépare le bloc sans titre de la dernière section, pour qu'il ne se lise pas comme sa suite ; il disparaît quand la recherche ne laisse que ce bloc.
- La clé `public.withoutSection` n'est plus utilisée : supprimée. Nouvelle clé `public.viewMode` (« Affichage »), nom du groupe de la bascule.
- Le choix grille/liste est gardé dans `localStorage` (`menuViewMode`), seulement quand le visiteur clique sur la bascule.
- Le premier chargement de la carte passe de 138.65 à 139.27 kB gzip, sous le budget de 140 kB, qui n'est pas relevé.
- À l'impression, la page est plus étroite que `lg` : la fiche reste en une colonne sans règle `@media print` de plus.
- Le badge de doses de `PublicCocktailItem.tsx` est déplacé avec la mise en page, sans changer sa logique ni ses classes (E-63).

## Journal

- 2026-11-28 : demande de l'humain, à partir de l'audit graphique du 2026-11-28 (`findings.md` D2, I2, I3, I10, M4, M9, et `directions.md`, « Ce que les trois directions partagent ») : corriger la mise en page de la carte publique sans changer ni les couleurs ni les polices, qui viendront dans E-64. Le badge de doses, la variante `onMedia` de `Badge` et l'affichage d'un cocktail indisponible restent à E-63, faite en parallèle.
- 2026-11-28 : décision de l'humain sur I3 : quand la carte a d'autres sections, les cocktails sans section vont à la fin, sans titre, et ne figurent pas dans la navigation des sections ; une carte sans aucune section reste inchangée.
- 2026-11-28 : faite. `pages/public/publicLayout.ts` porte les largeurs et les grilles ; `utils/menuViewMode.ts` choisit la vue (liste sous `sm`, sauf choix mémorisé) ; test e2e `public-layout.spec.ts`. À 375 px, la carte de l'audit passe de 5 675 à 2 290 px de haut.
- Notes de version : changement visible, `breaking: false`, aucune action requise. La carte publique utilise toute la largeur de l'écran (jusqu'à 4 ou 5 colonnes), s'ouvre en liste compacte sur un téléphone, la page cocktail passe en deux colonnes sur grand écran, et les cocktails sans section se placent à la fin de la carte, sans le titre « Sans section ».
