---
id: D-58
title: "Contrôler les promesses du backend et les variables inutilisées"
phase: D
lane: backend
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: [D-54]
touches: [backend/eslint.config.js, backend/tsconfig.json, backend/src/i18n/index.ts, backend/src/index.ts]
sources: ["10-workflow.md §Maintenabilité"]
branch:
pr:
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
