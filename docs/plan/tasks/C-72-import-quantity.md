---
id: C-72
title: "Empêcher la confirmation de quantités négatives dans une recette"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [C-71]
touches: [backend/src/routes/cocktails.ts, backend/src/validation/cocktailImport.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/services/cocktail/importReferences.ts, frontend/src/components/import/, backend/src/i18n/, frontend/src/i18n/locales/admin/, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, backend/src/mcp/__snapshots__/tools.json]
sources: ["11-fiabilite.md §Q4"]
branch: fix/C-72-import-quantity
pr: 367
---

## Contexte

Des fichiers historiques peuvent contenir des mesures que le formulaire actuel ne sait plus enregistrer.

## Problème constaté

La confirmation a accepté une quantité de −1. Une édition complète de cette recette a ensuite échoué sans changement des lignes.

## Ce qu'il faut faire

Laisser la lecture des anciens fichiers possible. Repérer la ligne à corriger et empêcher sa confirmation tant que la quantité est négative. Appliquer le contrôle côté serveur même si l’aperçu est omis.

## Critères d'acceptation

- [x] Une valeur négative est identifiée à l’aperçu et ne peut pas être écrite.
- [x] Une correction positive permet import puis édition. Le traitement historique de zéro est conservé.

## Tests à ajouter ou adapter

Tester −1, zéro et une fraction positive. Vérifier les lignes persistées et l’absence de création d’entités lors du refus.

## Points d'attention

Conserver les décisions de C-21 et les formats historiques. Éviter de durcir indistinctement tous les champs.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-22 — PR [#367](https://github.com/Lulu300/carta-cocktail/pull/367). Le fichier v1 reste lisible. L’aperçu liste les lignes négatives et l’assistant demande pour chacune une quantité nulle ou positive, envoyée à la confirmation sans modifier le fichier. La confirmation refuse toute quantité négative avant d’ouvrir la transaction, avec une erreur traduite et le chemin de chaque ligne, même sans aperçu. Zéro reste accepté (C-21).
- 2026-12-22 — Extension à `backend/src/mcp/__snapshots__/tools.json` : la sortie de l’outil d’aperçu gagne `negativeQuantities`. Types régénérés depuis les schémas.
- 2026-12-22 — Tests ciblés : 421 backend et 618 frontend passent, avec lint, format et types. Les vérifications `--targeted` et `--full` attendent le signal du coordinateur après intégration de la nouvelle base ; leurs résultats seront consignés dans la PR.
- 2026-12-22 — Intégration de `develop` (9b5d014, avec D-60) par commit de fusion. Parcours Chromium temporaire sur pile jetable et données synthétiques : la ligne 2 à -1 est repérée, l’import reste bloqué à -1, puis 0,5 est importé avec le zéro conservé et la recette s’enregistre par le formulaire. Une confirmation directe est refusée en français sans changer les nombres de cocktails, ingrédients, unités, catégories et bouteilles. L’aperçu API et l’outil MCP renvoient `negativeQuantities`. Le spec temporaire n’est pas versionné.
- 2026-12-22 — Ce parcours a montré l’avis « toutes les dépendances sont résolues » au-dessus d’un bouton désactivé. Il est désormais masqué tant qu’une quantité reste à corriger. `verify.mjs C-72 --targeted` passe sur 993fd44 ; le résultat de `--full` sur le commit final est consigné dans la PR.
- Notes de version : importer une recette qui contient une quantité négative demande désormais de la corriger ; les clients de l’API ou de MCP qui en envoient reçoivent un 400. Aucune action requise, pas de `breaking: true`.
