---
id: B-26
title: "Actualiser minimatch sur les deux arbres concernés"
phase: B
lane: deps
criticite: basse
effort: S
status: done
owner: agent
depends_on: [D-54]
touches: [backend/package-lock.json, frontend/package-lock.json]
sources: ["12-mesures.md §Sécurité et dépendances"]
branch: chore/B-26-minimatch-patch
pr: 353
---

## Contexte

La revue a relevé minimatch 11.0.8 en production côté serveur et dans les outils du client. L’avis GHSA-3924-r96c-gp9w indique 11.0.10 comme premier correctif de cette série.

## Problème constaté

Une mise à jour automatique peut ne viser que le frontend sur main. Le seuil bloquant des audits npm est plus élevé que la gravité de cet avis.

## Ce qu'il faut faire

Relire les PR Dependabot et les versions effectivement verrouillées sur develop. Si nécessaire, actualiser les seuls arbres concernés dans les plages permises. Si les deux sont déjà corrigés, consigner la preuve et éviter une PR de dépendances vide.

## Critères d'acceptation

- [x] Les versions visées ne déclenchent plus cet avis dans les audits complets et de production.
- [x] Le précache public et l’export avec photos fonctionnent comme avant.

## Tests à ajouter ou adapter

Comparer les deux sorties de `npm ls minimatch` et les audits après installation propre. Rejouer le budget du bundle, le contrôle du service worker et l’export suivi de la restauration.

## Points d'attention

Coordonner les lockfiles avec les PR 338 à 340 si elles sont encore ouvertes. Le retrait des surcharges reste dans B-22.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-13 — [PR #353](https://github.com/Lulu300/carta-cocktail/pull/353). Dans les deux fichiers de verrouillage de `develop`, seule l’entrée `minimatch` 11.0.8 passe à 11.0.10. Le changement côté client est identique à celui de la PR #338 sur `main`. Les diffs des PR #339 et #340 s’appliquent sans conflit. Les plages, les surcharges et la copie 5.1.9 de `filelist` restent inchangées.
- 2026-12-13 — Après `npm ci`, `npm ls minimatch` confirme la mise à jour sous `archiver → readdir-glob` et `workbox-build → glob`. L’avis GHSA-3924-r96c-gp9w apparaissait dans les deux audits complets et dans celui de production du serveur. Les quatre audits sont désormais vierges.
- 2026-12-13 — Avant et après la mise à jour, le test d’intégration de sauvegarde restaure à l’identique les originaux JPEG et WebP et régénère leurs six variantes. Le fichier `sw.js` est identique, avec 22 fichiers en précache et un chargement initial de 137,93 ko gzip sur 140.
