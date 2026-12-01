---
id: E-67
title: "Inventaire : bouteilles, ingrédients et unités qui disent ce qu'ils font"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: []
touches: [frontend/src/pages/admin/BottlesPage.tsx, frontend/src/pages/admin/IngredientsPage.tsx, frontend/src/pages/admin/UnitsPage.tsx, frontend/src/components/admin/bottles/, frontend/src/components/admin/ingredients/, frontend/src/components/admin/units/, frontend/src/utils/formatPrice.ts, frontend/src/services/api.ts, frontend/src/queries/ingredients.ts, frontend/src/queries/units.ts, frontend/src/types/, frontend/src/test/factories.ts, frontend/src/test/msw/handlers.ts, frontend/src/i18n/locales/admin/, backend/src/routes/ingredients.ts, backend/src/routes/units.ts, backend/src/services/ingredientAvailabilityService.ts, backend/src/services/recipeUsageService.ts, backend/src/validation/common.ts, backend/src/validation/ingredients.ts, backend/src/validation/units.ts, backend/src/contracts/frontendTypes.ts, backend/src/mcp/catalog.ts, backend/src/mcp/__snapshots__/tools.json, backend/src/routes/responseContracts.test.ts]
sources: []
branch: fix/E-67-inventory-gaps
pr: null
---

## Contexte

L'audit d'ergonomie fonctionnelle du 2026-12-01 (pile `carta-ux-audit`, `origin/develop` ad5ad28) a relevé 38 constats, regroupés en six tâches. Celle-ci reprend le groupe T5 « Inventaire : bouteilles, ingrédients, unités » : les constats **U8, U9, U10, U14, U15 et U16**. Elle tourne en parallèle de E-66 (disponibilité des cocktails), E-68 et E-69 (imports, connexion, côté public) ; T1 (stock), T3 (cartes) et T4 (suppressions) suivront.

Zone de code : `BottlesPage`, `IngredientsPage`, `UnitsPage`, `components/admin/bottles/*` sauf `useBottleFilters.ts` (zone de T1), `be/routes/units.ts` et `be/routes/ingredients.ts`. Les confirmations de suppression génériques restent à T4.

## Décision de l'humain (2026-12-01) pour U15

Le bouton « Tous indisponibles » des ingrédients :

- demande une **confirmation qui compte** : « Rendre 4 ingrédients indisponibles ? 6 cocktails deviendront indisponibles », avec des chiffres réels ;
- un **toast « Annuler »** rétablit **exactement l'état d'avant**, ingrédient par ingrédient.

Même logique pour « Tous disponibles ».

## Problème constaté

