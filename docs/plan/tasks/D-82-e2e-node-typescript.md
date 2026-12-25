---
id: D-82
title: "Aligner la plateforme de test E2E sur Node 26 et TypeScript 6"
phase: D
lane: deps
criticite: basse
effort: S
status: todo
owner: agent
depends_on: []
touches: [e2e/package.json, e2e/package-lock.json, e2e/tsconfig.json]
sources: ["14-audit.md §Q9"]
branch:
pr:
---

## Contexte

Le dépôt et les deux paquets applicatifs utilisent Node 26 et TypeScript 6. Le paquet de parcours est resté sur les références antérieures.

## Problème constaté

Les types Node 24 et le compilateur 5.9 ne décrivent pas la même plateforme. Aucun échec imputable à cet écart n’a été établi.

## Ce qu'il faut faire

Aligner `engines.node`, `@types/node` et TypeScript sur les versions compatibles déjà retenues. Régénérer le seul verrou e2e et adapter la configuration TypeScript si nécessaire.

## Critères d'acceptation

- [ ] L’installation reproductible fonctionne avec Node 26 et les types et le format passent.
- [ ] Les parcours principaux réussissent sur la pile isolée sans modification du navigateur ni assouplissement du typage.

## Tests à ajouter ou adapter

Comparer les versions résolues, vérifier `npm ci`, `npm run typecheck`, `npm run format:check` dans e2e, les tests du support et les parcours Chromium et Pixel via le lanceur isolé.

## Points d'attention

Sérialiser avec toute PR Dependabot du paquet. Ne pas anticiper TypeScript 7 de F-07 ou changer les dépendances des applications.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q9).
