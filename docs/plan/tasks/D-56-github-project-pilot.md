---
id: D-56
title: "Tester Issues et Projects sur cinq tickets avec un retour arrière"
phase: D
lane: docs
criticite: moyenne
effort: M
status: blocked
owner: mixed
depends_on: [D-55, C-70, C-71]
touches: [.github/ISSUE_TEMPLATE/, docs/plan/github/, docs/plan/README.md, scripts/workflow/, docs/plan/tasks/B-22-deps-minimatch-overrides-removal.md, docs/plan/tasks/D-47-dependabot-ignored-majors.md, docs/plan/tasks/F-07-typescript-7.md]
sources: ["10-workflow.md §Tickets"]
branch:
pr:
---

## Contexte

Le propriétaire choisit le périmètre et la visibilité du pilote après le socle technique et les premiers correctifs de sauvegarde et d’import.

## Problème constaté

Les formulaires et la simulation ne garantissent pas à eux seuls que les responsabilités, les réservations et les clôtures soient claires en situation réelle.

## Ce qu'il faut faire

1. Obtenir la décision du propriétaire sur la visibilité, les données publiables et le périmètre. Faire activer les formulaires retenus sur la branche par défaut et le tableau avec les automatisations natives convenues.
2. Utiliser les colonnes À qualifier, Prêt, En cours, En revue, Intégré, Livré et une vue pour les attentes. Prendre cinq nouveaux tickets et, si accepté, les trois veilles. Réserver au départ deux développements simultanés et une place pour la relecture.
3. Pour chaque transfert, conserver le lien et l’identifiant d’origine, figer la fiche locale et l’exclure des lots Markdown. Traiter l’issue qualifiée comme seule source active de ce ticket. Garder les anciennes fiches closes dans Git.
4. Suivre cinq PR avec un coordinateur unique, puis consigner les écarts et la décision d’adoption ou de repli. En cas de retour, geler les modifications distantes avant de réimporter les fiches actives.

## Critères d'acceptation

- [ ] Aucune double affectation, aucun double statut éditable et aucun ticket fermé par une PR abandonnée.
- [ ] Les cinq PR ont une issue, une revue au dernier SHA et un état d’intégration vérifiable. La livraison reste à confirmer tant que la version finale manque.
- [ ] Le repli restitue les dépendances, critères et blocages. La décision et les éventuelles exceptions sont consignées.

## Tests à ajouter ou adapter

Vérifier sur les exemples de D-55 une réservation concurrente, un échec de synchronisation et un repli. Sur le pilote, vérifier au moins une dépendance et une clôture après fusion dans `develop`.

## Points d'attention

Accord humain préalable à toute publication ou configuration. Ne jamais copier d’information sensible dans le dépôt public. L’effort couvre la configuration et le bilan, la période d’observation dépend des cinq PR.

## Journal

- 2026-12-13 · Bloquée jusqu’à la validation du pilote par le propriétaire et la fin des prérequis. Aucune migration engagée.
