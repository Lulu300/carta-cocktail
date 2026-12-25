---
id: C-82
title: "Expliquer le code de sortie 143 après SIGTERM dans le test de démarrage du serveur"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: []
touches: [backend/src/index.test.ts]
sources: []
branch: feature/C-82-server-test-sigterm
pr: https://github.com/Lulu300/carta-cocktail/pull/383
---

## Contexte

Le deuxième test de `backend/src/index.test.ts` vérifie que le serveur démarre et journalise un avertissement quand le contrôle des photos échoue. Il envoie ensuite `SIGTERM` au processus lancé avec `node_modules/.bin/tsx src/index.ts` et attend une sortie de code 0.

## Problème constaté

Sous forte charge, le démarrage et l’avertissement ont été confirmés, puis `tsx` a quitté avec le code 143 à la ligne 88. Le premier test du même fichier, qui vérifie aussi l’arrêt par `SIGTERM` et la fermeture de SQLite, a réussi.

Une piste concerne la transmission du signal par `tsx` 4.23.15. Dans `dist/cli.mjs`, `relaySignalToChild` et `waitForSignalFromChild` relaient le signal au serveur enfant et attendent son accusé de réception jusqu’à 30 ms avant de forcer la sortie avec le code 128 + numéro du signal, soit 143 pour `SIGTERM`. Les mesures disponibles ne permettent pas d’attribuer l’échec à ce délai.

## Ce qu'il faut faire

1. Sur une base SQLite jetable, comparer le lancement actuel à un lancement direct par `process.execPath` avec les arguments `--import tsx src/index.ts`. Conserver les mêmes conditions de démarrage, le même signal et les mêmes vérifications.
2. Relever les délais et la sortie complète des processus à charge normale puis élevée. Distinguer une sortie du lanceur d’un défaut d’arrêt du serveur. Si le lanceur explique l’écart, stabiliser le test. Consigner séparément tout défaut du serveur.

## Critères d'acceptation

- [x] Les mesures comparent les deux modes de lancement et précisent quel processus a reçu le signal et lequel a produit le code de sortie observé.
- [x] Le test conserve le contrôle du démarrage, de l’avertissement et du code 0 après `SIGTERM`. Le premier test continue de vérifier l’arrêt propre et la fermeture de SQLite.

## Tests à ajouter ou adapter

Comparer le cas seul, le fichier complet, les deux fichiers ciblés ci-dessous et la suite avec couverture. Relever les versions de Node et de `tsx`, la charge, les durées, les sorties standard et d’erreur complètes, les signaux et les codes de sortie. Vérifier le nettoyage des processus et de la base jetable.

## Points d'attention

Ne pas accepter le code 143 comme succès ni masquer l’échec par une relance automatique. Conserver le code d’arrêt du serveur. Une réussite ponctuelle à charge réduite ne suffit pas à établir la cause.

## Journal

