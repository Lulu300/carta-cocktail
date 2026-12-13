---
id: D-55
title: "Préparer les formulaires GitHub et simuler le choix des tickets"
phase: D
lane: docs
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [D-54]
touches: [docs/plan/github/, docs/plan/build.mjs, docs/plan/tasks/E-80-api-docs-viewer-timeout.md, scripts/workflow/, .github/workflows/ci.yml]
sources: ["10-workflow.md §Tickets"]
branch: docs/D-55-github-issues-dry-run
pr: 349
---

## Contexte

Le plan Markdown fait foi. Les nouvelles issues doivent pouvoir remplacer les fiches actives sans perdre les dépendances ni les exclusions mutuelles.

## Problème constaté

Une simple copie des statuts dans Projects créerait deux historiques concurrents. Une issue publique peut aussi contenir un périmètre invalide.

## Ce qu'il faut faire

1. Préparer dans la documentation deux formulaires prêts à tester, anomalie et amélioration. Séparer la description publique du triage mainteneur avec priorité, effort, domaine, responsable, dépendances, critères observables et chemins.
2. Définir un format d’échange entre issues qualifiées, PR ouvertes et plan local. Réutiliser la sélection de D-52 avec un lecteur en simulation. Ramener plusieurs références à une seule tâche et signaler les incohérences.
3. Préparer une vue Kanban et une procédure de repli vers Markdown. Un changement des chemins ou du responsable impose une nouvelle qualification.

## Critères d'acceptation

- [x] Les exemples peuvent être validés localement, sans jeton, création d’issue ni écriture GitHub.
- [x] Un ticket non qualifié, une dépendance inconnue, un chemin hors dépôt, une veille et deux tâches sur la même migration ne provoquent aucune affectation erronée.
- [x] La simulation indique les lots, exclusions et motifs en conservant les identifiants historiques et les liens vers les décisions.

## Tests à ajouter ou adapter

Comparer les lots calculés à partir de fiches et d’issues fictives équivalentes. Tester pagination, doublons, conflit avec une PR ouverte, réouverture et export de retour sans perte des critères.

## Points d'attention

Garder les formulaires hors de `.github/ISSUE_TEMPLATE/` jusqu’au pilote accepté. Traiter les champs libres comme des données, sans lancer de commande ni déléguer sur simple signalement.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-13 · Ajout de `docs/plan/build.mjs` au périmètre pour partager la validation du graphe, les exclusions et les conflits de D-52 entre les deux lecteurs.
- 2026-12-13 · [PR #349](https://github.com/Lulu300/carta-cocktail/pull/349). Les [deux formulaires et la simulation](../github/README.md) restent hors ligne. Les champs publics ne qualifient aucun ticket. Le lecteur rapproche les identifiants, réserve le périmètre des PR ouvertes et exige une nouvelle qualification après changement du responsable, des chemins, des prérequis ou réouverture.
- 2026-12-13 · Sous Node 26.13.1, les 211 tests ciblés passent, dont 11 sur les formulaires, la simulation et le repli. Les cinq tickets fictifs et leur export Markdown donnent les mêmes lots successifs (D-90 avec D-91, puis D-92 avec D-93, puis aucun). D-94 attend la décision du propriétaire. La commande et son export fonctionnent sans jeton, réseau, écriture ni processus enfant. Aucun tableau ni ticket créé. Le pilote réel reste soumis à la décision prévue en D-56.
- 2026-12-13 · Après la relecture de `30c1b84`, trois tests reproduisent les anomalies de réservation et de liens. Une qualification périmée suspend le lot si une branche correspond à l’identifiant actuel ou précédemment approuvé. Le lecteur recoupe chaque PR ouverte avec les numéros et liens des fiches locales sans écraser l’historique. Il exclut les tickets dont un lien de décision sort du dépôt après normalisation de l’URL. Les 214 tests ciblés passent sous Node 26.13.1.
- 2026-12-13 · Ajout au périmètre de la fiche [E-80](E-80-api-docs-viewer-timeout.md) pour consigner une découverte du coordinateur hors simulation. Le test de chargement de la documentation API a dépassé son délai local pendant D-53 et C-69. Le diagnostic reste distinct des avertissements Vue de E-79. Aucun changement de l’application ou des tests frontend dans cette PR.
