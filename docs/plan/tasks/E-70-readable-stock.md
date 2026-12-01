---
id: E-70
title: "Un stock lisible : pénuries, catégories et tableau de bord"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: done
owner: mixed
depends_on: [E-65]
touches: [backend/src/routes/shortages.ts, backend/src/routes/shortages.test.ts, backend/src/routes/categories.ts, backend/src/routes/categories.test.ts, backend/src/validation/bottles.ts, backend/src/validation/categories.ts, backend/src/contracts/frontendTypes.ts, backend/src/routes/responseContracts.test.ts, backend/src/mcp/catalog.ts, backend/src/mcp/__snapshots__/tools.json, frontend/src/types/, frontend/src/components/admin/shortages/, frontend/src/components/admin/bottles/bottleLinks.ts, frontend/src/components/admin/bottles/useBottleFilters.ts, frontend/src/components/admin/bottles/EmptyBottleCount.tsx, frontend/src/components/admin/categories/CategoryFormModal.tsx, frontend/src/components/import/ImportEntityRow.tsx, frontend/src/components/import/ImportEntityRow.test.tsx, frontend/src/pages/admin/ShortagesPage.test.tsx, frontend/src/pages/admin/CategoriesPage.tsx, frontend/src/pages/admin/CategoriesPage.test.tsx, frontend/src/pages/admin/DashboardPage.tsx, frontend/src/pages/admin/DashboardPage.test.tsx, frontend/src/pages/admin/BottlesPage.tsx, frontend/src/pages/admin/BottlesPage.test.tsx, frontend/src/queries/cocktails.ts, frontend/src/components/admin/cocktails/availabilityStatus.ts, frontend/src/components/admin/cocktails/useCocktailFilters.ts, frontend/src/pages/admin/CocktailsPage.test.tsx, frontend/src/test/factories.ts, frontend/src/i18n/locales/admin/]
sources: []
branch: fix/E-70-readable-stock
pr: 332
---

## Contexte

L'audit d'ergonomie du 2026-12-01 (section A, constats U1 à U7, regroupés dans sa tâche T1) a parcouru le stock comme un utilisateur qui découvre l'app : la page Pénuries, la liste et le formulaire des catégories, le tableau de bord. E-65 (#327), fusionnée avant, a déjà refait les cartes de la page Pénuries : bouteilles de chaque catégorie, phrase de résumé, phrase de seuil, lien « Ajouter une bouteille ». Cette tâche part de ce travail et règle ce qui reste.

## Décisions validées

- **U7, tableau de bord** (décision de l'humain, 2026-12-01) :
  - ajouter les tuiles « Cocktails réalisables x/y » et « Cartes publiées x/y » ;
  - compter seulement les bouteilles non vides, avec « (n vides) » en second ;
  - chaque tuile mène à sa liste, filtrée si c'est possible.

## Problème constaté

Ce qu'E-65 laissait de chaque constat :

- **U1, des pourcentages qui sont des bouteilles.** Les chiffres de la carte restaient en pourcentages (« Stock restant 115 % » pour 1,15 bouteille), la phrase de seuil aussi (« sous 130 % »). Trois libellés de seuil se ressemblaient : « Stock nécessaire », « Seuil d'alerte » sur la carte, « Seuil d'alerte (%) » dans le formulaire. Le « Manque » chiffré (« -15 % ») doublait la phrase de résumé avec une autre valeur (0,15 contre 0,2 arrondi).
- **U2, une impasse.** E-65 a ajouté « Ajouter une bouteille » ; aucun lien ne menait aux bouteilles de la catégorie, et la page Bouteilles gardait son filtre de catégorie en état local : elle ne savait pas s'ouvrir filtrée.
- **U3, les cocktails touchés.** Rien ne disait quels cocktails la pénurie arrête, donc si elle est urgente.
- **U4, le formulaire de catégorie.** « Stock souhaité » sans explication ni sens de 0 ; sous le curseur, l'aide répétait le libellé (« Seuil d'alerte »).
- **U5, deux libellés.** L'assistant d'import de cocktail disait « Stock désiré (nb de bouteilles scellées) », alors que le calcul additionne les niveaux de toutes les bouteilles, scellées ou non, et que la page Catégories dit « Stock souhaité ».
- **U6, la liste des catégories.** « Bouteilles : 1 » pour une catégorie dont la seule bouteille est vide ; aucune marque de pénurie ; le nom ne menait nulle part.
- **U7, le tableau de bord.** « 13 Bouteilles » comptait les vides ; rien sur les cocktails réalisables ni sur les cartes publiées.

