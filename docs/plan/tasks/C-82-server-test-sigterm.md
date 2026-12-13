---
id: C-82
title: "Expliquer le code de sortie 143 après SIGTERM dans le test de démarrage du serveur"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: []
touches: [backend/src/index.test.ts]
sources: []
branch:
pr:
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

- [ ] Les mesures comparent les deux modes de lancement et précisent quel processus a reçu le signal et lequel a produit le code de sortie observé.
- [ ] Le test conserve le contrôle du démarrage, de l’avertissement et du code 0 après `SIGTERM`. Le premier test continue de vérifier l’arrêt propre et la fermeture de SQLite.

## Tests à ajouter ou adapter

Comparer le cas seul, le fichier complet, les deux fichiers ciblés ci-dessous et la suite avec couverture. Relever les versions de Node et de `tsx`, la charge, les durées, les sorties standard et d’erreur complètes, les signaux et les codes de sortie. Vérifier le nettoyage des processus et de la base jetable.

## Points d'attention

Ne pas accepter le code 143 comme succès ni masquer l’échec par une relance automatique. Conserver le code d’arrêt du serveur. Une réussite ponctuelle à charge réduite ne suffit pas à établir la cause.

## Journal

- 2026-12-13 · [PR #354](https://github.com/Lulu300/carta-cocktail/pull/354), commit `bc1e80142f2a5b9d819121c16aae071465994571`. Sur macOS avec Node 26.13.1 à priorité normale, `CI=true npm run test:coverage` dans le backend, un fichier à la fois, a réussi 2 308 tests sur 2 309. Seul le deuxième test de `src/index.test.ts` a échoué, en 2 176 ms pour le cas et 7 284 ms pour le fichier. Les premières vérifications ciblée et complète avaient réussi.
- 2026-12-13 · Après la baisse de la charge observée de 118 à 72, `CI=true npm test -- src/index.test.ts src/services/uploadsCheck.test.ts` a réussi les 22 tests, dont le cas en 1 308 ms.
