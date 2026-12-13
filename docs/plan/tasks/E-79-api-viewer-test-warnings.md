---
id: E-79
title: "Qualifier les avertissements du lecteur de documentation API"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [D-54]
touches: [frontend/src/pages/admin/ApiDocsPage.tsx, frontend/src/pages/admin/ApiDocsPage.test.tsx]
sources: ["12-mesures.md §Résultats sur la révision auditée"]
branch:
pr:
---

## Contexte

La suite frontend passe et le lecteur est utilisable sous la politique de sécurité de nginx.

## Problème constaté

Des avertissements Vue récurrents rendent les nouvelles erreurs difficiles à identifier.

## Ce qu'il faut faire

Isoler les avertissements par origine, corriger les propriétés passées par l’application si nécessaire et documenter les cas dépendant du fournisseur.

## Critères d'acceptation

- [ ] Chaque avertissement reproduit est attribué au composant qui l’émet.
- [ ] Les nouvelles erreurs restent visibles. Le rendu et les requêtes de démonstration fonctionnent.

## Tests à ajouter ou adapter

Rejouer le test de la page, le scénario E2E API et le cas de chargement en erreur. Vérifier la sortie console.

## Points d'attention

Ne pas neutraliser globalement les avertissements. Traiter un éventuel changement de dépendance séparément.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
