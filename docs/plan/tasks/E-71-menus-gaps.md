---
id: E-71
title: "Cartes : composer en connaissance de cause"
phase: E
lane: frontend
criticite: haute
effort: M
status: done
owner: agent
depends_on: [E-66]
touches: [backend/src/routes/menus.ts, backend/src/routes/public.ts, backend/src/services/menuVisibility.ts, backend/src/validation/menus.ts, backend/src/contracts/frontendTypes.ts, backend/src/mcp/catalog.ts, backend/src/mcp/__snapshots__/tools.json, frontend/src/components/admin/menus/, frontend/src/components/admin/cocktails/CocktailEditor.tsx, frontend/src/pages/admin/MenusPage.tsx, frontend/src/pages/admin/MenuEditPage.tsx, frontend/src/pages/admin/MenuBottleEditPage.tsx, frontend/src/pages/public/MenuPublicPage.tsx, frontend/src/i18n/lazyWithAdminMessages.ts, frontend/src/App.tsx, frontend/vite.config.ts, frontend/src/queries/menus.ts, frontend/src/queries/availability.ts, frontend/src/queries/cocktails.ts, frontend/src/components/admin/cocktails/CocktailForm.tsx, frontend/src/pages/admin/CocktailsPage.tsx, frontend/src/pages/admin/DashboardPage.tsx, frontend/src/services/api.ts, frontend/src/types/, frontend/src/test/, frontend/src/i18n/, frontend/AGENTS.md, e2e/tests/publish-menu.spec.ts, e2e/tests/personal-bottle-menu.spec.ts]
sources: []
branch: fix/E-71-menus-gaps
pr: 334
---

## Contexte

L'audit d'ergonomie fonctionnelle du 2026-12-01 (pile `carta-ux-audit`, 38 constats U1 à U38, regroupés en six tâches T1 à T6) a relevé que l'admin compose ses cartes à l'aveugle. Cette tâche est le groupe **T3**, « Cartes : composer en connaissance de cause » : constats **U24 à U28** de la section D, dont le troisième bloquant (U24). Elle reprend aussi le constat **U36**, avec la décision de l'humain ci-dessous.

