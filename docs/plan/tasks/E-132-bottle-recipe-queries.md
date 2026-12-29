---
id: E-132
title: "Actualiser les usages d’unités et les noms de bouteilles dans les recettes"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [E-117]
touches: [frontend/src/pages/admin/BottlesPage.tsx, frontend/src/queries/invalidate.ts, frontend/src/components/admin/useForcedDelete.tsx, frontend/src/pages/admin/BottlesPage.test.tsx, frontend/src/queries/invalidate.test.tsx, docs/plan/tasks/E-137-deleted-preferred-bottle.md, e2e/tests/catalog.spec.ts, e2e/support/api.ts]
sources: []
branch: fix/E-132-bottle-recipe-queries
pr: 489
---

## Contexte

La relecture de [E-117](E-117-admin-related-queries.md) a relevé deux chemins propres aux bouteilles nommées, distincts des changements de catégorie, d’ingrédient ou d’unité. Les scénarios ci-dessous restent à reproduire.

## Problème constaté

La suppression forcée d’une bouteille peut retirer la seule ligne utilisant une unité, voir [deletionService.ts](../../../backend/src/services/deletionService.ts). Les clés de [BottlesPage.tsx](../../../frontend/src/pages/admin/BottlesPage.tsx) et de [useForcedDelete.tsx](../../../frontend/src/components/admin/useForcedDelete.tsx) ne couvrent pas les unités dans ce cas. Le renommage d’une bouteille ne périme pas les recettes qui l’embarquent. La [recherche de recettes](../../../frontend/src/utils/cocktailSearch.ts) utilise pourtant ce nom.

## Ce qu'il faut faire

Vérifier les deux scénarios avec un cache encore frais et une première lecture retardée. Après confirmation du défaut, cibler les clés utiles avec les aides de E-117. Examiner l’impact réel de la suppression. Les cartes sont déjà ciblées par `qk.menus`, vérifier les résultats avant d’ajouter une relecture.

## Critères d'acceptation

- [x] Après accord explicite et suppression de la dernière ligne concernée, la visite immédiate d’Unités montre l’unité inutilisée. Sa suppression reste soumise à confirmation et au contrôle serveur.
- [x] Après renommage, liste, recherche, détail de recette et carte affichent le nom actuel sans rechargement manuel.
- [x] Annulation, refus ou suppression sans recette touchée ne déclenchent aucune écriture supplémentaire ni relecture d’usages superflue.

## Tests à ajouter ou adapter

Avec MSW, faire précéder le DELETE forcé du premier refus avec impact. Contrôler les deux requêtes, les usages restants d’une unité encore partagée et l’absence de renvoi après un GET refusé. Retenir un PUT puis ouvrir une recette avant la réponse. Rechercher les deux noms et vérifier les valeurs imbriquées, les lectures actives, les clés inactives et les clés invitées.

## Points d'attention

Préserver les brouillons, la file des cartes, le choix des préférences et les protections du serveur. Distinguer annulation logique et interruption HTTP. Les imports, les contrats et la recherche linguistique sont hors périmètre.

## Journal

