---
id: E-132
title: "Actualiser les usages d’unités et les noms de bouteilles dans les recettes"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-117]
touches: [frontend/src/pages/admin/BottlesPage.tsx, frontend/src/queries/invalidate.ts, frontend/src/components/admin/useForcedDelete.tsx, frontend/src/pages/admin/BottlesPage.test.tsx, frontend/src/queries/invalidate.test.tsx]
sources: []
branch:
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
