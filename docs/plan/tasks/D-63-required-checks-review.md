---
id: D-63
title: "Décider des protections supplémentaires à partir des résultats observés"
phase: D
lane: docs
criticite: basse
effort: S
status: blocked
owner: mixed
depends_on: [D-60, D-62]
touches: [docs/agents/quality.md, docs/plan/README.md]
sources: ["10-workflow.md §Parcours"]
branch:
pr:
---

## Contexte

Le propriétaire gère les règles GitHub. Les nouveaux contrôles doivent avoir été observés avant de devenir obligatoires.

## Problème constaté

Un contrôle absent sur une branche ou trop instable peut bloquer toutes les fusions. Les comptes des agents ne constituent pas forcément des identités indépendantes.

## Ce qu'il faut faire

1. Examiner les vingt prochaines PR au dernier commit sur chaque PR. Distinguer annulations, erreurs d’infrastructure, défauts réels et échecs intermittents. Relever médiane et 95e percentile.
2. Présenter séparément les décisions sur Chromium, les dépendances arm64 et l’analyse CodeQL plus tôt sur `develop`. Vérifier le déclencheur et le nom de chaque contrôle sur toutes les cibles envisagées.
3. Consigner le choix du propriétaire, la procédure de retour arrière et les contrôles effectivement appliqués.

## Critères d'acceptation

- [ ] Chaque décision est fondée sur une mesure et une vérification des déclencheurs. Chaque contrôle retenu existe sur toutes ses branches cibles.
- [ ] Les protections antérieures et la relecture indépendante restent requises. Une décision de report a un motif et une date de réexamen.

## Tests à ajouter ou adapter

Comparer les résultats visibles sur les PR avec les règles lues avant et après toute modification humaine. Simuler un contrôle manquant, une annulation et une nouvelle révision après avis.

## Points d'attention

Le propriétaire seul change les règles. Aucun contournement administrateur par agent. Ne pas exiger une seconde identité indisponible.

## Journal

- 2026-12-13 · Bloquée jusqu’au bilan du pilote de contrôles et à la décision du propriétaire.
