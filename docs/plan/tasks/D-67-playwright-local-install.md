---
id: D-67
title: "Isoler les installations manuelles de Chromium par worktree"
phase: D
lane: ci
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: []
touches: [scripts/test-stack/README.md, docs/agents/frontend.md, scripts/test-stack/test/, docs/plan/tasks/D-71-verify-browser-isolation.md]
sources: []
branch: chore/D-67-playwright-local-install
pr: 375
---

## Contexte

Les sessions de développement partagent la machine. La commande de vérification installe Chromium dans le worktree. Les instructions manuelles du lanceur indiquent `npx playwright install chromium` sans préciser l’emplacement des navigateurs.

## Problème constaté

Pendant C-70, l’installation manuelle de Chromium 1255 a retiré automatiquement du cache partagé la révision 1254, marquée inutilisée. Le coordinateur a rétabli et vérifié la révision 1254.

## Ce qu'il faut faire

1. Aligner les instructions manuelles d’installation et d’exécution sur l’isolation de `verify`. Conserver le même emplacement local pour Playwright dans les deux étapes.
2. Prévenir la collecte automatique des navigateurs des autres sessions et vérifier les exemples documentés.

## Critères d'acceptation

- [x] L’installation et le lancement manuels utilisent le navigateur du worktree.
- [x] Deux installations dans des worktrees distincts restent utilisables indépendamment, sans intervention dans le cache partagé.

## Tests à ajouter ou adapter

Vérifier le chemin du navigateur lors de l’installation et du lancement dans deux copies jetables. Simuler un cache tiers dans un répertoire temporaire, vérifier qu’il reste intact et couvrir les instructions documentées.

## Points d'attention

Ne modifier ni vider le cache global. Maintenir l’usage du lanceur isolé pour les parcours.

## Journal

- 2026-12-13 · Incident observé pendant C-70 et consigné avec D-61. Révision 1254 rétablie et vérifiée par le coordinateur.
- 2026-12-22 · Les deux guides exportent `PLAYWRIGHT_BROWSERS_PATH=0` et `PLAYWRIGHT_SKIP_BROWSER_GC=1` avant l’installation et le lancement. `scripts/test-stack/test/browsers.test.mjs` rejoue leurs blocs sur deux copies avec un faux cache tiers, sans réseau ni suppression, et vérifie que chaque régression (variable, `cd e2e` ou `npm ci` omis) est détectée.
- 2026-12-22 · Essais réels dans deux copies jetables, avec un shell pointant sur un faux cache : installation et parcours Chromium (35/35 dans chaque copie) puis WebKit (matrice française), relance de la première copie après l’installation de la seconde. Chaque exécutable résolu est sous `e2e/node_modules` de sa copie et le faux cache est resté intact. Le cache réel n’a pas été utilisé.
- 2026-12-22 · Extension de `touches` à la fiche D-71, à la demande du coordinateur : `verify` respecte un `PLAYWRIGHT_BROWSERS_PATH` hérité et ne fixe pas `PLAYWRIGHT_SKIP_BROWSER_GC`. `verify` n’est pas modifié ici.