## Ce qu'il faut faire

1. **U1** : sur la carte de pénurie, le stock restant et le stock nécessaire en bouteilles (« 1,15 bouteille », « 2,3 bouteilles ») ; la phrase de seuil en bouteilles (« Alerte quand le stock passe sous 1,3 bouteille : 1 bouteille pleine et une dernière à 30 % ») ; un seul nom pour le seuil, « Seuil de la dernière bouteille », sur la carte, dans la liste, dans le formulaire et dans les messages de validation ; la ligne « Manque » retirée, la phrase de résumé le dit déjà.
2. **U2** : un lien « Voir les bouteilles de cette catégorie » vers `/admin/bottles?categoryId=<id>` ; `useBottleFilters` lit et écrit ce paramètre.
3. **U3** : `GET /api/shortages` renvoie pour chaque pénurie les cocktails qui ont une ligne `CATEGORY` de la catégorie ou une ligne `BOTTLE` d'une de ses bouteilles, avec leur disponibilité, les indisponibles en premier ; la carte les liste, chacun en lien vers son cocktail, avec « Indisponible ».
4. **U4** : des aides de champ (stock souhaité et sens de 0, seuil) et la phrase de seuil calculée avec les valeurs du formulaire.
5. **U5** : l'assistant d'import reprend `categories.desiredStock` et son aide ; la clé `cocktails.importWizard.desiredStock` disparaît.
6. **U6** : `GET /api/categories` renvoie `usableBottleCount` ; la liste affiche les bouteilles non vides et « (n vides) », un badge « Pénurie » vers la page Pénuries, et le nom en lien vers les bouteilles filtrées.
7. **U7** : les tuiles du tableau de bord, selon la décision.

## Critères d'acceptation

- [x] U1 : stock restant, stock nécessaire et phrase de seuil en bouteilles, avec les bons pluriels en et fr ; « Seuil de la dernière bouteille » partout ; plus de « Manque » en pourcentage.
- [x] U2 : lien vers les bouteilles de la catégorie ; `/admin/bottles?categoryId=` filtre la page, le choix d'une catégorie écrit le paramètre, l'effacer le retire, un id inconnu ne filtre rien.
- [x] U3 : `cocktails` dans `GET /api/shortages` (schéma strict `ShortageCocktail`, OpenAPI, `generated.ts`, snapshot MCP) ; la carte les nomme, en lien, avec « Indisponible ».
- [x] U4 : aides de champ et phrase calculée dans le formulaire de catégorie, reliées aux champs (`aria-describedby`).
- [x] U5 : « Stock souhaité » et son aide dans l'assistant d'import.
- [x] U6 : `usableBottleCount` dans `GET /api/categories` (contrat, OpenAPI, types, snapshot MCP) ; liste avec « (n vides) », badge « Pénurie », nom en lien.
- [x] U7 : tuiles Bouteilles (non vides, « (n vides) »), Cocktails réalisables x/y (règle et lien du filtre « Réalisables »), Cartes publiées x/y, chacune en lien vers sa liste.
- [x] Direction « Comptoir » : jetons, `eyebrow`, aucune couleur de palette Tailwind ; textes en et fr ; aucune violation axe.

## Tests à ajouter ou adapter

- `backend/src/routes/shortages.test.ts` : cocktails d'une pénurie (ligne de catégorie, ligne de bouteille, doublon, bouteille vide, autre catégorie et ingrédient exclus, ordre) ; liste vide ; forme complète.
- `backend/src/routes/categories.test.ts` : `usableBottleCount` à côté de `_count.bottles`.
- `backend/src/routes/responseContracts.test.ts` : contrats `Shortage` (avec un cocktail) et `CategoryListItem`.
- `backend/src/mcp/mcp.test.ts` : snapshot `tools.json` (schémas de `list_shortages` et `list_categories`).
- `frontend/src/pages/admin/ShortagesPage.test.tsx` : chiffres et phrase de seuil en bouteilles (singulier, pluriel, français), lien vers les bouteilles, cocktails nommés et liens, « Indisponible », aucun cocktail.
- `frontend/src/pages/admin/BottlesPage.test.tsx` : `?categoryId=` filtre et remplit le champ, se garde avec `?edit=`, s'écrit au choix, se retire à l'effacement ou à la saisie, id inconnu.
- `frontend/src/pages/admin/CategoriesPage.test.tsx` : « (n vides) », lien du nom, badge « Pénurie » et axe ; aides et phrase calculée du formulaire (0, 3, curseur).
- `frontend/src/components/import/ImportEntityRow.test.tsx` : libellé et aide de l'assistant.
- `frontend/src/pages/admin/CocktailsPage.test.tsx` : `?availability=` ouvre la liste filtrée, le choix d'un filtre s'écrit dans l'adresse, un filtre inconnu ne filtre rien.
- `frontend/src/pages/admin/DashboardPage.test.tsx` : les quatre tuiles et leurs liens (cocktail retiré et stock faible hors des réalisables), sans bouteille vide, échec de la disponibilité, français, axe.

