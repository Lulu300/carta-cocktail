---
id: D-59
title: "Signaler le code inutilisé et les duplications nouvelles"
phase: D
lane: ci
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [D-54]
touches: [scripts/quality/, .github/workflows/quality.yml, docs/agents/quality.md]
sources: ["10-workflow.md §Maintenabilité"]
branch:
pr:
---

## Contexte

La revue a mesuré un seul clone applicatif exact et plusieurs points d’entrée dynamiques signalés à tort comme inutilisés.

## Problème constaté

Un seuil global de duplication peut masquer un nouveau bloc copié. Une suppression automatique casserait des entrées Docker, MCP ou PWA.

## Ce qu'il faut faire

1. Configurer un contrôle reproductible des fichiers, exports et dépendances inutilisés ainsi que des clones. Isoler l’outillage et verrouiller ses versions. Utiliser les essais Knip et jscpd comme référence.
2. Déclarer scripts, workers, imports dynamiques et points d’entrée de test. Séparer tests, production et code généré. Évaluer les nouveaux écarts contre la base du diff et faire apparaître les fonctions modifiées difficiles à maintenir.
3. Publier un bilan informatif avec chemins, motifs, coût et exclusions justifiées.

## Critères d'acceptation

- [ ] Le worker MCP et le script du service worker ne figurent pas dans les suppressions proposées.
- [ ] Un export inutilisé et un bloc copié dans un exemple apparaissent avec leurs emplacements. Un élément simplement utilisé en interne reste distinct d’un fichier mort.
- [ ] La CI existante reste inchangée pour la fusion, sans suppression ni modification automatiques.

## Tests à ajouter ou adapter

Tester avec exemples TypeScript et TSX comportant génération, import dynamique, code de test et duplication nouvelle. Comparer la référence à un diff vide et à un renommage.

## Points d'attention

Mesurer les faux positifs avant d’envisager un blocage. Une similitude textuelle seule ne justifie pas d’extraire un composant.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
