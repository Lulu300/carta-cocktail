---
id: E-132
title: "Actualiser les usages d’unités et les noms de bouteilles dans les recettes"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: review
owner: agent
depends_on: [E-117]
touches: [frontend/src/pages/admin/BottlesPage.tsx, frontend/src/queries/invalidate.ts, frontend/src/components/admin/useForcedDelete.tsx, frontend/src/pages/admin/BottlesPage.test.tsx, frontend/src/queries/invalidate.test.tsx, docs/plan/tasks/E-137-deleted-preferred-bottle.md]
sources: []
branch: fix/E-132-bottle-recipe-queries
pr:
---

## Contexte

La relecture de [E-117](E-117-admin-related-queries.md) a relevé deux chemins propres aux bouteilles nommées, distincts des changements de catégorie, d’ingrédient ou d’unité. Les scénarios ci-dessous restent à reproduire.

## Problème constaté

La suppression forcée d’une bouteille peut retirer la seule ligne utilisant une unité, voir [deletionService.ts](../../../backend/src/services/deletionService.ts). Les clés de [BottlesPage.tsx](../../../frontend/src/pages/admin/BottlesPage.tsx) et de [useForcedDelete.tsx](../../../frontend/src/components/admin/useForcedDelete.tsx) ne couvrent pas les unités dans ce cas. Le renommage d’une bouteille ne périme pas les recettes qui l’embarquent. La [recherche de recettes](../../../frontend/src/utils/cocktailSearch.ts) utilise pourtant ce nom.

## Ce qu'il faut faire

Vérifier les deux scénarios avec un cache encore frais et une première lecture retardée. Après confirmation du défaut, cibler les clés utiles avec les aides de E-117. Examiner l’impact réel de la suppression. Les cartes sont déjà ciblées par `qk.menus`, vérifier les résultats avant d’ajouter une relecture.

## Critères d'acceptation

- [ ] Après accord explicite et suppression de la dernière ligne concernée, la visite immédiate d’Unités montre l’unité inutilisée. Sa suppression reste soumise à confirmation et au contrôle serveur.
- [ ] Après renommage, liste, recherche, détail de recette et carte affichent le nom actuel sans rechargement manuel.
- [ ] Annulation, refus ou suppression sans recette touchée ne déclenchent aucune écriture supplémentaire ni relecture d’usages superflue.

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
