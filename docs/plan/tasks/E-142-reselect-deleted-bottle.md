---
id: E-142
title: "Éviter de renvoyer une bouteille supprimée puis recochée depuis un stock périmé"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-137]
touches: [frontend/src/queries/invalidate.test.tsx, frontend/src/queries/invalidate.ts, frontend/src/queries/bottles.ts, frontend/src/components/admin/cocktails/CocktailForm.tsx, frontend/src/components/admin/cocktails/IngredientRowFields.tsx, frontend/src/components/admin/cocktails/cocktailFormSchema.ts]
sources: []
branch:
pr:
---

## Contexte

Après le succès d’un DELETE ordinaire, [E-137](E-137-deleted-preferred-bottle.md) retire la bouteille des préférences du détail en cache. Les [cases du formulaire](../../../frontend/src/components/admin/cocktails/IngredientRowFields.tsx) dépendent aussi du [stock](../../../frontend/src/queries/bottles.ts), lu séparément. La liste précédente peut encore proposer la bouteille supprimée alors que le détail est déjà correct.

## Problème constaté

Diagnostic sous Vitest et MSW avec le cache de l’application et le formulaire réel. Une ligne de catégorie préfère les bouteilles 7 et 8, toutes deux disponibles dans la même catégorie. Dans ce client, le DELETE de la 7 sans forçage réussit avec un impact vide. À la réouverture de la recette, le GET du détail répond 200 avec la seule préférence 8. Tant que le stock reste ancien, la 8 est cochée et la 7 est proposée décochée.

Dans chaque paire, le seul geste supplémentaire est de recocher la 7 pendant que sa case est disponible, avant de changer le nom. Le tableau donne les identifiants `preferredBottleIds` capturés dans le PUT.

| Relecture du stock | Case 7 à la sauvegarde après le clic | Renommage seul | Clic sur 7 puis renommage |
|---|---|---|---|
| Réponse encore en attente | Cochée | `[8]` | `[8, 7]` |
| Réponse 200 sans 7 reçue après le clic et avant la sauvegarde | Disparue | `[8]` | `[8, 7]` |
| Réponses 429 sur Bouteilles puis à la réouverture | Cochée | `[8]` | `[8, 7]` |

Le détail en cache contient toujours `[8]`. Quand le stock frais arrive, la case 7 disparaît mais le [formulaire](../../../frontend/src/components/admin/cocktails/cocktailFormSchema.ts) soumet encore le choix ajouté au brouillon. La capture s’arrête au corps du PUT. Aucune réponse de sauvegarde ni persistance serveur n’a été observée.

## Ce qu'il faut faire

Empêcher qu’une bouteille dont ce client a reçu la confirmation de suppression ordinaire redevienne une préférence soumise à partir du stock périmé, y compris si elle est devenue invisible entre le clic et la sauvegarde. Conserver les préférences valides et les autres modifications du brouillon.

## Critères d'acceptation

- [ ] Dans les trois situations, le renommage seul conserve la préférence 8 et la ligne de catégorie, avec sa quantité et son unité.
- [ ] Après le succès du DELETE dans ce client, une nouvelle sélection issue du stock périmé ne réintroduit pas la 7 dans le PUT, même si sa case disparaît avant la sauvegarde.
- [ ] La préférence 8 et les autres saisies du brouillon restent intactes pendant la relecture du stock et en cas de 429.

## Tests à ajouter ou adapter

Reprendre le groupe de suppression ordinaire de [invalidate.test.tsx](../../../frontend/src/queries/invalidate.test.tsx). Charger les deux bouteilles et amorcer le détail avec les deux préférences. Confirmer le DELETE sans paramètre, quitter Bouteilles et rouvrir le formulaire dans les 30 secondes. Contrôler les GET du stock après la suppression et au remontage, ainsi que le détail correct. Dans le diagnostic, quitter Bouteilles annule la relecture encore en attente. Le formulaire en lance une nouvelle. Dans le cas des 429, les deux lectures ont chacune reçu une réponse.

Ne cliquer sur la case de la 7 que si elle est visible, activée et décochée. Comparer les cases visibles, le brouillon, le détail en cache et le corps du PUT pour chaque paire. Vérifier également la conservation d’une autre saisie.

## Points d'attention

Seul le succès du DELETE ordinaire dans ce client établit ici la suppression. Ne rien déduire d’une liste incomplète, d’une indisponibilité, d’une erreur de lecture ou d’un impact vide. Préserver les cas de bouteille vide ou [déplacée](E-83-show-moved-preference.md), ainsi que les préférences après annulation ou refus du DELETE. Le contrat d’écriture suivi par [C-102](C-102-recipe-write-conflicts.md) reste hors périmètre.

## Journal

- 2026-12-29 — Constat issu de la relecture d’E-137. Six variantes sur données synthétiques avec un ajout temporaire à `5f97240ea1dc9c9c46302ad32540cb8e6fb568d2`, retiré après le diagnostic. Les 429 simulés concernent le stock. Aucun essai navigateur ou serveur pour ces trois paires.
