---
id: C-75
title: "Écarter les préférences étrangères à la catégorie après reclassement"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [C-71]
touches: [backend/src/services/availabilityService.ts, backend/src/services/cocktail/cocktailService.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/i18n/, backend/src/routes/cocktails.ts, docs/agents/backend.md, docs/plan/tasks/C-86-moved-preference-reimport.md, docs/plan/tasks/E-83-show-moved-preference.md]
sources: ["11-fiabilite.md §Q6"]
branch: feature/C-75-reclassified-preferred-bottle
pr: 382
---

## Contexte

Les bouteilles préférées sont indicatives. Toutes les bouteilles éligibles de la catégorie peuvent servir.

## Problème constaté

Après déplacement de la seule bouteille, la même ligne annonce une catégorie vide et une préférée disponible.

## Ce qu'il faut faire

Vérifier l’appartenance au calcul pour les recettes existantes et lors de l’enregistrement de nouvelles préférences. Conserver les liens historiques sans effacement implicite.

## Critères d'acceptation

- [x] Une bouteille déplacée ne satisfait plus la préférence de son ancienne catégorie.
- [x] Une autre bouteille de cette catégorie peut rendre le cocktail disponible sans supprimer l’avertissement.

## Tests à ajouter ou adapter

Déplacer une préférée par la route des bouteilles, avec et sans alternative. Relire le détail, la liste et la carte publique. Vérifier aussi un retour dans la catégorie.

## Points d'attention

Conserver la règle C-08. Faire valider séparément toute suppression automatique de références.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-22 — Une préférée ne compte dans `preferredAvailable` que si elle appartient encore à la catégorie de sa ligne. Le lien reste en base et compte de nouveau si la bouteille revient. La règle C-08 est inchangée : les préférées ne limitent jamais les portions. À la création et à l’édition, une nouvelle préférence étrangère à la catégorie est refusée (400 traduit, ligne et identifiants dans `details`), dans la transaction et avant toute écriture. Une édition conserve les préférences étrangères déjà enregistrées, comptées par catégorie et bouteille comme les défauts de C-21, car le formulaire renvoie la recette entière.
- 2026-12-22 — `cocktailImport.ts` n’est pas modifié : C-71 refuse déjà une préférée d’une autre catégorie, et `createCocktailIn` applique en plus la nouvelle vérification. Un test couvre le déplacement entre l’aperçu et la confirmation.
- 2026-12-22 — Extensions : `backend/src/routes/cocktails.ts` pour décrire le nouveau motif de 400 dans l’API documentée, `docs/agents/backend.md` pour la règle de disponibilité. Les parcours complets (route des bouteilles, détail, liste, carte publique) sont dans le nouveau fichier `backend/src/routes/preferredBottles.test.ts`.
- 2026-12-22 — Limites préexistantes, inchangées et soumises au coordinateur : l’export d’une recette dont une préférée a été déplacée produit un fichier que l’import refuse (`importBottleCategory`) ; le formulaire n’affiche pas une préférée déplacée, qui ne se retire qu’en changeant la catégorie de la ligne.
- 2026-12-22 — Relecture favorable sur le fond pour `ce4a6144`, transcrite dans la PR et caduque depuis les commits suivants. Fiches ajoutées aux `touches` pour suivre deux constats hors périmètre sans les corriger ici : [C-86](C-86-moved-preference-reimport.md) pour l’export que l’import refuse, une régression de C-71 depuis la version 1.23.0 soumise au propriétaire, et [E-83](E-83-show-moved-preference.md) pour le formulaire.
- 2026-12-22 — Effet du nouveau 400 sur le formulaire, reproduit dans jsdom avec une API simulée : une bouteille cochée, puis déplacée dans un autre onglet avant l’enregistrement, reste envoyée. L’enregistrement est refusé sans nommer la ligne, et la saisie reste dans le formulaire. Si les listes ont été rechargées, la case n’est plus visible. Suivi dans E-83.
- 2026-12-22 — Une ligne `CATEGORY` dont la catégorie a disparu (`categoryId` nul) et qui garde une préférée non vide annonce désormais `preferredAvailable: false`. L’admin voit donc l’alerte sur les préférées en plus de la ligne sans source. La disponibilité du cocktail ne change pas et la préférence est conservée à l’enregistrement. Un test de route fixe ce cas.
- 2026-12-22 — Notes de version : `breaking: false`, aucune action obligatoire, pas de migration. Une bouteille préférée déplacée dans une autre catégorie ne satisfait plus la préférence de la recette, et l’alerte « Aucune bouteille préférée disponible » peut apparaître. La préférence est conservée et compte de nouveau si la bouteille revient. La création et la modification d’un cocktail refusent une nouvelle bouteille préférée hors de la catégorie de sa ligne. En HTTP, la réponse est 400 et chaque élément de `details` porte `line` (à partir de zéro), `categoryId` et `bottleId`. Les outils MCP `create_cocktail` et `update_cocktail` renvoient `isError`, avec `status` et `details` dans le JSON du texte. Dans Code Mode, `codemode.request()` rejette une erreur qui porte `status` et `body.details`. Si le code ne l’intercepte pas, `execute` ne rend que le message.
- 2026-12-22 — Seconde relecture, favorable sur le fond pour `2b53c621` et transcrite dans la PR, caduque depuis les commits suivants. Le message `preferredBottleCategory` ne conseille plus de recharger la page, ce qui ferait perdre la saisie. Il demande de retirer la préférence ou de choisir une bouteille de la catégorie de la ligne. Un test de route vérifie les deux textes complets, un autre refuse tout conseil de rechargement et échouait avec l’ancien message. Les réponses décrites dans les notes de version ont été relevées par une sonde temporaire avec un client MCP. E-83 couvre aussi la création et précise la limite de la sonde jsdom.
- 2026-12-22 — Troisième relecture, favorable sur le fond pour `d6086a58` et transcrite dans la PR, caduque depuis l’intégration de `develop`.
- 2026-12-22 — Phase finale. `develop` intégré à `98101a43` par le commit de fusion `45813239`, sans conflit ni fichier commun. Vérification ciblée réussie sur ce commit : 2376 tests backend, Smoke, Playwright 28/28 sur ordinateur et 14/14 sur téléphone, avec 159 et 372 requêtes restantes sur 600, aucun 429. Les deux critères sont couverts par les parcours de `preferredBottles.test.ts`. Une sonde temporaire, supprimée ensuite, confirme sur cette base les réponses HTTP, MCP et Code Mode des notes de version. Le bilan complet de la tête finale et la couverture figurent dans la PR.
- 2026-12-22 — Réserves. C-86 reste bloquée jusqu’à la décision du propriétaire, avant la prochaine publication. E-83 reste à faire pour le formulaire, à la création comme à l’édition, que C-75 n’a pas vérifié dans un navigateur.
