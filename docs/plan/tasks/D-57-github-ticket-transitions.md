---
id: D-57
title: "Automatiser les réservations et les transitions retenues après le pilote"
phase: D
lane: ci
criticite: moyenne
effort: M
status: blocked
owner: mixed
depends_on: [D-56]
touches: [scripts/workflow/, docs/plan/github/, .github/workflows/tickets.yml, .github/pull_request_template.md, .github/workflows/ci.yml]
sources: ["10-workflow.md §Tickets", "14-audit.md §Q11", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Après le pilote réversible de D-56, comparer le suivi natif et la coordination locale. Aucun choix d’automatisation n’est validé.

## Problème constaté

Les changements de branche, les événements rejoués ou la fermeture d’une PR sans fusion rendent risquée une synchronisation naïve.

## Ce qu'il faut faire

1. Conserver un coordinateur unique pour réserver les tickets qualifiés. Relire le périmètre et les PR ouvertes juste avant le worktree. Libérer une réservation abandonnée après confirmation de l’absence de travail en cours.
2. Valider la référence de tâche du modèle de PR, le dépôt, le diff et la réservation. Distinguer promotion de version, Dependabot et tâches ordinaires.
3. Clore comme intégré avec le SHA de fusion sur `develop`. Marquer comme livré uniquement après une publication finale réussie qui contient ce SHA. Réexaminer les annulations et réouvertures.
4. Utiliser en priorité les automatismes natifs ou la commande locale. Garder les traitements d’écriture séparés du code des PR.

## Critères d'acceptation

- [ ] Un événement traité deux fois produit une seule transition. Un abandon rend le ticket au triage sans le clore.
- [ ] Une préversion, un tag en échec et une version sans le changement n’indiquent jamais une livraison.
- [ ] Les informations publiques ne permettent ni d’exécuter du code ni de réserver directement du travail. Le mode simulation reste disponible.

## Tests à ajouter ou adapter

Rejouer hors ligne une suite d’événements ordonnés, dupliqués et retardés, avec ticket étranger, approbation périmée, PR non fusionnée et correctif annulé. Mesurer les écritures prévues sur doubles GitHub.

## Points d'attention

Une automatisation native peut suffire. Sans adoption du pilote, abandonner explicitement cette tâche. Toute extension des droits ou ajout de secret requiert une décision humaine.

## Journal

- 2026-12-13 · Bloquée en attente de la décision d’adoption après cinq PR et de la définition des droits du coordinateur.
- 2026-12-25 — Le principe du pilote ne vaut pas accord pour D-57. Après le bilan de D-56, le propriétaire souhaite-t-il généraliser et autorise-t-il des transitions, des droits et des automatismes précis ? Reprendre uniquement après décisions explicites et D-56 terminée.
