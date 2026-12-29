---
id: E-137
title: "Vérifier la préférence d’une recette après suppression ordinaire de sa bouteille"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: review
owner: agent
depends_on: [E-132]
touches: [frontend/src/pages/admin/BottlesPage.tsx, frontend/src/queries/invalidate.ts, frontend/src/components/admin/useForcedDelete.tsx, frontend/src/queries/invalidate.test.tsx, frontend/src/pages/admin/BottlesPage.test.tsx, frontend/src/pages/admin/CocktailFormPage.test.tsx]
sources: []
branch: fix/E-137-deleted-preferred-bottle
pr:
---

## Contexte

La relecture de [E-132](E-132-bottle-recipe-queries.md) a soulevé le cas d’une bouteille uniquement préférée sur une ligne de catégorie. Le [test de la route](../../../backend/src/routes/bottles.test.ts) décrit une suppression ordinaire qui retire cette préférence, conserve la ligne et renvoie un impact vide. Aucun usage d’unité ne disparaît.

## Problème constaté

Défaut reproduit avec MSW. Les clés de [BottlesPage.tsx](../../../frontend/src/pages/admin/BottlesPage.tsx) et de [useForcedDelete.tsx](../../../frontend/src/components/admin/useForcedDelete.tsx) laissaient un détail de recette frais après cette suppression. Le [formulaire](../../../frontend/src/components/admin/cocktails/cocktailFormSchema.ts) reprend les identifiants préférés du détail et les renvoie même si seul le nom change. Les [cases proposées](../../../frontend/src/components/admin/cocktails/IngredientRowFields.tsx) dépendent du stock. L’identifiant supprimé restait donc invisible dans le formulaire et le PUT l’envoyait encore. Le [service des recettes](../../../backend/src/services/cocktail/cocktailService.ts) refuse les références inconnues.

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
- 2026-12-29 — Sur `02bb91cf` (tests seuls depuis `2716c807`), quatre échecs et deux témoins réussis sous MSW. Un seul DELETE de la bouteille 7, sans paramètre, réussit avec un impact vide. Le stock relu ne contient plus que la 8. Aucun GET de la liste active des recettes ni du détail 1 à sa réouverture dans les 30 secondes. Après le seul changement de nom, le PUT contient encore `[7]` ou `[7, 8]` sur la ligne de catégorie. Le premier GET retardé aboutit avec l’ancienne préférence. Annulation et refus préservent les choix.
- 2026-12-29 — L’invalidation seule laissait le 7 dans le détail en cas de 429. Dans `6ccbcbea`, après le succès ordinaire, seuls les détails en cache qui contiennent la préférence perdent cet identifiant. Aucune déduction à partir du stock. L’aide existante périme la liste et les détails administratifs. Le forçage suit toujours son propre chemin. Aucun changement de contrat, de formulaire ou d’import.
- 2026-12-29 — Sur `6ccbcbea` propre, le PUT envoie `[]` ou `[8]`, y compris `[8]` après un 429 du détail. Un GET de la liste active, un du détail à sa réouverture. Aucun GET des unités jusqu’à la capture du PUT, dont le succès déclenche ses propres invalidations. Le premier GET retardé est remplacé une fois. Le test distingue le rejet de la promesse par `CancelledError` du signal d’abandon reçu par MSW. Nom saisi et préférence décochée pendant la relecture conservés, clés invitées intactes.
- 2026-12-29 — Phase locale sous Node 26.15.0 sur `6ccbcbea`. Les 195 tests ciblés puis les 3 215 tests frontend passent. Couverture de 99,61 % des lignes, 96,16 % des branches, 99,13 % des fonctions et 99,11 % des instructions. Les 16 lignes mesurées du diff sont couvertes. Types, lint, format, compilation et contrôle CSS réussis. Chargement public de 139,87 ko gzip sur 140. Restent les vérifications effectives du workflow, les parcours isolés, la publication et la relecture indépendante.
- 2026-12-29 — Après la relecture locale de `7fc4e7f7`, les témoins croisent les identifiants des liens et des bouteilles. Le lien 8 vise la bouteille 7, le lien 7 vise la bouteille 8. Nouveau cas sous MSW avec le formulaire ouvert et une relecture du détail déjà peuplé en cours au moment du DELETE. La promesse initiale est annulée et MSW observe l’abandon HTTP. L’appel de rafraîchissement reçoit le 429 du GET de remplacement. Après libération de l’ancienne réponse, le cache garde le lien 7 et le PUT de renommage envoie seulement `[8]`. Aucun GET des unités avant la réponse du PUT. Aucun changement de production.