- **U8** : la liste des bouteilles ne montre ni la localisation (on peut pourtant filtrer dessus) ni l'usage apéritif ou digestif ; la date d'ouverture n'est jamais affichée, seulement un badge « Ouverte ».
- **U9** : « Utilisable comme apéritif » ne dit pas son effet (carte Apéritifs, cartes d'apéritifs personnelles) ; « Prix d'achat » n'a pas d'unité.
- **U10** : un prix de 0 € (une bouteille offerte, que le backend accepte exprès) s'affiche « - », dans la liste comme dans l'historique.
- **U14** : la suppression d'une unité utilisée échoue sur un toast qui cite cinq cocktails et « 3 autres », sans lien, puis disparaît ; la liste ne dit jamais quelles unités servent.
- **U15** : « Tous indisponibles » rend tout indisponible d'un clic, sans confirmation ; « Tous disponibles » ne rétablit pas l'état d'avant (les ingrédients indisponibles exprès redeviennent disponibles).
- **U16** : les cartes d'ingrédients ne disent pas dans combien de cocktails ils servent, ni ce que fait leur interrupteur.

## Ce qu'il faut faire

1. Backend :
   - `GET /api/ingredients` et `GET /api/units` : chaque élément liste les cocktails dont la recette l'utilise (`cocktails: [{ id, name }]`, triés par nom), par `services/recipeUsageService.ts` ;
   - `GET /api/ingredients/availability-impact?available=…&ids=…` : aperçu sans écriture des ingrédients qui changeraient et des cocktails proposés (interrupteur allumé) dont la disponibilité basculerait, calculé avec `computeAvailability` sur un stock modifié (`services/ingredientAvailabilityService.ts`) ;
   - `POST /api/ingredients/bulk-availability` : `ids` facultatif limite le changement ; la réponse rend les `ids` changés (seulement ceux qui n'étaient pas déjà dans l'état demandé), ceux qu'une annulation remet ;
   - contrats zod, types générés, OpenAPI et instantané MCP à jour.
2. Bouteilles (U8, U9, U10) :
   - colonne « Localisation », triable ; l'usage (« Apéritif · Digestif ») sous le nom ; une ligne de lot montre ses localisations et les usages communs à toutes ses bouteilles ;
   - « Ouverte le 01/06/2024 » dans le badge ;
   - une aide sous chaque case d'usage, lue avec elle ; « Prix d'achat (€) » ;
   - `formatOptionalPrice` : 0 € s'affiche, seul un prix absent donne « - ».
3. Ingrédients (U15, U16) :
   - « Dans 5 cocktails » sur chaque carte, et une phrase sous le titre qui explique l'interrupteur ;
   - après une bascule, un toast dit l'effet : « Citron vert indisponible : 3 cocktails deviennent indisponibles. » ;
   - « Tous disponibles » et « Tous indisponibles » : aperçu, confirmation qui compte les ingrédients et les cocktails (nommés), puis toast « Annuler » qui remet seulement les ingrédients changés.
4. Unités (U14) : colonne « Recettes » (« 8 recettes », bouton) ; un dialogue liste les recettes, chacune un lien vers son éditeur ; la corbeille d'une unité utilisée ouvre ce dialogue (« Impossible de supprimer Centilitre ») au lieu d'une requête vouée à l'échec.

## Critères d'acceptation

- [x] La liste des bouteilles montre la localisation et l'usage apéritif ou digestif de chaque bouteille et de chaque lot (U8).
- [x] Le badge d'une bouteille ouverte porte sa date d'ouverture (U8).
- [x] Les cases « Utilisable comme apéritif » et « digestif » expliquent leur effet, et le prix dit son unité (U9).
- [x] Un prix de 0 € s'affiche « 0,00 € », dans la liste et dans l'historique (U10).
- [x] La liste des unités dit combien de recettes utilisent chacune ; la suppression d'une unité utilisée liste toutes ses recettes avec un lien vers chacune (U14).
- [x] « Tous indisponibles » et « Tous disponibles » demandent une confirmation avec le nombre réel d'ingrédients et de cocktails touchés ; rien ne change sur « Annuler » (U15).
- [x] Le toast « Annuler » rétablit exactement l'état d'avant : seuls les ingrédients changés sont remis (U15).
- [x] Chaque ingrédient dit dans combien de cocktails il sert, et une bascule dit combien de cocktails elle rend (in)disponibles (U16).
- [x] Contrats zod, `generated.ts`, OpenAPI et instantané MCP à jour ; textes en en et fr.

## Tests à ajouter ou adapter

- `routes/ingredients.test.ts` : cocktails de chaque ingrédient (une fois chacun, triés), aperçu (tous, `ids`, retour à disponible, cocktail à interrupteur éteint exclu, 400), `bulk-availability` qui rend les `ids` changés et dont l'annulation laisse l'ingrédient déjà indisponible.
- `routes/units.test.ts` : recettes de chaque unité.
- `responseContracts.test.ts` : `IngredientListItem`, `UnitListItem`, `IngredientAvailabilityImpact`.
- `mcp/__snapshots__/tools.json` régénéré.
- `IngredientsPage.test.tsx` : usage sur les cartes, aide, confirmation qui compte (dans les deux sens), annulation, rien à faire, erreur d'aperçu, toast d'effet d'une bascule.
- `UnitsPage.test.tsx` : colonne « Recettes », dialogue avec liens, corbeille d'une unité utilisée sans requête, axe.
- `BottlesPage.test.tsx`, `BottleFormModal.test.tsx`, `formatPrice.test.ts` : localisation, usage, lot, date d'ouverture, prix à 0 (liste et historique), aides en français, « Prix d'achat (€) ».
- `api.test.ts` : URL de l'aperçu.

## Points d'attention

- **Filtre « Usage » (U8)** : l'audit propose aussi un filtre apéritif / digestif sur la liste des bouteilles. Il passe par `useBottleFilters.ts`, zone de T1 : non fait ici, à reprendre avec T1.
- Les colonnes « Ouverte le » et « Prix d'achat » restent masquées sous 96rem (`tableClasses.ts`, partagé) ; la localisation, elle, est toujours visible.
- U14 : l'audit proposait aussi de désactiver la corbeille d'une unité utilisée, comme pour les types de catégorie. Un bouton désactivé ne peut pas lister les recettes : la corbeille ouvre plutôt le dialogue des recettes. Si la liste est périmée (recette ajoutée ailleurs), le 409 du backend et son toast restent le filet.
- L'aperçu compte les cocktails dont l'interrupteur « Disponible » est allumé : un cocktail éteint est déjà caché aux invités. Il s'appuie sur `computeAvailability` sans modifier `availabilityService.ts` (zone de E-66).
- L'annulation envoie les `ids` rendus par l'action : un ingrédient basculé à la main entre-temps est remis lui aussi s'il en fait partie.
- `GET /api/ingredients` et `GET /api/units` portent désormais `cocktails` : les outils MCP `list_ingredients` et `list_units` aussi.

## Journal

- 2026-12-01 : tâche créée à partir de l'audit d'ergonomie (groupe T5), avec la décision de l'humain sur U15.
- 2026-12-01 : faite. Backend : usage des unités et des ingrédients dans leurs listes, aperçu `availability-impact`, `bulk-availability` limité par `ids` et qui rend les `ids` changés. Frontend : localisation, usage et date d'ouverture des bouteilles, aides des cases d'usage, prix à 0, usage et effet des ingrédients, confirmation qui compte et annulation exacte des actions de masse, recettes des unités avec liens.
- Notes de version : correction visible, `breaking: false`, aucune action requise. L'inventaire dit ce qu'il fait : la liste des bouteilles montre la localisation, l'usage et la date d'ouverture, et un prix de 0 € ; les ingrédients disent dans combien de cocktails ils servent et ce que change leur interrupteur ; « Tous disponibles » et « Tous indisponibles » demandent confirmation et s'annulent ; une unité utilisée liste ses recettes. API : `GET /api/ingredients` et `GET /api/units` ajoutent `cocktails` ; nouvelle route `GET /api/ingredients/availability-impact` ; `POST /api/ingredients/bulk-availability` accepte `ids` et rend les `ids` changés.
