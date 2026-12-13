---
id: D-62
title: "Surveiller les dépendances de développement et les images"
phase: D
lane: ci
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [D-54]
touches: [.github/workflows/security.yml, .github/workflows/release.yml, .github/scripts/, docs/agents/security.md]
sources: ["10-workflow.md §Sécurité"]
branch:
pr:
---

## Contexte

Les audits de production bloquent les alertes hautes et critiques. Le périmètre de développement et les images exigent aussi un suivi.

## Problème constaté

La CI de production peut rester verte lorsqu’un avis concerne un outil de build ou un navigateur de test.

## Ce qu'il faut faire

1. Comparer les alertes déjà couvertes par Dependabot avec un audit npm complet des trois paquets. Produire un bilan périodique et à la demande en distinguant production, développement et dépendances ajoutées.
2. Analyser les images de test avant diffusion et identifier la plateforme et le digest contrôlés. Réutiliser les artefacts existants quand c’est possible, sans publier d’image supplémentaire.
3. Documenter la gestion des exceptions avec justification, responsable et date d’expiration ainsi que le canal privé de traitement.

## Critères d'acceptation

- [ ] L’audit de production reste bloquant au seuil actuel. Les nouveaux contrôles sont informatifs et distinguent absence de résultat et absence d’alerte.
- [ ] Un avis partagé par deux paquets conserve ses deux périmètres. Les exceptions expirées réapparaissent.
- [ ] Les actions sont épinglées par empreinte. Les analyses de PR ne reçoivent aucun secret de diffusion.

## Tests à ajouter ou adapter

Tester la synthèse avec rapports fictifs de production et de développement, outil indisponible et exception expirée. Vérifier sur image locale et en simulation que la vérification n’effectue aucune publication.

## Points d'attention

Pas de bascule de CodeQL, de modification des règles ou de publication de détails sensibles. Les changements de versions relèvent de PR distinctes.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
