---
id: C-83
title: "Simplifier les choix de bouteilles à l’import d’une recette"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [C-71]
touches: [backend/src/services/cocktail/cocktailImport.ts, backend/src/services/cocktail/importReferences.ts, frontend/src/components/import/, e2e/tests/recipe-import.spec.ts]
sources: []
branch:
pr:
---

## Contexte

La [PR #359](https://github.com/Lulu300/carta-cocktail/pull/359) de [C-71](C-71-recipe-import-identity.md) distingue les bouteilles homonymes par catégorie et par occurrence. Un choix explicite peut réutiliser un stock ou une création antérieure. La confirmation relit les correspondances dans la transaction car le stock a pu changer depuis l’aperçu.

## Problème constaté

La fonction `resolveBottles` vérifie les anciennes clés, lève les ambiguïtés, contrôle les catégories et exécute les actions sur le stock. Côté assistant, l’état de sélection, les suggestions et les conditions de rendu se recoupent. Cette concentration de règles complique la comparaison entre ce qui est proposé à l’administrateur et ce que la confirmation accepte.

Entre `2f5ad777f6f7cb58169bb455330bb38901af1741` et `8c5ee3b7b0d524b117b56f1c71eb3fbfd2e31026`, la mesure de complexité sur l’arbre syntaxique donne les résultats suivants.

| Fonction | Avant | Après |
| --- | ---: | ---: |
| `resolveBottles` | absente | 35 |
| `ImportEntityRow` | 25 | 35 |
| `importCocktailReducer` | 17 | 24 |

Les deux scores de 35 sont les plus élevés relevés dans le dépôt. Ces mesures orientent la relecture. Elles ne fixent aucun seuil de validation.

## Ce qu'il faut faire

1. Décrire les cas de correspondance et les sorties observées avant la modification. Prioriser la séparation des validations de choix et des actions de `resolveBottles`. Garder la relecture groupée des stocks et des catégories, les créations et les contrôles de confirmation dans la même transaction.
2. Examiner les conditions de sélection et de rendu de `ImportEntityRow` et les transitions de `importCocktailReducer`. Réutiliser les règles existantes lorsque cela clarifie les décisions. Justifier les parties laissées intactes et éviter de déplacer toute la complexité dans une seule fonction auxiliaire.
3. Rejouer les mêmes cas et comparer les résultats, le nombre de lectures et le [rapport de maintenabilité](../../agents/quality.md) entre la base et la tête. Consigner au Journal le gain de lisibilité constaté et les écarts éventuels.

## Critères d'acceptation

- [ ] Les validations et les actions sont identifiables séparément. La confirmation reste atomique et ne fait aucune requête de recherche par ligne.
- [ ] À données et choix identiques, l’aperçu, les identifiants relus, les créations et les erreurs traduites gardent le comportement de C-71. Les fichiers v1 et les anciennes clés non ambiguës restent acceptés.
- [ ] L’assistant conserve les choix explicites et recalcule les suggestions après changement de catégorie. L’actualisation de la recette courante préserve les autres choix du lot, les libellés accessibles, le focus et la navigation au clavier.
- [ ] La comparaison avant et après couvre les cas ci-dessous et explique l’effet des changements sur la complexité des fonctions concernées.

## Tests à ajouter ou adapter

- Backend sur SQLite et relecture par API. Comparer les homonymes de catégories identiques ou distinctes, les anciennes catégories « Rum » et « RUM » et la forme ambiguë « rum ». Couvrir les usages répétés volontaires, la réutilisation d’une création, l’omission explicite et le refus d’une préférence en double. Un stock ajouté ou renommé après l’aperçu doit être revérifié. Une erreur tardive doit annuler toutes les écritures. Comparer les lectures pour une puis plusieurs lignes.
- Frontend et parcours d’import. Vérifier les choix proposés ou obligatoires, un changement manuel de catégorie, l’actualisation d’une recette dans un lot et la conservation des autres sélections. Vérifier les états accessibles et rejouer le parcours Playwright avec le lanceur isolé.

## Points d'attention

Conserver le format d’export v1, les contrats et l’ordre des erreurs. Ne pas déduire une identité d’un identifiant interne provenant d’une autre base. Éviter les changements de comportement et les corrections fonctionnelles sans fiche distincte.

## Journal

- 2026-12-13 · Fiche ouverte pendant la validation du lot de D-65. Le rapport global signale huit fonctions nouvelles ou modifiées dans l’import, dont les trois fonctions ci-dessus. La relecture a comparé les scores sur les deux commits. Aucune modification du code d’import dans D-65.
