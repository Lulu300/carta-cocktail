---
id: C-81
title: "Expliquer l’arrêt par limite CPU avant le débordement de pile dans la sandbox et Code Mode"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [D-54]
touches: [backend/src/mcp/codeMode.test.ts, backend/src/mcp/sandbox.test.ts]
sources: []
branch:
pr:
---

## Contexte

Deux tests construisent une chaîne de 100 000 objets imbriqués puis la renvoient. Le quatrième cas du groupe « runInSandbox › stack » dans `src/mcp/sandbox.test.ts` vérifie directement le motif d’arrêt et le message. Dans `src/mcp/codeMode.test.ts`, le test « should stop a recursion too deep, and keep serving » vérifie le message transmis par Code Mode puis la réponse à une seconde requête.

## Problème constaté

La limite CPU standard de 1 000 ms peut arrêter le calcul avant le débordement de pile attendu. À la ligne 239 de `sandbox.test.ts`, le résultat contient alors `reason: 'cpuTime'` au lieu de `reason: 'thrown'` avec un message contenant `stack overflow`. À la ligne 349 de `codeMode.test.ts`, le message d’arrêt CPU interrompt le test avant la seconde requête.

Les deux observations portent sur la même construction d’objets. Il reste à vérifier si le mécanisme de l’échec est commun. C-80 traite séparément des rappels de promesses et de l’écart entre `wallTime` et `cpuTime`.

## Ce qu'il faut faire

Comparer les deux chemins d’exécution et déterminer pour chacun si l’écart tient au scénario de test ou à l’exécution elle-même. Stabiliser les tests qui dépendent de la charge ou de l’ordre des cas. Consigner séparément tout défaut du serveur avant de le corriger.

## Critères d'acceptation

- [ ] Les conditions de reproduction et la cause de chaque écart sont documentées. Les mesures permettent de conclure si les deux échecs ont le même mécanisme.
- [ ] Le test direct vérifie `reason: 'thrown'` et le message de débordement de pile. Code Mode signale ce débordement puis répond à la requête suivante.
- [ ] La limite CPU reste vérifiée séparément et les protections du serveur sont conservées.

## Tests à ajouter ou adapter

Pour chaque scénario, comparer le cas seul, le fichier complet et la suite avec couverture. Relever le motif d’arrêt, le message, la durée du test, la version de Node, la priorité et la charge de la machine, puis comparer avec la CI. Distinguer la durée totale du test du temps de calcul décompté par la sandbox.

## Points d'attention

Conserver les protections et les assertions. Éviter les relances automatiques qui masqueraient le premier échec.

## Journal

- 2026-12-13 — [PR #348](https://github.com/Lulu300/carta-cocktail/pull/348), commit `9f64c2b`, macOS arm64, Node 26.13.1. Avec `taskpolicy -c utility` et la vérification complète, 2 284 tests backend sur 2 285 ont réussi. Le test a duré 1 827 ms et renvoyé « The code computed for too long » au lieu de « InternalError: stack overflow ». Le cas des promesses de C-80 a réussi en 333 ms. La CI du même commit est passée.
- 2026-12-13 · [PR #354](https://github.com/Lulu300/carta-cocktail/pull/354), commit `bc1e801`, macOS arm64, Node 26.13.1, priorité normale et `CI=true`. Au troisième `--full`, la suite backend a réussi 2 308 tests sur 2 309 en 231,10 s. Seul le quatrième cas « stack » de `src/mcp/sandbox.test.ts:239` a échoué, avec `cpuTime` en 1 089 ms et une charge moyenne sur une minute de 46. L’étape frontend prévue avec un seul processus n’a pas été atteinte. Ce cas avait réussi lors du ciblage et des deux premiers essais complets sur ce commit. Le fichier `src/index.test.ts` de C-82 est repassé. Avec `CI=true` et `--reporter=verbose`, le cas seul a réussi en 440 ms à charge 49, puis les 33 tests du fichier ont réussi à charge 44, dont ce cas en 407 ms.
- 2026-12-13 · PR #354, même commit `bc1e801` et même environnement. Au quatrième `--full`, seul `src/mcp/codeMode.test.ts:349` a échoué, avec un arrêt CPU en 1 171 ms. Avec `CI=true`, le cas a réussi seul en 868 ms, puis en 525 ms dans le fichier complet dont les 34 tests ont réussi.