## Points d'attention

- **Tuiles remplacées, pas ajoutées.** « Cocktails réalisables 2/3 » et « Cartes publiées 1/2 » donnent aussi le total : elles prennent la place des tuiles « Cocktails » et « Cartes », la grille garde quatre tuiles.
- **Tuile « Cocktails réalisables ».** Elle suit la règle du filtre « Réalisables » d'E-66 (`matchesAvailabilityFilter(…, 'available')`, `availabilityStatus.ts`) : ni recette vide, ni cocktail retiré à la main, ni stock épuisé, ni stock faible (3 doses ou moins, qui ont leur filtre). Elle mène à `/admin/cocktails?availability=available` : le filtre de disponibilité de la liste vit maintenant dans l'adresse (`useCocktailFilters`), comme la catégorie de la page Bouteilles.
- **Cartes non filtrées.** La page Cartes n'a pas de filtre « publiée » (U26, tâche T3 de l'audit) : la tuile mène à la liste entière. À brancher quand ce filtre existera.
- **« Indisponible » sur la page Pénuries** = le stock ne permet aucune dose (`isAvailable` de `calculateAvailabilities`), sans l'interrupteur manuel : la page parle du stock. Une recette vide n'y apparaît jamais, elle n'utilise aucune catégorie.
- **Règle du seuil répétée.** `requiredPercent()` (`useStockWording.ts`) reprend la règle de `routes/shortages.ts` pour que le formulaire la formule avant l'enregistrement.
- **Cache.** Les pénuries nomment des cocktails : créer, modifier ou supprimer un cocktail invalide maintenant `qk.shortages`.
- **Adresse.** `useBottleFilters` lit `?categoryId=` avec `useLocation`, comme `useOpenBottleFromLink` (E-65), pour ne pas ajouter `useSearchParams` au premier chargement public. Budget mesuré : 139,95 kB sur 140 après la fusion d'E-66, E-67 et E-68.
- **Pourcentage du seuil.** « 30% » reste sans espace en français, comme les niveaux de bouteille d'E-65.
- `isShortage` reste dans le contrat ; il vaut toujours `true`, la route ne garde que les catégories en pénurie.

## Journal

- 2026-12-01 : tâche créée d'après l'audit d'ergonomie (section A, U1 à U7, tâche T1), après la fusion d'E-65. Décision de l'humain pour U7 reprise ci-dessus.
- 2026-12-01 : faite. Cocktails touchés dans `GET /api/shortages` (`ShortageCocktail`), `usableBottleCount` dans `GET /api/categories`, chiffres et seuil en bouteilles (`useStockWording`), filtre de catégorie dans l'adresse de la page Bouteilles, aides du formulaire de catégorie, libellés unifiés, tuiles du tableau de bord.
- 2026-12-01 : relecture approuvée. Fusion de `develop` après E-67 et E-68 (conflits des fichiers i18n, les deux travaux gardés) ; le nom du champ `minimumPercent` des messages de validation et des erreurs d'import de bouteilles devient lui aussi « Seuil de la dernière bouteille (%) ».
- 2026-12-01 : fusion de `develop` après E-66. La tuile « Cocktails réalisables » reprend la règle du filtre « Réalisables » (`matchesAvailabilityFilter`) et mène à la liste filtrée, le filtre de disponibilité passant dans l'adresse (`?availability=`). Budget : 139,95 kB sur 140.
- Notes de version : correction visible, `breaking: false`, aucune action requise. La page Pénuries parle en bouteilles plutôt qu'en pourcentages, nomme les cocktails touchés et mène aux bouteilles de la catégorie ; la liste des catégories sépare les bouteilles vides et marque les pénuries ; le formulaire de catégorie explique le stock souhaité et le seuil ; le tableau de bord compte les bouteilles non vides, les cocktails réalisables et les cartes publiées. L'API ajoute `cocktails` à chaque pénurie (`GET /api/shortages`, outil MCP `list_shortages`) et `usableBottleCount` à chaque catégorie (`GET /api/categories`, outil `list_categories`) : ajouts compatibles.
