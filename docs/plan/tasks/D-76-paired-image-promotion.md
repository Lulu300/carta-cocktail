---
id: D-76
title: "Valider les deux images versionnées avant de déplacer les alias Docker"
phase: D
lane: ci
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [D-28]
touches: [.github/workflows/release.yml, .github/scripts/release-tags.mjs, .github/scripts/release-tags.test.mjs, .github/scripts/release-images.mjs, .github/scripts/release-images.test.mjs, README.md, docs/plan/README.md, docs/operations.md]
sources: ["14-audit.md §Q3", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Les deux services sont publiés par une matrice. Une installation peut suivre les alias de version mineure, majeure ou `latest`.

## Problème constaté

Chaque service peut déplacer ses alias avant le succès de l’autre. Cette asymétrie est possible à la lecture du workflow, sans incident stable établi.

## Ce qu'il faut faire

Publier les deux références versionnées puis relire et valider leurs empreintes, version, révision et plateformes amd64 et arm64. Faire dépendre la promotion des deux validations. Promouvoir les manifestes exacts sans reconstruction et contrôler le résultat avant annonce. Décrire le traitement d’une erreur partielle.

## Critères d'acceptation

- [ ] Une construction, publication ou validation manquante ou en échec laisse tous les alias intacts.
- [ ] Une préversion ne déplace aucun alias. Un correctif ancien respecte D-28. Une relance ne fait pas reculer une version supérieure.
- [ ] L’annonce attend les deux services. Les attestations restent attachées et la procédure de reprise vérifie les empreintes des deux côtés.

## Tests à ajouter ou adapter

Simuler les deux ordres de fin, une architecture absente, une mauvaise révision, une publication concurrente, un échec au second déplacement et une relance. Vérifier dépendances des jobs, permissions et sélection des tags hors publication.

## Points d'attention

Deux registres de manifestes ne fournissent pas de transaction commune. Rendre visible la fenêtre résiduelle. Aucun tag réel pour tester, aucune réécriture de version publiée.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q3, Accords).
