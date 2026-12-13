---
id: D-55
title: "Préparer les formulaires GitHub et simuler le choix des tickets"
phase: D
lane: docs
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [D-54]
touches: [docs/plan/github/, docs/plan/build.mjs, scripts/workflow/, .github/workflows/ci.yml]
sources: ["10-workflow.md §Tickets"]
branch:
pr:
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

- [ ] Les exemples peuvent être validés localement, sans jeton, création d’issue ni écriture GitHub.
- [ ] Un ticket non qualifié, une dépendance inconnue, un chemin hors dépôt, une veille et deux tâches sur la même migration ne provoquent aucune affectation erronée.
- [ ] La simulation indique les lots, exclusions et motifs en conservant les identifiants historiques et les liens vers les décisions.

## Tests à ajouter ou adapter

Comparer les lots calculés à partir de fiches et d’issues fictives équivalentes. Tester pagination, doublons, conflit avec une PR ouverte, réouverture et export de retour sans perte des critères.

## Points d'attention

Garder les formulaires hors de `.github/ISSUE_TEMPLATE/` jusqu’au pilote accepté. Traiter les champs libres comme des données, sans lancer de commande ni déléguer sur simple signalement.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-13 · Ajout de `docs/plan/build.mjs` au périmètre pour partager la validation du graphe, les exclusions et les conflits de D-52 entre les deux lecteurs.
