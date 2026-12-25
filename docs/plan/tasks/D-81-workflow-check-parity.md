---
id: D-81
title: "Vérifier la parité des suites Node et du budget entre CI et contrôle local"
phase: D
lane: ci
criticite: basse
effort: M
status: todo
owner: agent
depends_on: []
touches: [scripts/workflow/checks.mjs, scripts/workflow/workflow.test.mjs, scripts/workflow/README.md, .github/workflows/ci.yml, .github/workflows/quality.yml, docs/agents/quality.md]
sources: ["14-audit.md §Q5", "14-audit.md §Q7", "14-audit.md §S1"]
branch:
pr:
---

## Contexte

Les suites Node et le plafond du premier chargement sont déclarés dans plusieurs workflows et dans `planChecks`.

## Problème constaté

La vérification complète omet les tests de `scripts/quality`. Le test de sélection local ne lit pas les valeurs de la CI.

## Ce qu'il faut faire

Inclure les tests de l’outil de qualité et son installation verrouillée dans le mode complet. Comparer les commandes effectives des workflows CI, Smoke, E2E et qualité avec le plan local en explicitant les écarts voulus. Documenter les limites actuelles de format, lint et typage des scripts.

## Critères d'acceptation

- [ ] Le contrôle complet exécute les tests de qualité et rapporte les échecs. Le rapport de complexité reste indicatif.
- [ ] Un changement unilatéral du budget de 140 kB ou la perte d’une suite obligatoire fait échouer le test de parité.
- [ ] Le mode ciblé expose ses omissions et ne prétend pas valider le tout.

## Tests à ajouter ou adapter

Comparer les commandes réelles et des variantes en mémoire avec budget différent, suite absente ou déplacée et test de qualité défaillant. Vérifier le mode à blanc et le résultat JSON.

## Points d'attention

Ne pas reformater globalement les scripts ni instaurer un seuil de complexité. Éviter de créer une troisième liste manuelle à maintenir.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q5, Q7, S1).
