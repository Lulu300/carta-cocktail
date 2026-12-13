---
id: D-52
title: "Réserver les lots autonomes aux tâches réellement exécutables"
phase: D
lane: docs
criticite: haute
effort: M
status: done
owner: agent
depends_on: []
touches: [docs/plan/build.mjs, docs/plan/build.test.mjs, docs/plan/template.html]
sources: ["10-workflow.md §Sélection"]
branch: docs/D-52-plan-ready-eligibility
pr: 344
---

## Contexte

La commande `--ready` et la page de suivi servent à confier un lot à plusieurs agents.

## Problème constaté

Une tâche mixte peut être recommandée. Une branche peut masquer un blocage. Un prérequis abandonné ou un périmètre absent peut faire croire qu’une tâche est prête.

## Ce qu'il faut faire

1. Définir une règle commune à `--ready`, `--json` et au tableau. Seules les tâches `todo` à propriétaire explicitement `agent`, périmètre connu et prérequis `done` sont autonomes.
2. Préserver les statuts explicites face aux branches résiduelles. Montrer les tâches humaines, mixtes, incomplètes ou bloquées dans une vue distincte avec le motif et la prochaine action.
3. Conserver le calcul des conflits entre chemins et avec les PR en cours. Vérifier les règles de sérialisation des migrations et des dépendances du même paquet.

## Critères d'acceptation

- [x] Une dépendance `dropped` demande une requalification explicite. Seul `done` vaut prérequis satisfait.
- [x] Aucune fiche sans propriétaire explicite, sans chemin exploitable ou avec une décision en attente ne rejoint un lot automatique.
- [x] Un blocage n’est pas levé par une branche du même nom. Le bilan distingue tâches réalisées et abandonnées. Les anciennes fiches restent consultables.

## Tests à ajouter ou adapter

Ajouter des cas Node avec un graphe miniature, une branche résiduelle, un prérequis abandonné, plusieurs propriétaires, des chemins inconnus, un lockfile et une migration concurrents. Vérifier les identifiants sélectionnés et le motif des exclusions sur les trois sorties.

## Points d'attention

Les états intermédiaires de la PR de cette tâche changent le lot courant. Tester sur des données dédiées sans figer les identifiants du prochain lot réel.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-13 · PR #344. La CLI, le JSON et le tableau partagent la sélection et les motifs d’exclusion. Les décisions en attente restent signalées par le statut `blocked` ou le responsable `mixed` ou `human`. Les branches résiduelles préservent les statuts explicites. Les migrations sont séquentielles, tout comme les changements de dépendances d’un même paquet. Sous Node 26.13.1, 11 tests réussis, dont quatre sur des dépôts temporaires, et 267 fiches valides. Échec de Labeler consigné séparément dans D-66.
- 2026-12-13 · Après relecture de `5429338`, les motifs de chemins avec `*` suivent les mêmes règles de sérialisation que les noms de fichiers explicites. Les mentions `TODO`, `N/A` et `(à définir)` signalent un périmètre inconnu. Une branche réserve toujours ses fichiers et laisse visibles les décisions et les dépendances à requalifier. Les 15 tests passent sous Node 26.13.1, dont les cas de régression vérifiés sur les trois sorties.
