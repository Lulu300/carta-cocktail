---
id: D-67
title: "Isoler les installations manuelles de Chromium par worktree"
phase: D
lane: ci
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: []
touches: [scripts/test-stack/README.md, docs/agents/frontend.md, scripts/test-stack/test/]
sources: []
branch:
pr:
---

## Contexte

Les sessions de développement partagent la machine. La commande de vérification installe Chromium dans le worktree. Les instructions manuelles du lanceur indiquent `npx playwright install chromium` sans préciser l’emplacement des navigateurs.

## Problème constaté

Pendant C-70, l’installation manuelle de Chromium 1255 a retiré automatiquement du cache partagé la révision 1254, marquée inutilisée. Le coordinateur a rétabli et vérifié la révision 1254.

## Ce qu'il faut faire

1. Aligner les instructions manuelles d’installation et d’exécution sur l’isolation de `verify`. Conserver le même emplacement local pour Playwright dans les deux étapes.
2. Prévenir la collecte automatique des navigateurs des autres sessions et vérifier les exemples documentés.

## Critères d'acceptation

- [ ] L’installation et le lancement manuels utilisent le navigateur du worktree.
- [ ] Deux installations dans des worktrees distincts restent utilisables indépendamment, sans intervention dans le cache partagé.

## Tests à ajouter ou adapter

Vérifier le chemin du navigateur lors de l’installation et du lancement dans deux copies jetables. Simuler un cache tiers dans un répertoire temporaire, vérifier qu’il reste intact et couvrir les instructions documentées.

## Points d'attention

Ne modifier ni vider le cache global. Maintenir l’usage du lanceur isolé pour les parcours.

## Journal

- 2026-12-13 · Incident observé pendant C-70 et consigné avec D-61. Révision 1254 rétablie et vérifiée par le coordinateur.
