---
id: C-81
title: "Expliquer l’arrêt par limite CPU du test de récursion dans Code Mode"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [D-54]
touches: [backend/src/mcp/codeMode.test.ts]
sources: []
branch:
pr:
---

## Contexte

Dans `src/mcp/codeMode.test.ts`, le test « should stop a recursion too deep, and keep serving » attend un débordement de pile puis vérifie que le serveur répond encore.

## Problème constaté

À la ligne 349, une exécution locale a atteint la limite CPU avant de signaler le débordement de pile. La suite a donc interrompu ce test avant la seconde requête. Le cas de C-80 porte sur une autre opération et deux autres motifs d’arrêt.

## Ce qu'il faut faire

Déterminer les conditions de l’écart et vérifier si la cause tient au scénario de test ou à l’exécution elle-même. Si le test dépend de la charge ou de l’ordre des cas, le stabiliser. Consigner séparément tout défaut du serveur avant de le corriger.

## Critères d'acceptation

- [ ] Les conditions de reproduction et la cause de la différence sont documentées.
- [ ] Le test vérifie le débordement de pile et la réponse à la requête suivante. La limite CPU reste vérifiée séparément.

## Tests à ajouter ou adapter

Comparer le test seul, le fichier complet et la suite avec couverture. Relever les durées, la version de Node et la charge de la machine, puis comparer avec la CI.

## Points d'attention

Conserver les protections et les assertions. Éviter les relances automatiques qui masqueraient le premier échec.

## Journal

- 2026-12-13 — [PR #348](https://github.com/Lulu300/carta-cocktail/pull/348), commit `9f64c2b`, macOS arm64, Node 26.13.1. Avec `taskpolicy -c utility` et la vérification complète, 2 284 tests backend sur 2 285 ont réussi. Le test a duré 1 827 ms et renvoyé « The code computed for too long » au lieu de « InternalError: stack overflow ». Le cas des promesses de C-80 a réussi en 333 ms. La CI du même commit est passée.