Elle suit E-66 (T2, #330), dont elle réutilise la disponibilité des cocktails : `availableToGuests`, `AvailabilityBadge`, `AvailabilityWarnings`. En parallèle tournent E-69 (côté public, unités) et E-70 (stock, tableau de bord) ; T4 (suppressions) viendra ensuite : les confirmations de suppression ne changent pas ici.

## Décision de l'humain (2026-12-01) pour U36

Les recettes (description, étapes, tags) et les noms de section ne sont pas traduits, et ne le seront pas. L'admin le dit par une indication courte dans l'éditeur de cocktail et dans l'éditeur de sections de carte : « Les recettes s'affichent dans la langue où vous les écrivez ». Pas de nouveaux champs de traduction.

## Problème constaté

- **U24 (bloquant)** : l'éditeur de carte montre « Visible » pour Whisky Sour, Mojito et Moscow Mule, que les invités voient « Actuellement indisponible ». La modale d'ajout propose une recette vide sans le signaler, et ne lisait que l'interrupteur du cocktail.
- **U25** : une carte non publiée n'a pas de lien d'aperçu dans son éditeur, et l'aperçu tapé à la main ressemble à une carte publiée.
- **U26** : la liste des cartes compte les cocktails masqués (« 7 cocktails » contre « 6 » sur l'accueil public) ; l'adresse n'est pas un lien ; « Slug URL » et « (par défaut) » sont obscurs.
- **U27** : une section vide disparaît de la carte publique sans que l'éditeur le dise.
- **U28** : une carte de bouteilles est une impasse (« Cochez d'autres bouteilles… » sans lien), ne montre pas le reste des bouteilles (Chartreuse 8 %), et la carte système dit à la fois « automatiquement » et « utilisez Synchroniser ».
- **U36** : en anglais, la page d'un cocktail mélange ingrédients traduits et recette en français, sans que l'admin le sache.

## Ce qu'il faut faire

1. Éditeur de carte : badge et raison de chaque cocktail (ceux de la liste des cocktails), nom en lien vers la recette, résumé en tête, badge dans la modale d'ajout.
2. Aperçu : lien toujours présent, bandeau sur la page publique pour l'admin, chargé à la demande.
3. Liste des cartes : compteurs des éléments vus par les invités, adresse en lien, libellés clairs.
4. Sections : « Vide » ou « Rien de visible » sous le nom d'une section que les invités ne voient pas.
5. Cartes de bouteilles : lien vers les bouteilles, niveau de chaque bouteille, aide qui dit quand synchroniser.
6. U36 : indication dans l'éditeur de cocktail et l'éditeur de sections.

## Critères d'acceptation

- [x] U24 : chaque cocktail de l'éditeur de carte montre `AvailabilityBadge` (« Indisponible », « Retiré par vous », « Recette vide », doses) et `AvailabilityWarnings` (ce qui manque, pourquoi, lien), son nom mène à sa recette.
- [x] U24 : un résumé en tête de l'éditeur dit « 3 cocktails de cette carte sont indisponibles pour les invités : la carte les affiche « Actuellement indisponible ». » (pluriel), seulement s'il y en a ; un cocktail masqué n'y compte pas.
- [x] U24 : la modale « Ajouter un cocktail » montre le même badge pour chaque cocktail proposé.
- [x] U25 : l'éditeur d'une carte non publiée offre un lien « Aperçu » vers `/menu/<adresse>` ; la page publique d'une carte non publiée montre à l'admin connecté « Aperçu : cette carte n'est pas publiée, les invités ne la voient pas. ».
- [x] U25 : le bandeau est un chunk chargé à la demande, avec les messages de l'admin ; le premier chargement public reste sous 140 kB gzip (`bundle-budget.mjs`, 137,74 kB).
- [x] U26 : `GET /api/menus` répond `MenuOverview` (`_count` et `visibleCount`, compté comme la liste publique) ; la liste affiche « 6 cocktails · 1 masqué », « 1 bouteille · 2 masquées ou vides ».
- [x] U26 : l'adresse est un lien (titre « Aperçu… » pour une carte non publiée), le nom mène à l'éditeur ; « Adresse de la carte » remplace « Slug URL », « (carte système, remplie par les bouteilles cochées) » remplace « (par défaut) ».
- [x] U27 : une section sans élément dit « Vide : n'apparaît pas sur la carte », une section dont tout est masqué (ou vide, pour les bouteilles) « Rien de visible : n'apparaît pas sur la carte ».
- [x] U28 : un lien « Ouvrir les bouteilles » dans l'aide des cartes de bouteilles et quand plus aucune bouteille n'est à ajouter ; « Niveau : 100 % · 8 % » sous chaque bouteille, un niveau sous 25 % en couleur d'alerte ; l'aide de la carte système dit que « Synchroniser » ne sert que si la liste ne correspond plus aux bouteilles cochées.
- [x] U36 : « Les recettes s'affichent dans la langue où vous les écrivez. » sous le titre de l'éditeur de cocktail, « Les noms de section s'affichent dans la langue où vous les écrivez. » dans l'éditeur de sections ; aucun champ de traduction ajouté.
- [x] Contrats zod, types générés, description MCP et instantané à jour ; textes en en et fr, avec les pluriels.

## Tests à ajouter ou adapter

- Backend : `menus.test.ts` (compteurs totaux et visibles : cocktail masqué, bouteille vide, bouteille masquée), `responseContracts.test.ts` (`MenuOverview`), instantané MCP.
- Frontend : `MenuEditPage.test.tsx` (badges, raison, lien, résumé, cocktails masqués hors du compte, modale, lien d'aperçu), `MenuPublicPage.test.tsx` (bandeau d'aperçu, absent sur une carte publiée), `MenusPage.test.tsx` (compteurs, adresse en lien, libellés), `MenuSectionsManager.test.tsx` (sections invisibles, indication de langue), `sectionContents.test.ts`, `guestAvailability.test.ts`, `MenuBottleEditPage.test.tsx` (lien, niveaux, aide), `CocktailFormPage.test.tsx` (indication de langue), `App.test.tsx` (`lazyWithAdminMessages` déplacé), `bundles.test.ts` (clé `menus.notShown.${kind}`).
- E2E : « URL Slug » devient « Menu address » dans `publish-menu.spec.ts` et `personal-bottle-menu.spec.ts`.

## Points d'attention

- **Budget du premier chargement.** Le bandeau d'aperçu est un chunk à part (`components/admin/menus/MenuPreviewBanner.tsx`), chargé par `lazyWithAdminMessages`, sorti d'`App.tsx` vers `i18n/lazyWithAdminMessages.ts` pour servir aussi à `MenuPublicPage` ; il n'importe rien d'autre, pour ne pas ajouter de chunk à précharger. Deux économies le font tenir dans le budget, d'autant qu'E-70 (#332), fusionnée pendant la tâche, portait la combinaison à 140,28 kB : (1) `useCocktailsAvailability` quitte `queries/cocktails.ts` pour `queries/availability.ts` : la page publique n'importait que cette lecture, mais tirait avec elle les mutations des cocktails, `crud.ts`, `deletionImpact.ts` et leurs messages (`cocktails.created`, `updated`, `deleted`, `deletion.*`, passés dans le paquet admin) ; (2) `build.modulePreload.resolveDependencies` (`vite.config.ts`) retire des listes de préchargement des chunks à la demande, écrites dans le chunk d'entrée, les chunks du socle public (`shell.files`), déjà chargés ; index.html garde tous ses liens. Résultat : 137,74 kB (139,87 kB avant E-70 et cette tâche).
- **Résumé U24** : il compte les cocktails affichés (non masqués) que les invités ne peuvent pas commander (`availableToGuests` faux : coupé, recette vide ou stock manquant). Un cocktail masqué n'apparaît pas sur la carte publique, il n'y compte donc pas ; sa ligne garde son badge.
- **Compteurs U26** : `visibleCount` suit la règle publique (`VISIBLE_MENU_COCKTAIL_WHERE`, `VISIBLE_MENU_BOTTLE_WHERE`, déplacées dans `services/menuVisibility.ts` avec `VISIBLE_ITEMS_COUNT`, que `GET /api/public/menus` utilise aussi). Pour une carte de bouteilles, « masquées ou vides » regroupe les deux causes. La réponse publique `MenuSummary` ne change pas.
- **Lien du nom (U26)** : le nom d'une carte mène maintenant à son éditeur, l'adresse à la page publique (ou à l'aperçu) ; avant, le nom ouvrait la page publique.
- **Lien des bouteilles (U28)** : l'audit proposait `/admin/bottles` filtré sur l'usage (U8). La page des bouteilles n'a pas de filtre d'usage, et `useBottleFilters.ts` est dans la zone de T1 (E-70) : le lien ouvre la page sans filtre.
- **Synchroniser (U28)** : une bouteille rejoint la carte système dès qu'elle est cochée (`syncBottle` à la création et à la modification) ; le bouton ne sert qu'à réparer une liste qui ne correspond plus aux cases. L'état vide de la carte système ne dit plus « puis synchronisez ».
- **U36** : la page publique d'un cocktail (zone d'E-69) ne change pas ; seule l'admin le dit.
- Conflits attendus avec E-69 et E-70 dans les fichiers i18n de l'admin (sections différentes) et, pour E-69, sur le budget du premier chargement.

## Journal

- 2026-12-01 : tâche créée à partir de l'audit d'ergonomie du jour (groupe T3, constats U24 à U28, et U36 avec la décision de l'humain).
- 2026-12-01 : faite. Backend : `MenuOverview` (`visibleCount`) pour `GET /api/menus`, règles de visibilité partagées (`services/menuVisibility.ts`). Frontend : badge, raison, lien et résumé dans l'éditeur de carte et sa modale (`MenuCocktailLabel`, `countUnavailableToGuests`), lien d'aperçu et bandeau chargé à la demande (`MenuPreviewBanner`, `lazyWithAdminMessages`), compteurs, adresse et libellés de la liste des cartes, sections invisibles (`sectionContents`), lien et niveaux des cartes de bouteilles (`OpenBottlesLink`, `BottleGroupLabel`), indications de langue (U36), préchargement filtré (`vite.config.ts`). Vérifié par les tests, lint, `tsc`, format et `bundle-budget.mjs` (139,90 kB) ; pas de vérification dans un navigateur.
- 2026-12-01 : `origin/develop` mergée (E-70 #332) : le premier chargement passait à 140,28 kB. `useCocktailsAvailability` déplacé dans `queries/availability.ts`, qui sort du premier chargement les mutations des cocktails, `crud.ts`, `deletionImpact.ts` et six messages publics devenus admin : 137,74 kB.
- Notes de version : correction visible, `breaking: false`, aucune action requise. L'éditeur de carte montre la disponibilité de chaque cocktail pour les invités et compte ceux qui sont indisponibles ; une carte non publiée a un aperçu, signalé par un bandeau ; la liste des cartes compte ce que voient les invités ; une section invisible pour les invités le dit ; les cartes de bouteilles montrent le niveau de chaque bouteille et mènent à la page des bouteilles ; l'admin dit que les recettes et les noms de section s'affichent dans la langue où ils sont écrits. API : `GET /api/menus` répond `MenuOverview`, qui ajoute `visibleCount` à `_count`.
