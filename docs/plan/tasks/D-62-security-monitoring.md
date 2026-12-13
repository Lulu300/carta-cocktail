---
id: D-62
title: "Surveiller les dépendances de développement et les images"
phase: D
lane: ci
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [D-54]
touches: [.github/workflows/security.yml, .github/workflows/release.yml, .github/scripts/, docs/agents/security.md]
sources: ["10-workflow.md §Sécurité"]
branch: chore/D-62-security-monitoring
pr: 360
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

- [x] L’audit de production reste bloquant au seuil actuel. Les nouveaux contrôles sont informatifs et distinguent absence de résultat et absence d’alerte.
- [x] Un avis partagé par deux paquets conserve ses deux périmètres. Les exceptions expirées réapparaissent.
- [x] Les actions sont épinglées par empreinte. Les analyses de PR ne reçoivent aucun secret de diffusion.

## Tests à ajouter ou adapter

Tester la synthèse avec rapports fictifs de production et de développement, outil indisponible et exception expirée. Vérifier sur image locale et en simulation que la vérification n’effectue aucune publication.

## Points d'attention

Pas de bascule de CodeQL, de modification des règles ou de publication de détails sensibles. Les changements de versions relèvent de PR distinctes.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-13 · [PR #360](https://github.com/Lulu300/carta-cocktail/pull/360). Les trois audits complets distinguent production, développement et nouveaux noms de dépendances. Seule la comparaison sur `main`, planifiée ou manuelle, lit les alertes Dependabot. La PR a bien ignoré ce job. Les seuils bloquants de la CI restent inchangés.
- 2026-12-13 · La diffusion attend le bilan informatif des images de test `linux/amd64` exportées depuis le cache CI. Le contrôle compare la plateforme et le digest du manifeste OCI à ceux lus par Grype. Les exceptions privées expirent à minuit UTC. Les résultats absents sont signalés sans exposer de détail sensible.
- 2026-12-13 · Les neuf tests hors ligne et la vérification ciblée passent. Le rapprochement privé des trois paquets et le contrôle de deux archives locales `linux/arm64` confirment les parcours réels sans publication. Le bilan complet et la relecture du dernier commit seront consignés dans la PR.