- 2026-12-28 — Signalement issu de la relecture de E-117. Déduction à confirmer sur une branche dédiée.
- 2026-12-29 — Sur `8ba2375c` (tests seuls depuis `5966eeb1`), sept échecs et quatre réussites avec MSW. Après le premier DELETE refusé avec impact puis le DELETE forcé accepté, aucun GET des unités à la visite immédiate. Si la première lecture est déjà en cours, elle garde les anciens usages. Après le PUT retenu, avec un cache frais ou une première lecture retardée, la liste et le détail ne sont pas relus. La carte est relue une fois. La recherche retrouve encore « Diplomatico » et ignore « Havana ».
- 2026-12-29 — Dans `1fa797d1`, la page réutilise les aides de E-117. Seul un impact final avec des recettes modifiées périme les usages des unités. Chaque PUT réussi périme `qk.cocktails` car les recettes embarquent les données de la bouteille, y compris dans les préférences. Les clés inactives attendent la visite. La page cible déjà `qk.menus` et la file conserve sa lecture finale. Aucun changement de contrat, d’import ou de recherche.
- 2026-12-29 — Sur `1fa797d1` propre, 39 tests ciblés réussis en deux sélections (27 et 12) sous Node 26.15.0, un processus Vitest à la fois. Une seule relecture par clé active concernée. Les tests distinguent la promesse annulée du signal HTTP reçu par MSW. L’unité libérée reste soumise à confirmation et au refus serveur, l’unité partagée conserve son autre recette. Aucun renvoi d’écriture après un 429. Brouillon, choix des préférences et cache invité préservés. ESLint, Prettier et diagnostics TypeScript ciblés réussis sur les quatre fichiers frontend. Restent les vérifications effectives, la mesure du budget public et des requêtes, les parcours isolés, la publication et la relecture indépendante.
- 2026-12-29 — Reprise après relecture de `09245523`. Sur `2299ed2b` propre, 17 tests ciblés réussis sous Node 26.15.0 avec un seul processus Vitest à la fois. ESLint, Prettier et diagnostics TypeScript ciblés réussis sur les deux fichiers de tests. Aucun changement de production. Les mesures précédentes restent attachées à leur SHA. Sur `8ba2375c`, le compteur de remplacement des unités à zéro interrompait le test retardé avant le contrôle de la valeur finale. Le maintien de l’ancien usage y était déduit.
- 2026-12-29 — Les cartes de cocktails simulées embarquent la bouteille directe sans sa catégorie et sans préférences sur les lignes. Le test de file vérifie aussi le contenu de la carte 3. Dans la composition APEROS ouverte pendant le PUT, « Diplomatico » reste visible jusqu’à la réponse du GET de remplacement, puis « Havana » le remplace. Après la lecture initiale, un GET du détail 5, un des exclusions et aucun du résumé. Après annulation du forçage ou succès ordinaire, un seul DELETE de bouteille sans paramètre et aucun GET des unités observées en cache frais. Ces compteurs MSW portent sur les routes indiquées.
- 2026-12-29 — Extension documentaire de `touches` à [E-137](E-137-deleted-preferred-bottle.md) pour isoler l’hypothèse de la préférence invisible après suppression ordinaire. Identifiant libre et aucun doublon actif identifié dans le plan local. Aucun essai ni correctif de ce cas. E-137 attend E-132.
- 2026-12-29 — Dans `ebae9a02`, les trois succès avec impact sous MSW vérifient en fin de scénario les deux DELETE de la bouteille 1 dans l’ordre, avec le paramètre de forçage uniquement sur le second.
- 2026-12-29 — Extension de `touches` au [parcours du catalogue](../../../e2e/tests/catalog.spec.ts) et à [AdminApi](../../../e2e/support/api.ts) dans `063528df`. Aucun parcours isolé ne supprimait de bouteille. L’aide crée une unité propre à la seule ligne de la recette. Après le contrôle de la photo, le parcours vérifie l’usage initial, le refus avec impact, l’accord explicite et la disparition de la bouteille, puis le retour à « Unused » dans le même document. L’heure est figée avant l’enregistrement pour éviter une expiration naturelle du cache. Aucune suppression d’unité. Format et vérification TypeScript du paquet e2e réussis. Parcours non exécuté, compatibilité avec l’impression d’E-90 examinée sur pièces uniquement. Mesurer le trafic après intégration de la base.
- 2026-12-29 — Après intégration d’E-90 et d’E-138, validation ciblée réussie sur `5b9d738e` contre `c130e8be` (PR #489). Les 23 commandes passent, dont 3 208 tests frontend, les deux passages Smoke et les 87 exécutions Playwright. Les contrôles des imports publics et des clés partagées passent. Le parcours du catalogue confirme dans le même document le passage de la recette nommée à « Unused » après accord. Le parcours d’impression passe ensuite malgré la catégorie vide.
- 2026-12-29 — Sur ce ciblé, 465, 188, 344 et 346 requêtes sur les piles principale, cartes, publique et mobile. Aucun 429, aucune requête sans réponse ni hors fenêtre. Le catalogue passe de 36 appels sur le complet d’E-90 à 44, dont un de préparation et 43 du navigateur. Les journaux normalisés montrent les DELETE 409 puis 200 et le GET des unités 200 après le succès. MSW vérifie les URL exactes. Les mesures du complet seront rattachées à sa propre révision dans la PR.
