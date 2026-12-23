---
id: D-71
title: "Imposer l’isolation des navigateurs Playwright dans verify"
phase: D
lane: ci
criticite: basse
effort: S
status: done
owner: agent
depends_on: [D-67]
touches: [scripts/workflow/verify.mjs, scripts/workflow/workflow.test.mjs, scripts/workflow/README.md, docs/plan/tasks/D-73-qemu-cpu-target-arch.md]
sources: []
branch: chore/D-71-verify-browser-isolation
pr: 392
---

## Contexte

D-67 a documenté l’installation manuelle des navigateurs dans le worktree avec `PLAYWRIGHT_BROWSERS_PATH=0` et `PLAYWRIGHT_SKIP_BROWSER_GC=1`.

## Problème constaté

`scripts/workflow/verify.mjs` ne fixe `PLAYWRIGHT_BROWSERS_PATH=0` que si la variable est absente, et ne fixe pas `PLAYWRIGHT_SKIP_BROWSER_GC`. Lancé depuis un shell qui désigne un cache partagé, `verify` y installe Chromium, et Playwright peut y retirer les révisions qu’il juge inutilisées.

## Ce qu'il faut faire

1. Décider si `verify` doit imposer les deux variables ou respecter un emplacement choisi par l’appelant, puis appliquer la règle retenue à l’installation et au lancement.
2. Vérifier que la CI, qui installe les navigateurs avec ses propres étapes, n’est pas affectée.

## Critères d'acceptation

- [x] Avec une variable héritée désignant un cache tiers, `verify` ne retire aucun navigateur de ce cache.
- [x] La règle est documentée et couverte par un test hors ligne.

## Tests à ajouter ou adapter

Dans `scripts/workflow/workflow.test.mjs`, contrôler l’environnement transmis aux commandes avec et sans variables héritées, sans toucher au cache réel.

## Points d'attention

Ne modifier ni vider le cache global pendant les essais.

## Journal

- 2026-12-22 : tâche créée dans la PR de D-67, à la demande du coordinateur.
- 2026-12-22 · Règle retenue : `verify` impose `PLAYWRIGHT_BROWSERS_PATH=0` et `PLAYWRIGHT_SKIP_BROWSER_GC=1` à toutes ses commandes, même si l’appelant a choisi un autre emplacement. La règle de la machine partagée et D-67 le justifient. Les workflows CI n’appellent pas `verify` et ne changent pas.
- 2026-12-22 · Extension de `touches` à la fiche [D-73](D-73-qemu-cpu-target-arch.md), à la demande du coordinateur : limite des prérequis locaux de `verify --full` sur un poste arm64. Seule la fiche est ajoutée.
- 2026-12-22 · PR #392 ouverte en brouillon après la phase légère (tests hors ligne). Restent l’intégration de la dernière base et la validation complète.
- 2026-12-23 · Relecture intermédiaire de `74aa97fd` : approuvée sur le fond. Conséquence de la règle : une copie privée des navigateurs désignée par `PLAYWRIGHT_BROWSERS_PATH`, comme celle de C-74 lors d’un échec du téléchargement du navigateur, n’est plus prise en compte par `verify`.
- 2026-12-23 · Limites du témoin lancé avec le `verify.mjs` de la base : l’arbre était modifié par ce remplacement temporaire, et le test s’est arrêté au premier cas en échec (mode ciblé, variables héritées). Les autres cas n’ont pas été exécutés sur la base.
- 2026-12-23 · Format vérifié avec `prettier --check` sur `scripts/workflow/verify.mjs`, `workflow.test.mjs` et `README.md`. Aucun paquet n’est modifié.
- 2026-12-23 · `develop` (`1d8f4458`) intégré par le commit de fusion `63ec0a7c`. `verify --targeted` réussi sur ce commit : tests de scripts, lanceur et plan, sans test ignoré. Les deux critères sont remplis. La validation complète de la tête finale est consignée dans la PR #392.
