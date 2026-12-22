---
id: C-86
title: "Réimporter une recette exportée dont une bouteille préférée a changé de catégorie"
phase: C
lane: backend
criticite: moyenne
effort: M
status: blocked
owner: mixed
depends_on: [C-71, C-75]
touches: [backend/src/services/cocktail/importReferences.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/i18n/, frontend/src/components/import/, e2e/tests/recipe-import.spec.ts]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [C-75](C-75-reclassified-preferred-bottle.md). Une préférée déplacée garde son lien avec la ligne de recette. L’export admin écrit cette préférée avec sa catégorie actuelle.

## Problème constaté

Reproduit par les routes sur `319d2030` et sur la tête de C-75 (`ce4a6144`), avec le même résultat.

1. Créer une recette avec une ligne de catégorie Rum qui préfère Havana, une bouteille de Rum. Son export passe l’aperçu.
2. Déplacer Havana vers Whisky par `PUT /api/bottles/:id`.
3. Exporter la recette. La réponse est 200. La ligne porte `sourceName: "Rum"` et `preferredBottles: [{ "name": "Havana", "categoryName": "Whisky" }]`.
4. Envoyer ce fichier à l’aperçu. La réponse est 400 `importBottleCategory`, sans `details`.

Le refus vient de `addPreferredBottles` dans `importReferences.ts`, pendant la collecte des références et avant toute recherche en base. La confirmation passe par la même collecte. Elle refuse aussi le fichier quand l’administrateur choisit d’ignorer cette préférée. Aucune recette n’est créée. Sans cette préférence, le même fichier passe l’aperçu.

C’est une régression depuis la version 1.23.0, qui accepte ce fichier à l’aperçu et à la confirmation. Le contrôle a été ajouté par C-71 (`4bc79884`), après cette version. Il n’est pas encore publié.

## Décision à soumettre au propriétaire à son retour

Aucune décision n’est prise. La réponse est attendue avant la prochaine publication.

C-71 refuse volontairement une préférence qui contredit sa ligne. Faut-il permettre à l’administrateur de résoudre cette contradiction à l’aperçu ?

Recommandation : oui, par un choix explicite pour l’occurrence concernée. L’administrateur ignore la préférence ou choisit une bouteille de la catégorie de la ligne. Une correction limitée à l’export ne rendrait pas lisibles les fichiers déjà produits.

## Ce qu'il faut faire

À appliquer si la recommandation est retenue.

1. Signaler à l’aperçu la ligne et la préférée en cause, au lieu de refuser le fichier entier.
2. Exiger un choix explicite et le revérifier à la confirmation, dans la transaction.
3. Garder la lecture et l’écriture du format v1 telles quelles.

## Critères d'acceptation

- [ ] Le fichier de la reproduction peut être importé après un choix explicite. Le reste de la recette est conservé.
- [ ] Sans choix explicite, la confirmation est refusée en nommant la ligne et la bouteille, et rien n’est écrit.
- [ ] Aucune préférence importée ne désigne une bouteille hors de la catégorie de sa ligne.
- [ ] Les fichiers v1 sans contradiction gardent le même résultat.

## Tests à ajouter ou adapter

Tester par les routes l’enchaînement déplacement, export, aperçu et confirmation, avec les deux choix et sans choix. Ajouter plusieurs préférées dont une seule déplacée, un homonyme dans la catégorie de la ligne et une base où la bouteille n’existe pas. Adapter le test « rejects a preference that contradicts its category line before matching ». Compter les lignes en base après chaque refus.

## Points d'attention

- Ne retirer aucune préférence sans choix, à l’export comme à l’import.
- Ne pas contourner C-71. Les homonymes, les doublons et les contrôles de la confirmation restent stricts. Un homonyme de la catégorie n’est pas retenu d’office.
- Ne pas contourner C-75. Une nouvelle préférence hors catégorie reste refusée à l’enregistrement.
- [C-83](C-83-recipe-import-bottle-resolution.md) modifie les mêmes fichiers sans changer le comportement. [C-84](C-84-export-legacy-values.md) traite d’autres valeurs refusées. Coordonner l’ordre des trois fiches.
- L’assistant d’import, l’import par lot et l’export ZIP n’ont pas été essayés.

## Journal

- 2026-12-22 — Créée pendant C-75 à partir d’essais par les routes sur 1.23.0, `319d2030` et `ce4a6144`. Décision à soumettre au propriétaire à son retour, avant la prochaine publication : autoriser la résolution explicite d’une préférence qui contredit sa ligne ? Reprise après sa réponse, avec `status: todo` et `owner: agent`.
