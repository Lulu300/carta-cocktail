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
touches: [frontend/src/pages/admin/BottlesPage.tsx, frontend/src/queries/invalidate.ts, frontend/src/components/admin/useForcedDelete.tsx, frontend/src/queries/invalidate.test.tsx, frontend/src/pages/admin/BottlesPage.test.tsx, frontend/src/pages/admin/CocktailFormPage.test.tsx, docs/plan/tasks/E-142-reselect-deleted-bottle.md]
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
- 2026-12-29 — Après la relecture locale de `7fc4e7f7`, les témoins de `8c1d6914` croisent les identifiants des liens et des bouteilles. Le lien 8 vise la bouteille 7, le lien 7 vise la bouteille 8. Sous MSW, le formulaire est monté et les deux préférences sont en cache pendant la relecture du détail au moment du DELETE. La promesse initiale est annulée et MSW observe l’abandon HTTP. L’appel de rafraîchissement reçoit le 429 du GET de remplacement. Après libération de l’ancienne réponse, le cache garde le lien 7 et le PUT de renommage envoie seulement `[8]`. Aucun GET des unités avant la réponse du PUT. Aucun changement de production.
- 2026-12-29 — Sur `4933783e` propre, après intégration de `75ecfa17`, les 23 commandes du ciblé ont réussi, dont 557 tests Node sans saut, 3 220 tests frontend, deux passages Smoke et 87 exécutions Playwright. Le catalogue vérifie sur pile la suppression forcée d’une ligne directe après refus et accord, puis l’unité libérée dans le même document. La suppression ordinaire suivie du renommage est vérifiée sous MSW. L’impact omet les préférences et peut mentionner des cartes. Les témoins simulent un impact vide.
- 2026-12-29 — Sur ce ciblé, 465, 186, 346 et 347 requêtes sur les piles principale, cartes, publique et mobile. Les deux GET mobiles sans réponse du parcours de carte inconnue sont comptés. Au moins 135 requêtes de réserve sur 600 par pile, aucun 429 ni appel hors fenêtre. L’installation frontend signale une alerte modérée sur le verrou suivi par [D-85](D-85-frontend-semver-audit.md). La couverture et le budget public restent ceux mesurés sur `6ccbcbea`.
- 2026-12-29 — Fusion locale de `d3f03db0` dans `00ed0893` sans conflit. Les cinq fichiers d’E-137 et les six apports de la base depuis `75ecfa17` conservent leurs objets Git. Sur `00ed0893` propre, 290 tests Vitest réussis en une passe sur huit fichiers sous Node 26.15.0 avec `--maxWorkers=2`, dont les huit cas E-137 et les 21 cas de disponibilité dans les pénuries de [E-133](E-133-ingredient-shortage-queries.md).
- 2026-12-29 — Après une bascule d’ingrédient, une action collective ou son annulation, E-133 périme les pénuries avec les ingrédients et la disponibilité. La page Bouteilles cible déjà les pénuries. E-137 retire la préférence confirmée des détails puis périme les recettes au succès ordinaire. Le forçage garde ses clés dédoublonnées et seuls les retraits de lignes signalés dans l’impact final périment les usages d’unités. Aucune régression observée dans ces scénarios distincts. Aucune pile relancée sur `00ed0893`. Le parcours navigateur ajouté par E-133 est postérieur au ciblé de `4933783e`.
- 2026-12-29 — Sur `a3ecf8f6` propre contre `d3f03db0`, les 23 commandes du ciblé avec deux workers frontend passent, dont 557 tests Node, 3 249 tests frontend, deux passages Smoke et 88 exécutions Playwright. Les quatre piles comptent 465, 207, 345 et 346 appels, dont six GET sans réponse. Au moins 135 libres sur 600, aucun 429 ni appel hors fenêtre. Le ciblé couvre la suppression ordinaire sous MSW, le forçage de E-132 et la bascule de disponibilité de E-133 sur pile.
- 2026-12-29 — Diagnostic distinct sur `a3ecf8f6` avec un test temporaire, retiré ensuite. Sur pile isolée, la seule préférence est cochée dans l’éditeur. Depuis Bouteilles, un DELETE sans paramètre réussit avec impact vide. Le retour dans le même document relit le détail sans préférence dans les 30 secondes. Après le seul changement de nom, le PUT unique envoie `preferredBottleIds: []`. Un GET indépendant confirme le nouveau nom et la ligne de catégorie sans préférence, avec quantité et unité conservées. Le détail et les unités sont relus après le succès du PUT. Aucune relecture des unités entre la suppression et ce succès. La course avec un GET en vol et le 429 restent simulés sous MSW.
- 2026-12-29 — Les 34 exécutions du profil `chromium-main` avec ce diagnostic passent. Sur 496 appels, 29 viennent du diagnostic et 467 des parcours existants. Il reste 104 requêtes sur 600, sans 429, appel sans réponse ni appel hors fenêtre. Ce lancement avec un fichier supplémentaire ne valide aucune tête propre.
- 2026-12-29 — Sur `5f97240e` propre contre `eb6ac799`, les 478 tests Vitest de 19 fichiers passent en une fois avec deux workers au maximum. Ils comprennent les huit cas de suppression ordinaire, les 21 cas de disponibilité dans les pénuries et les 33 cas d’export de bouteilles. Ces parcours sont distincts.
- 2026-12-29 — Diagnostic MSW séparé sur `5f97240e` avec un ajout temporaire retiré ensuite. Le détail relu préfère seulement la 8. Dans les trois paires, le renommage seul envoie `[8]`. Recocher volontairement la 7 encore proposée par le stock périmé envoie `[8, 7]`, même si sa case disparaît avant la sauvegarde. La capture s’arrête au PUT, sans réponse serveur. Extension de `touches` à la fiche [E-142](E-142-reselect-deleted-bottle.md) pour suivre cette nouvelle sélection, qui dépasse le renommage seul. La correction reste à traiter sur sa propre branche après E-137.
