---
id: C-80
title: "Expliquer le résultat variable du test de temps CPU des promesses"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [D-54]
touches: [backend/src/mcp/sandbox.test.ts]
sources: []
branch: fix/C-80-sandbox-time-test
pr: https://github.com/Lulu300/carta-cocktail/pull/369
---

## Contexte

Le test des rappels de promesses dans `src/mcp/sandbox.test.ts` vérifie à la fois la cause de l’arrêt et la réactivité du serveur.

## Problème constaté

Sur macOS arm64 avec Node 26.13.1, le test « endless promise callbacks » a parfois renvoyé `wallTime` au lieu de `cpuTime` à la ligne 161. Le même commit a aussi donné le résultat attendu.

## Ce qu'il faut faire

Déterminer pourquoi la cause d’arrêt change et distinguer un défaut du test d’un défaut d’exécution. Si le test dépend de la machine ou de l’ordre des cas, le stabiliser. Si l’exécution elle-même est en cause, ouvrir une fiche dédiée avant de modifier le serveur.

## Critères d'acceptation

- [x] Les conditions de reproduction et la cause de l’écart sont documentées.
- [x] Le contrôle distingue toujours les deux motifs d’arrêt et vérifie la réactivité du serveur.

## Tests à ajouter ou adapter

Comparer le cas seul, le fichier entier et la suite avec couverture, en relevant les durées et la version de Node. Vérifier également les résultats en CI.

## Points d'attention

Conserver les protections et les assertions. Éviter les relances automatiques qui masqueraient le résultat initial.

## Journal

- 2026-12-13 · Observé pendant D-53 sur `e5310e9`. Échec avec `npm run test:coverage` (2 284 sur 2 285), puis avec `npm test -- src/mcp/sandbox.test.ts` (32 sur 33). Le cas filtré a ensuite réussi en 360 ms, puis le fichier complet a réussi ses 33 tests avec `CI=true`. La CI Linux de `4b28e5c` avait réussi ses 2 285 tests.
- 2026-12-13 · Même échec local avec `CI=true` sur `d6a37df`, 2 284 tests réussis sur 2 285. Les 2 285 sont passés en CI et dans un nouvel essai local avec la priorité macOS `taskpolicy -c utility` (328 ms pour le cas observé). Cette différence de conditions ne suffit pas à établir la cause.
- 2026-12-22 · Cause établie sur `280a44d`, Apple M5 Pro, macOS arm64, Node 26.13.1. Le scénario du test était en défaut. `loop` renvoyait la promesse du rappel suivant, donc chaque promesse attendait la suivante et aucune ne pouvait être libérée. La chaîne remplit les 96 Mo de mémoire WebAssembly en 300 ms environ, soit la valeur de la limite CPU du test. Si la mémoire est pleine avant cette limite, le code n’a plus rien à exécuter, le worker signale `idle` et le compteur CPU s’arrête. L’exécution se termine alors sur `wallTime`, ce qui est exact.
- 2026-12-22 · Reproduction sur le même commit, charge moyenne sur une minute de 19 à 24. Cas seul, un échec en 1 512 ms puis deux succès (336 et 353 ms). Fichier entier, 33 sur 33 (350 ms). Suite avec couverture, 2 329 sur 2 329 (336 ms, charge montée à 70 en fin de suite). [CI Linux](https://github.com/Lulu300/carta-cocktail/actions/runs/49161956001) réussie (373 ms). Avec une limite CPU de 100 ou 200 ms, l’ancien scénario donne `cpuTime`. Avec 600 ou 1 000 ms, il donne `wallTime`.
- 2026-12-22 · La priorité explique les observations de D-53. Sur douze exécutions du même scénario, la priorité normale donne sept `wallTime` et `taskpolicy -c utility` aucun, car un cœur plus lent atteint la limite CPU avant de remplir la mémoire. L’ordre des cas n’intervient pas, puisque le cas échoue aussi seul. Les échecs relevés dans #359 et #361 (1 503 à 1 510 ms) correspondent à ce mécanisme, sans avoir été rejoués sur leurs commits.
- 2026-12-22 · Le rappel ne renvoie plus rien et la boucle est réellement sans fin. Douze `cpuTime` sur douze à chaque priorité. Un nouveau test couvre la chaîne qui remplit la mémoire, avec un tas de 1 Mo épuisé en 20 ms environ, et attend `wallTime`. Limites, délais, motif exact et contrôle de réactivité conservés. Serveur inchangé et aucune fiche dédiée, car aucun travail ne restait en attente quand le worker s’est déclaré inactif.
- 2026-12-22 · Limite connue. Avec les réglages de production, un code qui épuise la mémoire dans une promesse que personne n’attend occupe une des deux places jusqu’aux 10 s de temps total, sans consommer de CPU. Si la promesse est attendue, l’erreur est rendue aussitôt.
- 2026-12-22 · `develop` intégré à `3344c67` après la fusion de B-28. L’ancien scénario y a encore renvoyé `wallTime` deux fois à priorité normale ([PR #370](https://github.com/Lulu300/carta-cocktail/pull/370)), puis réussi en `taskpolicy -c utility`, comme prévu par la cause ci-dessus. L’audit de production ne bloque plus la CI. Les durées, la charge et le résultat Linux de la tête finale sont dans la [PR #369](https://github.com/Lulu300/carta-cocktail/pull/369).
