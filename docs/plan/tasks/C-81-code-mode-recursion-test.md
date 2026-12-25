---
id: C-81
title: "Expliquer l’arrêt par limite CPU avant le débordement de pile dans la sandbox et Code Mode"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [D-54]
touches: [backend/src/mcp/codeMode.test.ts, backend/src/mcp/sandbox.test.ts]
sources: []
branch: fix/C-81-code-mode-recursion-test
pr: https://github.com/Lulu300/carta-cocktail/pull/378
---

## Contexte

Deux tests construisent une chaîne de 100 000 objets imbriqués puis la renvoient. Le quatrième cas du groupe « runInSandbox › stack » dans `src/mcp/sandbox.test.ts` vérifie directement le motif d’arrêt et le message. Dans `src/mcp/codeMode.test.ts`, le test « should stop a recursion too deep, and keep serving » vérifie le message transmis par Code Mode puis la réponse à une seconde requête.

## Problème constaté

La limite CPU standard de 1 000 ms peut arrêter le calcul avant le débordement de pile attendu. À la ligne 239 de `sandbox.test.ts`, le résultat contient alors `reason: 'cpuTime'` au lieu de `reason: 'thrown'` avec un message contenant `stack overflow`. À la ligne 349 de `codeMode.test.ts`, le message d’arrêt CPU interrompt le test avant la seconde requête.

Les deux observations portent sur la même construction d’objets. Il reste à vérifier si le mécanisme de l’échec est commun. C-80 traite séparément des rappels de promesses et de l’écart entre `wallTime` et `cpuTime`.

## Ce qu'il faut faire

Comparer les deux chemins d’exécution et déterminer pour chacun si l’écart tient au scénario de test ou à l’exécution elle-même. Stabiliser les tests qui dépendent de la charge ou de l’ordre des cas. Consigner séparément tout défaut du serveur avant de le corriger.

## Critères d'acceptation

- [x] Les conditions de reproduction et la cause de chaque écart sont documentées. Les mesures permettent de conclure si les deux échecs ont le même mécanisme.
- [x] Le test direct vérifie `reason: 'thrown'` et le message de débordement de pile. Code Mode signale ce débordement puis répond à la requête suivante.
- [x] La limite CPU reste vérifiée séparément et les protections du serveur sont conservées.

## Tests à ajouter ou adapter

Pour chaque scénario, comparer le cas seul, le fichier complet et la suite avec couverture. Relever le motif d’arrêt, le message, la durée du test, la version de Node, la priorité et la charge de la machine, puis comparer avec la CI. Distinguer la durée totale du test du temps de calcul décompté par la sandbox.

## Points d'attention

Conserver les protections et les assertions. Éviter les relances automatiques qui masqueraient le premier échec.

## Journal

