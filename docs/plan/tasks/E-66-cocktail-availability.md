---
id: E-66
title: "Disponibilité des cocktails juste et explicable dans l'admin"
phase: E
lane: frontend
criticite: haute
effort: M
status: done
owner: agent
depends_on: []
touches: [backend/src/services/availabilityService.ts, backend/src/validation/availability.ts, backend/src/validation/cocktails.ts, backend/src/routes/cocktails.ts, backend/src/routes/public.ts, backend/src/services/cocktail/includes.ts, backend/src/contracts/frontendTypes.ts, backend/src/mcp/catalog.ts, backend/src/mcp/__snapshots__/tools.json, backend/AGENTS.md, frontend/src/components/admin/cocktails/, frontend/src/components/ui/ServingsBadge.tsx, frontend/src/components/ui/FilterChips.tsx, frontend/src/utils/servings.ts, frontend/src/pages/admin/CocktailsPage.tsx, frontend/src/queries/cocktails.ts, frontend/src/services/api.ts, frontend/src/types/, frontend/src/test/, frontend/src/i18n/, frontend/AGENTS.md, e2e/support/api.ts, frontend/src/components/admin/menus/useMenuMutation.ts, frontend/src/pages/admin/MenusPage.tsx, frontend/src/pages/public/PublicCocktailItem.tsx]
sources: []
branch: fix/E-66-cocktail-availability
pr: 330
---

## Contexte

Un ami, nouvel utilisateur, a trouvé un oubli sur la page Pénuries. L'humain a alors demandé un audit d'ergonomie fonctionnelle (2026-12-01, pile `carta-ux-audit`, 38 constats U1 à U38, regroupés en six tâches T1 à T6). Cette tâche est le groupe **T2**, « Disponibilité des cocktails juste et explicable » : constats **U17 à U23** de la section C, dont deux des trois bloquants. Elle passe en premier, car T3 (cartes) réutilisera `AvailabilityBadge` corrigé.

D'autres tâches tournent en parallèle sur d'autres zones : E-65 puis T1 (stock et pénuries), T5 (inventaire), T6 (imports et public). La confirmation de suppression de `CocktailsPage.tsx` reste à T4.

## Problème constaté

