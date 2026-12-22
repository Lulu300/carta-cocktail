---
id: D-71
title: "Imposer l’isolation des navigateurs Playwright dans verify"
phase: D
lane: ci
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [D-67]
touches: [scripts/workflow/verify.mjs, scripts/workflow/workflow.test.mjs, scripts/workflow/README.md]
sources: []
branch:
pr:
---

## Contexte

D-67 a documenté l’installation manuelle des navigateurs dans le worktree avec `PLAYWRIGHT_BROWSERS_PATH=0` et `PLAYWRIGHT_SKIP_BROWSER_GC=1`.

## Problème constaté

`scripts/workflow/verify.mjs` ne fixe `PLAYWRIGHT_BROWSERS_PATH=0` que si la variable est absente, et ne fixe pas `PLAYWRIGHT_SKIP_BROWSER_GC`. Lancé depuis un shell qui désigne un cache partagé, `verify` y installe Chromium, et Playwright peut y retirer les révisions qu’il juge inutilisées.

## Ce qu'il faut faire

1. Décider si `verify` doit imposer les deux variables ou respecter un emplacement choisi par l’appelant, puis appliquer la règle retenue à l’installation et au lancement.
2. Vérifier que la CI, qui installe les navigateurs avec ses propres étapes, n’est pas affectée.

## Critères d'acceptation

- [ ] Avec une variable héritée désignant un cache tiers, `verify` ne retire aucun navigateur de ce cache.
- [ ] La règle est documentée et couverte par un test hors ligne.

## Tests à ajouter ou adapter

Dans `scripts/workflow/workflow.test.mjs`, contrôler l’environnement transmis aux commandes avec et sans variables héritées, sans toucher au cache réel.

## Points d'attention

Ne modifier ni vider le cache global pendant les essais.

## Journal

- 2026-12-22 : tâche créée dans la PR de D-67, à la demande du coordinateur.
