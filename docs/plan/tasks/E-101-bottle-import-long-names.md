---
id: E-101
title: "Garder un nom sans espace dans la largeur des cartes de l’import de bouteilles"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-89]
touches: [frontend/src/components/import/BottleImportCategoryStep.tsx, frontend/src/components/import/BottleImportRowsStep.tsx, frontend/src/components/import/ImportBottlesWizard.test.tsx]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant le contrôle navigateur de [C-89](C-89-bottle-import-category-languages.md). C-89 traite les avis de l’étape « Vérifier les lignes ». Cette fiche ne traite que les cartes des catégories et des bouteilles, sous ces avis. [E-78](E-78-long-public-title.md) a traité le même sujet pour un nom de carte sur les pages publiques.

## Problème constaté

**Mesuré dans Chromium 159** sur `e7f5fecaccdca4171624ffe02610375bfbf874cc`, avec une catégorie dont le nom a 80 caractères sans espace et une bouteille qui reprend ce nom. La zone défilante de l’étape contient plus large qu’elle :

| Écran | Largeur visible | Dépassement en anglais | Dépassement en français |
| --- | --- | --- | --- |
| 375 × 812 | 293 px | 382 et 391 px | 377 et 378 px |
| 1280 × 720 | 622 px | 50 et 65 px | 52 et 64 px |

Les deux valeurs correspondent au fichier avec quatre lignes en erreur, puis au fichier sans erreur. L’avis des traductions illisibles ne dépasse pas, et le document garde la largeur de l’écran : le dépassement reste dans la fenêtre.

**Cause supposée, lue dans le code et non isolée par une mesure.** Le nom de `BottleImportCategoryStep` et celui de `BottleImportRowsStep` sont dans un élément `flex-1` qui ne peut ni rétrécir ni couper un mot. `ImportEntityRow`, pour les recettes, a `min-w-0 wrap-anywhere` à cette place.

**Non essayé.** Aucune mesure sur `develop` ni sur une version publiée : la date d’apparition n’est pas connue. L’effet pour l’utilisateur n’a pas été observé : pastille « À créer » ou contenance hors de vue, défilement au doigt.

## Ce qu'il faut faire

1. Isoler dans un navigateur les éléments qui dépassent, sur `develop` au moment de la tâche.
2. Laisser le nom se replier dans sa carte, comme dans l’import de recettes, sans le tronquer.
3. Vérifier le reste des cartes avec le même nom : champ, listes de choix et boutons.

## Critères d'acceptation

- [ ] À 375 et 1280 px, en français et en anglais, un nom de 80 caractères sans espace ne fait plus dépasser la zone défilante.
- [ ] Le nom est affiché en entier.
- [ ] La pastille d’état, la contenance et les boutons restent visibles sans défilement horizontal.
- [ ] Les cartes avec un nom court ne changent pas.

## Tests à ajouter ou adapter

Ajouter le nom long aux tests de l’assistant. jsdom ne calcule pas la mise en page : mesurer aussi la zone défilante dans un navigateur, avant et après.

## Points d'attention

- Ne pas masquer le dépassement (`overflow-hidden`) : il cacherait le contenu.
- [E-87](E-87-wizard-step-focus.md) modifie le même fichier de tests. Coordonner l’ordre des deux fiches.

## Journal

- 2026-12-23 — Créée pendant C-89 (PR #408), identifiant réservé par le coordinateur. Mesures reprises du contrôle navigateur de C-89, gardées hors dépôt. Aucune sonde propre à cette fiche.
