---
id: D-63
title: "Décider des protections supplémentaires à partir des résultats observés"
phase: D
lane: docs
criticite: basse
effort: S
status: blocked
owner: mixed
depends_on: [D-60, D-62, D-74]
touches: [docs/agents/quality.md, docs/plan/README.md]
sources: ["10-workflow.md §Parcours", "14-audit.md §Observation", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Le propriétaire gère les règles GitHub. Les nouveaux contrôles doivent avoir été observés avant de devenir obligatoires.

## Problème constaté

Un contrôle absent sur une branche ou trop instable peut bloquer toutes les fusions. Les comptes des agents ne constituent pas forcément des identités indépendantes.

## Ce qu'il faut faire

1. Lire le bilan autonome des vingt PR de D-74 et vérifier que les révisions et déclencheurs observés restent pertinents.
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
- 2026-12-25 — Le propriétaire demande vingt PR avant tout arbitrage. Collecte confiée à D-74. Faut-il exiger Chromium, exiger les dépendances arm64 et avancer CodeQL sur `develop` ? Reprendre après D-74 et trois décisions humaines distinctes, y compris les reports éventuels. Aucune protection modifiée.
