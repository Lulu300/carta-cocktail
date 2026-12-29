---
id: E-137
title: "Vérifier la préférence d’une recette après suppression ordinaire de sa bouteille"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-132]
touches: [frontend/src/pages/admin/BottlesPage.tsx, frontend/src/queries/invalidate.ts, frontend/src/components/admin/useForcedDelete.tsx, frontend/src/queries/invalidate.test.tsx, frontend/src/pages/admin/BottlesPage.test.tsx, frontend/src/pages/admin/CocktailFormPage.test.tsx]
sources: []
branch:
pr:
---

## Contexte

La relecture de [E-132](E-132-bottle-recipe-queries.md) a soulevé le cas d’une bouteille uniquement préférée sur une ligne de catégorie. Le [test de la route](../../../backend/src/routes/bottles.test.ts) décrit une suppression ordinaire qui retire cette préférence, conserve la ligne et renvoie un impact vide. Aucun usage d’unité ne disparaît.

## Problème constaté

Hypothèse à confirmer. Les clés de [BottlesPage.tsx](../../../frontend/src/pages/admin/BottlesPage.tsx) et de [useForcedDelete.tsx](../../../frontend/src/components/admin/useForcedDelete.tsx) peuvent laisser un détail de recette frais après cette suppression. Le [formulaire](../../../frontend/src/components/admin/cocktails/cocktailFormSchema.ts) reprend les identifiants préférés du détail et les renvoie même si seul le nom change. Les [cases proposées](../../../frontend/src/components/admin/cocktails/IngredientRowFields.tsx) dépendent du stock. Un identifiant disparu pourrait donc rester invisible et provoquer un refus du [service des recettes](../../../backend/src/services/cocktail/cocktailService.ts).

## Ce qu'il faut faire

Comparer la réponse de suppression, le stock et le détail en cache avec les données envoyées lors de la sauvegarde suivante. Si le défaut est confirmé, cibler les requêtes administratives concernées avec les [aides existantes](../../../frontend/src/queries/invalidate.ts). Si le défaut ne se reproduit pas, consigner les observations avant toute modification.

## Critères d'acceptation

- [ ] Après suppression ordinaire de la seule bouteille préférée, rouvrir immédiatement la recette et changer son nom conserve la ligne de catégorie sans renvoyer l’identifiant supprimé.
- [ ] Les autres préférences valides et les modifications du brouillon restent intactes. L’annulation et le refus de suppression préservent les préférences.
- [ ] Aucune relecture superflue des usages d’unités, aucune écriture rejouée ni invalidation des clés invitées.

## Tests à ajouter ou adapter

Avec MSW, amorcer le détail 1 frais avec une ligne `CATEGORY` préférant la bouteille 7, sans ligne directe. Observer les unités en cache frais. Confirmer un seul DELETE de la bouteille 7 sans forçage, avec succès et impact vide. Servir le stock sans 7 et le détail sans préférence. Rouvrir dans les 30 secondes, modifier uniquement le nom et capturer le PUT. La présence de `preferredBottleIds: [7]` confirmerait le défaut. Vérifier ensuite `preferredBottleIds: []`, zéro GET des unités et les clés relues. Ajouter un témoin avec une autre préférence valide et une première lecture retardée.

## Points d'attention

Ne pas déduire d’un impact vide la liste des recettes qui préféraient la bouteille. Préserver les contrôles du serveur et les choix existants pour une bouteille vide ou [déplacée](E-83-show-moved-preference.md). Ne pas supprimer arbitrairement un choix en cas de panne de lecture. Les imports, les contrats et la suppression forcée de lignes directes sont hors périmètre.

## Journal

- 2026-12-29 — Déduction issue de la relecture locale de E-132. Scénario non exécuté, aucun correctif dans E-132 pour ce cas.