- **U17 (bloquant)** : un cocktail dont l'interrupteur « Disponible » est coupé reste « 14 doses » en vert dans l'admin, alors que les invités le voient « Actuellement indisponible ». L'interrupteur ne dit pas qu'il cache le cocktail aux invités.
- **U18** : une recette vide s'affiche « ∞ doses » en vert, et serait présentée comme disponible aux invités (`every` sur une liste vide vaut `true`).
- **U19 (bloquant)** : « + Ajouter une ligne » pré-remplit le premier ingrédient et la première unité (« Blanc d'œuf, 1 branche ») ; une ligne oubliée est enregistrée telle quelle et rend le cocktail indisponible.
- **U20** : « Manquant : Eau gazeuse » ne dit pas pourquoi (bouteille vide, catégorie sans bouteille, ingrédient indisponible), ni où agir ; « Stock faible » est tronqué sur les cartes.
- **U21** : la liste des cocktails n'a ni filtre ni tri par disponibilité.
- **U22** : l'éditeur ne dit pas sur quelles cartes figure le cocktail.
- **U23** : « Catégorie (n'importe… » tronqué, « Bouteilles favorites » sans explication, et seul quand la catégorie n'a aucune bouteille.

## Ce qu'il faut faire

1. Backend : une seule règle pour les invités et l'admin (`offered`, `availableToGuests`), une recette vide indisponible, la cause et la source de chaque ligne manquante, la source des ressources en stock faible, les cartes du cocktail dans `GET /api/cocktails/:id`.
2. Badge : « Retiré par vous » et « Recette vide » (neutres), « Sans limite de stock » au lieu de « ∞ ».
3. Nouvelle ligne de recette vide, en `cl` ; une ligne incomplète refusée avec un message clair.
4. Alertes : cause, action et lien vers la bouteille, la catégorie ou l'ingrédient ; passage à la ligne.
5. Liste : puces de disponibilité avec compteurs et tri par doses.
6. Éditeur : interrupteur « Proposé aux invités » avec son aide, cartes du cocktail, libellés courts et aides.

## Critères d'acceptation

- [x] U17 : un cocktail coupé affiche « Retiré par vous » (neutre) dans la liste, quel que soit son stock ; l'interrupteur s'appelle « Proposé aux invités » et son aide dit qu'il le rend indisponible sur les cartes.
- [x] U17 : l'admin et les routes publiques lisent la même règle (`availableToGuests`, `withManualSwitch()`).
- [x] U18 : une recette vide est indisponible (0 dose), pour les invités aussi, et s'affiche « Recette vide » (neutre) ; « ∞ doses » devient « Sans limite de stock ».
- [x] U19 : une nouvelle ligne part sans ingrédient ni quantité (« — Choisir — »), unité `cl` si elle existe ; une ligne incomplète bloque l'enregistrement avec « Ligne incomplète, complétez-la ou supprimez-la : … ».
- [x] U20 : chaque alerte nomme la ressource, sa cause et l'action (« bouteille vide (Perrier) : remplacez-la », « aucune bouteille dans cette catégorie : ajoutez-en une », « marqué indisponible : réactivez-le ») ; le nom est un lien ; le texte passe à la ligne.
- [x] U21 : puces « Tous / Réalisables / Stock faible / Impossibles / Retirés » avec leurs compteurs, et un tri « Plus de doses d'abord ».
- [x] U22 : l'éditeur liste les cartes du cocktail, chacune en lien vers son éditeur, avec « masqué » ou « non publiée ».
- [x] U23 : libellé court « Catégorie », aide sous chaque ligne, aide des bouteilles favorites, « Aucune bouteille dans cette catégorie pour l'instant. » quand la liste est vide.
- [x] Contrats zod, types générés, description MCP et snapshot à jour ; textes en en et fr.

## Tests à ajouter ou adapter

- Backend : `availabilityService.test.ts` (recette vide, cause de chaque ligne manquante, `withManualSwitch`, interrupteur lu en base, `sourceType` et `sourceId` du stock faible), `availability.test.ts` (recette vide, cocktail coupé, causes), `public.test.ts` (recette vide indisponible pour les invités), `cocktails.test.ts` et `responseContracts.test.ts` (`menus` de `CocktailDetail`), snapshot MCP.
- Frontend : `servings.test.ts`, `availabilityStatus.test.ts`, `AvailabilityBadge.test.tsx` (retiré, recette vide), `AvailabilityWarnings.test.tsx` (causes, liens, passage à la ligne, limite), `FilterChips.test.tsx`, `cocktailFormSchema.test.ts` (ligne vide refusée), `CocktailFormPage.test.tsx` (ligne vide, message, interrupteur, cartes, aides), `CocktailsPage.test.tsx` (retiré, recette vide, filtres, tri), `PublicCocktailItem.test.tsx` et `bundles.test.ts` (« Sans limite de stock »).

## Points d'attention

- **Liens des alertes** : ils reprennent les helpers d'E-65 (`components/admin/bottles/bottleLinks.ts`). Une bouteille ouvre son formulaire (`bottleEditPath`), pour mettre à jour son niveau ou la remplacer ; une catégorie ouvre le formulaire d'une nouvelle bouteille dans cette catégorie (`newBottlePath`), qu'elle n'ait aucune bouteille, que des vides, trop peu ou plus de favorite ; un ingrédient mène à `/admin/ingredients`, sans mise en avant de l'élément (page de la zone de T5).
- **Cache du cocktail** : les mutations d'une carte (`useMenuMutation`) et sa suppression invalident `qk.cocktails`, pour que « Sur les cartes » ne reste pas périmé.
- **Carte publique vue par l'admin** : un cocktail coupé n'affiche plus ses doses à côté de « Actuellement indisponible » (`PublicCocktailItem.tsx`, une ligne : E-69 travaille aussi ce fichier).
- **Aide des bouteilles favorites** : l'audit proposait « Utilisées en premier pour calculer les doses ». C'est inexact : depuis la décision du 2026-10-08, les doses comptent toutes les bouteilles de la catégorie, et une favorite ne fait qu'avertir quand aucune ne reste. L'aide dit cela.
- **Ordre des états** : une recette vide l'emporte sur l'interrupteur (« Recette vide » dit quoi faire), l'interrupteur sur le stock. Une recette dont toutes les lignes sont orphelines ou non mesurées garde 999 doses (décision du 2026-10-11) et s'affiche « Sans limite de stock ».
- **Filtres** : une recette vide compte parmi les « Impossibles » ; « Réalisables » et « Stock faible » sont disjoints (plus de 3 doses, de 1 à 3).
- **`FilterChips`** (`components/ui/`) reprend les puces de `IngredientsPage` ; cette page, dans la zone de T5, peut l'adopter.
- **`GET /api/cocktails/:id`** répond `CocktailDetail` (`Cocktail` et `menus`) ; la création, la mise à jour et la liste répondent toujours `Cocktail`. Un cocktail créé est mis en cache avec `menus: []`.
- **E2E** : une recette vide n'est plus disponible, et un cocktail indisponible ne s'ouvre pas sur la carte publique. `AdminApi.createCocktail()` (`e2e/support/api.ts`) donne donc à chaque cocktail une ligne d'ingrédient libre en stock, sans quoi le parcours de mise en page, qui ouvre le cocktail, échouerait.
- Premier chargement public : 139,87 kB gzip après le merge de `develop` (budget 140 kB, il reste 130 octets), une clé publique de plus (`public.unlimitedServings`).

## Journal

- 2026-12-01 : tâche créée à partir de l'audit d'ergonomie du jour (groupe T2, constats U17 à U23).
- 2026-12-01 : faite. Backend : `offered`, `availableToGuests` et `withManualSwitch()`, recette vide indisponible, `sourceId`, `missingReason` et `emptyBottleNames` des lignes, source du stock faible, `CocktailDetail` avec ses cartes. Frontend : `availabilityStatus.ts`, badge « Retiré par vous » et « Recette vide », « Sans limite de stock », ligne de recette vide en `cl` et message de ligne incomplète, alertes avec cause, action et lien, `FilterChips` et tri par doses, `CocktailMenus` dans l'éditeur, libellés et aides de l'éditeur. Vérifié par les tests (backend 2233, frontend 1829), lint, `tsc`, budget et format ; pas de vérification dans un navigateur.
- 2026-12-01 : relecture. `origin/develop` mergée (E-65 #327, E-68 #329). Les liens des alertes ouvrent le formulaire de la bouteille ou d'une nouvelle bouteille de la catégorie (`bottleLinks.ts` d'E-65) au lieu d'un `?categoryId=` que rien ne lisait ; les mutations et la suppression d'une carte invalident le cache des cocktails ; un cocktail coupé n'affiche plus de doses sur la carte publique vue par l'admin ; une catégorie dont toutes les bouteilles sont vides dit « Toutes les bouteilles sont vides. ». Second merge de `develop` (E-67 #331) : `ingredientAvailabilityService.ts` lit les lignes de `CocktailRecipe`. Budget : 139,87 kB.
- Notes de version : correction visible, `breaking: false`, aucune action requise. L'admin montre la disponibilité que voient les invités : un cocktail coupé est « Retiré par vous », une recette vide est indisponible (pour les invités aussi) ; les alertes disent quoi manque, pourquoi et où agir ; la liste des cocktails se filtre et se trie par disponibilité ; une nouvelle ligne de recette n'est plus pré-remplie ; l'éditeur montre les cartes du cocktail. API : `CocktailAvailability` gagne `offered`, `availableToGuests` et la cause des lignes manquantes, `GET /api/cocktails/:id` gagne `menus`.
