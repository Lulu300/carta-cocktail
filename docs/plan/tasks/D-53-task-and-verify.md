---
id: D-53
title: "Donner aux agents deux commandes pour cadrer et vérifier une tâche"
phase: D
lane: ci
criticite: haute
effort: M
status: todo
owner: agent
depends_on: [D-50, D-51, D-52]
touches: [docs/plan/tasks/C-80-sandbox-time-test.md, scripts/workflow/, docs/plan/build.mjs, docs/plan/template.html, .github/workflows/ci.yml]
sources: ["10-workflow.md §Contexte"]
branch:
pr:
---

## Contexte

Le lanceur isolé, les suites d’outillage et la sélection des tâches sont disponibles. Chaque paquet possède déjà des scripts npm.

## Problème constaté

Les prompts reproduisent les règles et la liste des contrôles dépend encore de la mémoire de l’agent.

## Ce qu'il faut faire

1. Ajouter une entrée `task` qui exploite le plan existant et affiche rôle, critères, sources ciblées, périmètre, blocages et branche depuis `origin/develop`. Partager la génération du prompt entre CLI et tableau.
2. Ajouter `verify` avec simulation sans écriture, mode ciblé et mode complet. Comparer les changements réels au périmètre déclaré et signaler les fichiers nouveaux, renommés ou supprimés.
3. Réutiliser npm, les tests Node et le lanceur isolé. Le mode complet exécute toutes les obligations du dépôt dont les couvertures et le contrôle du diff. Indiquer les parcours E2E retenus selon le risque et les motifs des omissions.
4. Produire un résumé lisible et exploitable par la CI avec SHA testé, état du répertoire, commandes, résultats et exclusions. Inclure les nouveaux tests de scripts dans la CI.

## Critères d'acceptation

- [ ] Une tâche bloquée ne fournit aucune instruction de démarrage autonome. La simulation ne touche ni Docker, ni Git, ni GitHub en écriture.
- [ ] Une suite obligatoire absente ou en échec retourne un code non nul. Un passage ciblé ne vaut jamais validation complète.
- [ ] Le mode complet réutilise `test:coverage` sans second passage Vitest, `tsc -b` au frontend et `npm run typecheck` au backend. Les seuils restent 60 % par mesure globale et 80 % des lignes modifiées.

## Tests à ajouter ou adapter

Simuler les commandes sur un diff documentaire, une route, une page invitée, une migration et un fichier hors périmètre. Comparer les résultats à ceux de la CI sur un worktree propre. Couvrir un échec et un rapport de couverture manquant.

## Points d'attention

Aucun champ de ticket ne doit devenir une commande shell. Préserver la CI complète sur les PR et ne donner aucun pouvoir de fusion à ces commandes.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-13 · Ajout au périmètre de la fiche C-80 pour consigner un résultat variable du test backend des promesses. Le premier passage complet sur `e5310e9` s’est arrêté avec le code 1 sur cet échec, sans valider le commit. Aucun fichier du backend modifié.