- 2026-12-13 · [PR #354](https://github.com/Lulu300/carta-cocktail/pull/354), commit `bc1e80142f2a5b9d819121c16aae071465994571`. Sur macOS avec Node 26.13.1 à priorité normale, `CI=true npm run test:coverage` dans le backend, un fichier à la fois, a réussi 2 308 tests sur 2 309. Seul le deuxième test de `src/index.test.ts` a échoué, en 2 176 ms pour le cas et 7 284 ms pour le fichier. Les premières vérifications ciblée et complète avaient réussi.
- 2026-12-13 · Après la baisse de la charge observée de 118 à 72, `CI=true npm test -- src/index.test.ts src/services/uploadsCheck.test.ts` a réussi les 22 tests, dont le cas en 1 308 ms.
- 2026-12-22 · Occurrence relevée dans D-67 ([PR #375](https://github.com/Lulu300/carta-cocktail/pull/375)) sur `e35c60c83cd7473d2925d0e233264c99129efa91`. Pendant la vérification complète, avec une charge proche de 100, deux tests sur 2 334 ont reçu 143 au lieu de 0. Le premier a échoué à la ligne 75 (2 788 ms), avant ses contrôles du journal et de la fermeture de SQLite. Le deuxième a échoué à la ligne 88 (2 176 ms). Le fichier a ensuite réussi seul, sans changement de code.
- 2026-12-22 · Mesures sur `587440683ef65a33941e78536835998f80da6a55`, macOS arm64 à 18 cœurs, Node 26.13.1, `tsx` 4.23.15, priorité normale. Les deux modes alternent avec le même environnement, une base vide jetable par essai, `SIGTERM` envoyé au processus lancé après la ligne « API running on port » et les contrôles des deux premiers tests. La charge est la moyenne sur une minute, produite par les autres travaux de la machine.

  | Conditions | Charge | `tsx` | `node --import tsx` |
  |---|---|---|---|
  | Sans instrumentation | 49 à 56 | 25 sur 25, sortie en 48 ms (médiane), 96 ms au plus | 25 sur 25, 24 ms, 58 ms au plus |
  | Sans instrumentation, pendant la suite avec couverture | 45 à 53 | 20 sur 20, 46 ms, 64 ms au plus | 20 sur 20, 25 ms, 108 ms au plus |
  | Sans instrumentation | 29 à 31 | 12 sur 12, 43 ms, 45 ms au plus | 12 sur 12, 9 ms, 30 ms au plus |
  | Sonde, sans blocage | 53 à 56 | 6 sur 6, code 0 | 6 sur 6, code 0 |
  | Sonde, boucle du serveur bloquée 200 ms | 50 à 51 | 0 sur 6, code 143 | 6 sur 6, code 0 |

- 2026-12-22 · Prouvé avec la sonde. Avec `tsx`, seul le lanceur reçoit le `SIGTERM` du test. Il attend 30 ms, le relaie au serveur, puis attend de nouveau 30 ms l’accusé de réception. Si la boucle d’événements du serveur est bloquée, le lanceur lui envoie `SIGKILL` 65 ms environ après le premier signal et sort lui-même avec 143. Le serveur finit par `SIGKILL`, sans code de sortie, sans la ligne « SIGTERM received » et avec les fichiers `-wal` et `-shm` sur le disque. Lancé directement, le serveur reçoit le signal, le traite à la fin du blocage, ferme SQLite et sort avec 0. La sonde trace les signaux et les sorties sans ajouter d’écouteur, et bloque la boucle sans consommer de CPU. Node 26.15.0 donne les mêmes codes (trois essais bloqués par mode).
- 2026-12-22 · Même résultat avec Vitest et le même blocage. L’ancien fichier échoue sur ses deux premiers tests, 143 au lieu de 0, aux lignes 75 et 88 comme dans D-67. Le nouveau réussit ses trois tests.
- 2026-12-22 · Reste une hypothèse. Les échecs de #354 et de #375 correspondent à ce mécanisme, mais leurs journaux ne contiennent ni les signaux ni la fin du serveur. Aucun 143 n’est apparu sans blocage provoqué, sur 57 lancements par `tsx` sans instrumentation. La charge de ces essais n’a pas dépassé 56 et elle n’a pas été augmentée, car la machine est partagée. Un lanceur lui-même ralenti pourrait aussi lire l’accusé trop tard.
- 2026-12-22 · Le test lance `process.execPath` avec `--import tsx`. Le signal et le code observés sont donc ceux du serveur. Il attend `close` au lieu de `exit`, pour lire toute la sortie avant les contrôles, et n’attend plus une ligne de démarrage si un signal a arrêté le serveur. Contrôles conservés, code 143 toujours refusé, aucune relance. Aucun défaut du serveur constaté et `src/index.ts` n’a pas changé.
- 2026-12-22 · Essais Vitest sans blocage, charge de 29 à 32. Le cas seul, le fichier complet et les deux fichiers ciblés réussissent avec l’ancien lancement (567 ms pour le cas, 1 754 et 1 728 ms pour le fichier) et avec le nouveau (520, 1 508 et 1 559 ms). La suite avec couverture réussit ses 2 362 tests avec l’ancien lancement (cas en 509 ms, charge de 35 à 47). La vérification ciblée réussit sur `1b63c07ff0afd36cd3846b8a87874a598bf410e8`, piles et parcours compris. Aucun processus ni dossier `carta-server-*` ne reste. La couverture du nouveau lancement et la vérification complète sont dans la [PR #383](https://github.com/Lulu300/carta-cocktail/pull/383).
