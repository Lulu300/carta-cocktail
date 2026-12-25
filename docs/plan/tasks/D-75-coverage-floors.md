---
id: D-75
title: "Appliquer les futurs planchers de couverture dans les deux paquets"
phase: D
lane: ci
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: []
touches: [backend/vitest.config.ts, frontend/vitest.config.ts, scripts/workflow/verify.mjs, scripts/workflow/workflow.test.mjs, AGENTS.md, docs/agents/quality.md, docs/plan/README.md]
sources: ["14-audit.md §Q10", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Les planchers actuels sont de 60 % par mesure globale et 80 % des lignes modifiées par paquet. Le propriétaire a approuvé deux nouveaux minima globaux.

## Problème constaté

Les seuils sont lus à la fois par Vitest et par `coverageCheck`. Mettre à jour un seul contrôle laisserait les résultats locaux et ceux de la CI diverger.

## Ce qu'il faut faire

Dans les deux paquets, aligner configurations, vérification des rapports, tests et guides. Corriger les renvois vers `delta.mjs`. Dater la mise en application en gardant l’historique B-02/B-10.

## Critères d'acceptation

- [ ] Chaque paquet exige au moins 90 % des lignes et 85 % des branches. Instructions et fonctions restent à 60 % chacune.
- [ ] Les lignes modifiées restent à 80 % dans chaque paquet, sans compensation entre paquets. Ni exclusions ni calcul du delta ne sont élargis.
- [ ] Le contrôle local et la CI rendent le même verdict aux bornes.

## Tests à ajouter ou adapter

Fournir des rapports synthétiques à égalité et juste en dessous de chaque seuil, puis inverser les paquets. Conserver les cas de rapport manquant ou périmé. Relever couvertures globale et différentielle des deux paquets sur le commit final.

## Points d'attention

Pas de cliquet sur les mesures actuelles. Aucun changement de protection GitHub. Les objectifs de taille et de complexité restent indicatifs.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q10, Accords).
