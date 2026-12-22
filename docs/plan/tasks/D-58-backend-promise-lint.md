---
id: D-58
title: "Contrôler les promesses du backend et les variables inutilisées"
phase: D
lane: backend
criticite: moyenne
effort: S
status: in-progress
owner: agent
depends_on: [D-54]
touches: [backend/eslint.config.js, backend/tsconfig.json, backend/src/i18n/index.ts, backend/src/index.ts, backend/src/test/serverDoubles.ts]
sources: ["10-workflow.md §Maintenabilité"]
branch: feature/D-58-backend-promise-lint
pr: https://github.com/Lulu300/carta-cocktail/pull/393
---

## Contexte

Le frontend dispose déjà d’un lint typé portant sur les promesses. Un essai ciblé du même contrôle au backend a soulevé deux cas.

## Problème constaté

Le démarrage i18n et l’arrêt de Prisma peuvent laisser un rejet à un gestionnaire global. Les options TypeScript de détection des variables inutilisées passent déjà localement.

## Ce qu'il faut faire

1. Appliquer `no-floating-promises` et `no-misused-promises` aux sources couvertes par le projet TypeScript backend. Activer les contrôles de variables et paramètres inutilisés après vérification des scripts.
2. Vérifier le contrat réel de l’initialisation i18n et la terminaison du processus si la déconnexion échoue. Gérer explicitement chaque issue pertinente.

## Critères d'acceptation

- [ ] Les deux règles détectent un oubli volontaire sur un exemple isolé. Le code existant passe sans désactivation globale.
- [ ] Le démarrage normal et l’arrêt propre ou en erreur ont un résultat observable et borné. Les fichiers générés restent exclus.

## Tests à ajouter ou adapter

Tester le chemin de rejet pertinent avec une dépendance simulée et vérifier le code de sortie. Comparer les temps du lint et relancer compilation, tests et smoke.

## Points d'attention

Éviter les corrections purement syntaxiques qui masquent une erreur. Si l’un des changements implique une refonte du démarrage, ouvrir une tâche séparée.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-23 · Contrat de i18next 27.2.10. Avec des messages embarqués, l’instance est prête au retour de `init()`. La promesse se résout même si un chargement échoue, l’erreur n’arrive qu’au rappel. Le rappel la relance donc, et le démarrage attend `i18nReady` avant d’ouvrir la base. Un échec termine le processus avec le code 1 avant l’écoute.
- 2026-12-23 · Contrat de Prisma 7.10.1, vérifié avec le client réel sur une base jetable. Une erreur levée par la fermeture de SQLite rejette `$disconnect()`. Un second appel se résout. Une transaction ouverte est annulée et ne bloque pas la fermeture.
- 2026-12-23 · Défaut confirmé avec l’ancien `src/index.ts`. Une déconnexion rejetée était seulement journalisée, puis le serveur sortait avec 0. Une déconnexion sans fin donnait aussi 0, car le délai de 10 s ne retenait pas le processus (`unref`). Le serveur écrit maintenant la cause et sort avec 1, au plus tard après 10 s. L’arrêt propre sort toujours avec 0.
- 2026-12-23 · Ajout de `backend/src/test/serverDoubles.ts` au périmètre. Cette doublure est préchargée dans le seul processus enfant de `index.test.ts`, lancé directement par Node comme depuis C-82. Le délai de 10 s y est relevé puis raccourci à 200 ms, avec un vrai minuteur. Un serveur laissé par un test expiré est arrêté après chaque test.
- 2026-12-23 · `src/eslintConfig.test.ts` applique la configuration réelle à des exemples en mémoire et vérifie que `src/generated` et `dist` restent exclus. Les options TypeScript ont été contrôlées à la main sur un exemple hors dépôt. Un test exigerait l’API JavaScript de TypeScript, que F-07 pourrait remettre en cause.
- 2026-12-23 · Lint du backend mesuré quatre fois en alternance, Node 26.15.0, macOS arm64, charge de 13 à 15. Sans les règles typées, 1,21 à 1,31 s et environ 0,5 Go. Avec elles, 3,95 à 4,42 s et 1,25 Go.
- 2026-12-23 · Phase légère terminée dans la [PR #393](https://github.com/Lulu300/carta-cocktail/pull/393). Restent la suite avec couverture, le smoke et la vérification complète sur la dernière base.
