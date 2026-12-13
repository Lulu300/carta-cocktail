---
id: C-80
title: "Expliquer le résultat variable du test de temps CPU des promesses"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [D-54]
touches: [backend/src/mcp/sandbox.test.ts]
sources: []
branch:
pr:
---

## Contexte

Le test des rappels de promesses dans `src/mcp/sandbox.test.ts` vérifie à la fois la cause de l’arrêt et la réactivité du serveur.

## Problème constaté

Sur macOS arm64 avec Node 26.13.1, le test « endless promise callbacks » a parfois renvoyé `wallTime` au lieu de `cpuTime` à la ligne 161. Le même commit a aussi donné le résultat attendu.

## Ce qu'il faut faire

Déterminer pourquoi la cause d’arrêt change et distinguer un défaut du test d’un défaut d’exécution. Si le test dépend de la machine ou de l’ordre des cas, le stabiliser. Si l’exécution elle-même est en cause, ouvrir une fiche dédiée avant de modifier le serveur.

## Critères d'acceptation

- [ ] Les conditions de reproduction et la cause de l’écart sont documentées.
- [ ] Le contrôle distingue toujours les deux motifs d’arrêt et vérifie la réactivité du serveur.

## Tests à ajouter ou adapter

Comparer le cas seul, le fichier entier et la suite avec couverture, en relevant les durées et la version de Node. Vérifier également les résultats en CI.

## Points d'attention

Conserver les protections et les assertions. Éviter les relances automatiques qui masqueraient le résultat initial.

## Journal

- 2026-12-13 · Observé pendant D-53 sur `e5310e9`. Échec avec `npm run test:coverage` (2 284 sur 2 285), puis avec `npm test -- src/mcp/sandbox.test.ts` (32 sur 33). Le cas filtré a ensuite réussi en 360 ms, puis le fichier complet a réussi ses 33 tests avec `CI=true`. La CI Linux de `4b28e5c` avait réussi ses 2 285 tests.
- 2026-12-13 · Même échec local avec `CI=true` sur `d6a37df`, 2 284 tests réussis sur 2 285. Les 2 285 sont passés en CI et dans un nouvel essai local avec la priorité macOS `taskpolicy -c utility` (328 ms pour le cas observé). Cette différence de conditions ne suffit pas à établir la cause.
