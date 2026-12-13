---
id: B-26
title: "Actualiser minimatch sur les deux arbres concernés"
phase: B
lane: deps
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [D-54]
touches: [backend/package-lock.json, frontend/package-lock.json]
sources: ["12-mesures.md §Sécurité et dépendances"]
branch:
pr:
---

## Contexte

La revue a relevé minimatch 11.0.8 en production côté serveur et dans les outils du client. L’avis GHSA-3924-r96c-gp9w indique 11.0.10 comme premier correctif de cette série.

## Problème constaté

Une mise à jour automatique peut ne viser que le frontend sur main. Le seuil bloquant des audits npm est plus élevé que la gravité de cet avis.

## Ce qu'il faut faire

Relire les PR Dependabot et les versions effectivement verrouillées sur develop. Si nécessaire, actualiser les seuls arbres concernés dans les plages permises. Si les deux sont déjà corrigés, consigner la preuve et éviter une PR de dépendances vide.

## Critères d'acceptation

- [ ] Les versions visées ne déclenchent plus cet avis dans les audits complets et de production.
- [ ] Le précache public et l’export avec photos fonctionnent comme avant.

## Tests à ajouter ou adapter

Comparer les deux sorties de `npm ls minimatch` et les audits après installation propre. Rejouer le budget du bundle, le contrôle du service worker et l’export suivi de la restauration.

## Points d'attention

Coordonner les lockfiles avec les PR 338 à 340 si elles sont encore ouvertes. Le retrait des surcharges reste dans B-22.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