- 2026-12-13 — [PR #348](https://github.com/Lulu300/carta-cocktail/pull/348), commit `9f64c2b`, macOS arm64, Node 26.13.1. Avec `taskpolicy -c utility` et la vérification complète, 2 284 tests backend sur 2 285 ont réussi. Le test a duré 1 827 ms et renvoyé « The code computed for too long » au lieu de « InternalError: stack overflow ». Le cas des promesses de C-80 a réussi en 333 ms. La CI du même commit est passée.
- 2026-12-13 · [PR #354](https://github.com/Lulu300/carta-cocktail/pull/354), commit `bc1e801`, macOS arm64, Node 26.13.1, priorité normale et `CI=true`. Au troisième `--full`, la suite backend a réussi 2 308 tests sur 2 309 en 231,10 s. Seul le quatrième cas « stack » de `src/mcp/sandbox.test.ts:239` a échoué, avec `cpuTime` en 1 089 ms et une charge moyenne sur une minute de 46. L’étape frontend prévue avec un seul processus n’a pas été atteinte. Ce cas avait réussi lors du ciblage et des deux premiers essais complets sur ce commit. Le fichier `src/index.test.ts` de C-82 est repassé. Avec `CI=true` et `--reporter=verbose`, le cas seul a réussi en 440 ms à charge 49, puis les 33 tests du fichier ont réussi à charge 44, dont ce cas en 407 ms.
- 2026-12-13 · PR #354, même commit `bc1e801` et même environnement. Au quatrième `--full`, seul `src/mcp/codeMode.test.ts:349` a échoué, avec un arrêt CPU en 1 171 ms. Avec `CI=true`, le cas a réussi seul en 868 ms, puis en 525 ms dans le fichier complet dont les 34 tests ont réussi.
- 2026-12-22 · Cause établie sur `4dfbff6`, Apple M5 Pro, macOS arm64, Node 26.13.1. L’écart tient au scénario des tests, et le même mécanisme explique les deux échecs (preuves et inférence détaillées plus bas). `cpuTimeMs` compte le temps écoulé entre `ready` et `idle` ou `done`, instanciation de QuickJS comprise, et non le temps processeur. La chaîne consomme environ 200 ms de processeur, que la charge ou une priorité basse étirent au-delà de 1 000 ms. Code Mode ajoute seulement le transport MCP et la traduction du motif.
- 2026-12-22 · Le coût vient de la sérialisation. Une exécution triviale prend 16 ms de processeur, la chaîne 203 ms. Le code mesure 17 à 67 ms écoulées pour construire les 100 000 objets et 247 à 570 ms pour `JSON.stringify` (Node 26.15.0, quatre essais, charge 63 à 71). La sérialisation de 1 000, 2 000, 4 000 et 8 000 niveaux prend environ 4, 12, 45 et 155 ms, et la pile déborde entre 8 000 et 9 000 niveaux. Cette croissance quadratique concorde avec les sources de QuickJS, où `js_array_includes` cherche un cycle parmi tous les parents à chaque niveau. Raccourcir la chaîne ne suffirait donc pas.
- 2026-12-22 · Anciens tests à priorité normale. Cas seul, 969 ms en direct et 610 ms par Code Mode (charge 102 à 103). Fichier entier, 289 et 633 ms (97 à 105). Suite avec couverture, 315 et 982 ms (charge de 110 au départ à 134 à la fin). Ces cas ont tous réussi, l’échec de décembre n’a donc pas été reproduit dans les tests eux-mêmes. La suite a réussi 2 349 tests sur 2 350, le seul échec étant celui de C-82 (`src/index.test.ts`, code 143). [CI Linux](https://github.com/Lulu300/carta-cocktail/actions/runs/51043745583) de la base sous Node 26.15.0, 347 et 464 ms.
- 2026-12-22 · Sondes hors Vitest. Le motif `cpuTime` est reproduit en appelant `runInSandbox` avec `taskpolicy -c utility` et la limite standard. L’ancienne chaîne donne `cpuTime` huit fois sur huit (charge 119 à 195), puis cinq sur cinq dans la comparaison alternée. Avec une limite abaissée à 100 ou 150 ms, elle donne toujours `cpuTime`, même à priorité normale.
- 2026-12-22 · À priorité normale, charge 191 à 197, une sonde sans limite CPU a mesuré la chaîne avec des piles de worker de 2 et 4 Mo, deux essais chacune. Les quatre débordements sont arrivés après 1 126 à 1 481 ms décomptées, pour environ 205 ms de processeur (201 à 211). La priorité normale peut donc aussi dépasser 1 000 ms. L’arrêt `cpuTime` qui en résulterait est déduit, car cette sonde n’appliquait aucune limite. Les 23 appels de `runInSandbox` à priorité normale avec la limite standard ont tous débordé (charge 115 à 171).
- 2026-12-22 · Preuve directe et inférence. Pour la sandbox, l’arrêt `cpuTime` de la chaîne est observé directement. Pour Code Mode, il n’a pas été rejoué par MCP ce jour. L’inférence repose sur le code, puisque `execute` appelle `runInSandbox` avec les limites par défaut et la même chaîne, et sur l’échec du 13 décembre, dont le message est celui de `cpuTime`.
- 2026-12-22 · Comparaison alternée des scénarios par une sonde, sans relance. Durées médianes puis maximales en ms, « décompté » allant de `ready` à la fin.

| Scénario et limite CPU | Normale, 15 essais, charge 170 | Total | Décompté | Utility, 5 essais, charge 170 à 211 | Total | Décompté |
|---|---|---:|---:|---|---:|---:|
| Trivial, 1 s | 15 réussites | 75 / 155 | 23 / 95 | 5 réussites | 1 213 / 1 931 | 418 / 796 |
| `toJSON` imbriqués, 1 s (nouveau) | 15 débordements | 85 / 113 | 28 / 38 | 5 débordements | 983 / 1 616 | 432 / 517 |
| Chaîne, 1 s (ancien) | 15 débordements | 451 / 790 | 401 / 727 | **5 `cpuTime`** | 1 986 / 3 610 | 1 049 / 1 529 |
| Chaîne, 10 s (nouveau) | 15 débordements | 413 / 746 | 341 / 686 | 5 débordements | 4 113 / 5 056 | 3 277 / 4 245 |

- 2026-12-22 · Correction. Code Mode et un cas du test direct renvoient un objet dont `toJSON` rappelle `JSON.stringify`. Le débordement survient toujours pendant la sérialisation du résultat, avec la limite standard et le même message, puis Code Mode répond à la requête suivante. La chaîne profonde reste dans le test direct seulement, bornée par les 10 s de temps total. Elle seule vérifie la pile du worker. Avec 1 Mo au lieu de 4, elle donne `crashed` alors que les appels imbriqués débordent normalement.
- 2026-12-22 · Marge du cas profond. En `utility`, charge 119 à 195, une sonde de la chaîne avec une limite CPU de 5 000 ms a donné cinq débordements et trois `cpuTime` sur huit. Les durées complètes des huit essais, démarrage du worker compris, vont de 4 901 à 9 170 ms. Avec la limite CPU de 10 s du nouveau test, les cinq essais de la comparaison ont débordé en 5 056 ms au plus. Le cas profond peut néanmoins approcher les 10 s de temps total à basse priorité et forte charge, et y échouer en `wallTime`. Cet échec n’a pas été observé. À priorité normale, la durée complète la plus longue est d’environ 1 770 ms (sonde de pile, charge 191 à 197) et le test Vitest a pris 1 076 ms au plus.
- 2026-12-22 · Aucun défaut du serveur et aucune nouvelle fiche. Le délai suit sa description dans `sandbox.ts` (« its worker is busy from a message of the host to its next `idle` ») et dans `docs/agents/mcp.md`. Le serveur, les limites, les contrôles CPU et la pause maximale de 150 ms sont inchangés. Limite connue, en `utility` à charge 170 à 211, le fil principal du script de mesure a connu des pauses de 273 à 599 ms, y compris pour le cas trivial. Le contrôle de pause peut donc y échouer quel que soit le scénario. À priorité normale, la pause maximale était de 15 ms. Les résultats de la tête finale et de sa CI sont dans la [PR #378](https://github.com/Lulu300/carta-cocktail/pull/378).
