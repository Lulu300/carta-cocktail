---
id: C-119
title: "Borner les erreurs de validation de la confirmation d’import de recettes"
phase: C
lane: backend
criticite: basse
effort: S
status: review
owner: agent
depends_on: [C-105]
touches: [backend/src/routes/cocktails.ts, backend/src/routes/cocktails.test.ts]
sources: []
branch: fix/C-119-recipe-import-confirm-diagnostics
pr:
---

## Contexte

[C-105](C-105-filtered-bottle-export.md) a ajouté l’option `maxIssues` à `validate()`. [C-112](C-112-import-confirm-bounded-diagnostics.md) l’utilise pour la confirmation d’import de bouteilles.

## Problème constaté

Dans [cocktails.ts](../../../backend/src/routes/cocktails.ts), `POST /api/cocktails/import/confirm` appelle `validate(importConfirmSchemas)` sans borne sur les détails de validation. Le schéma [ImportConfirm](../../../backend/src/validation/cocktailImport.ts) comprend la recette et les choix de l’administrateur. Ce constat vient uniquement de la lecture du code. Aucun comportement en exécution n’a été mesuré.

## Ce qu'il faut faire

Vérifier sur quelques cas synthétiques le format attendu par l’assistant, puis utiliser `maxIssues` pour garder les premières erreurs de validation dans l’ordre.

## Critères d'acceptation

- [x] Une confirmation invalide reçoit un 400 traduit avec les premiers détails, tous si leur nombre reste sous la borne, sans écriture.
- [x] Les choix valides et les erreurs métier gardent leur traitement.

## Tests à ajouter ou adapter

Comparer les chemins et l’état enregistré de part et d’autre de la borne, en français et en anglais. Vérifier aussi une confirmation valide.

## Points d'attention

Conserver les limites métier et les réponses du service. Quelques dizaines d’erreurs suffisent. Aucun essai de charge.

## Journal

- 2026-12-27 — Fiche ouverte à la lecture de la configuration pendant C-112. Aucun essai ni changement de la route des recettes dans C-112.

### 2026-12-27 · Relecture locale

L’assistant envoie `recipe` et `resolutions`. Il affiche le message du serveur et traduit les détails qu’il reconnaît par `path` et `code`, dans l’ordre et sans doublons. La confirmation seule passe `maxIssues: 20` à `validate()`, comme pour les bouteilles. Le schéma vérifie toujours le corps entier avant l’appel au service.

Sur SQLite de test, les mêmes cas en français et en anglais renvoient 19, 20 et 21 détails avant correction (`d034076b`), puis 19, 20 et 20 (`9c70ce44`). Seuls les deux tests à 21 erreurs échouaient. Le 400 traduit garde les premiers chemins de la recette et des choix, avec leur code et leur message. Cocktails, ingrédients et unités restent identiques. Un choix invalide après 20 choix valides suffit encore à refuser l’import.

Avant et après, le service signale les 21 quantités négatives. Une fois corrigées, les 21 lignes sont enregistrées avec les ingrédients choisis et l’unité existante (201). Les 24 tests ciblés passent après correction, ainsi que les 119 tests de validation, de contrats, de types générés et d’OpenAPI. Aucun changement de schéma, de limite métier ni d’autre route.
