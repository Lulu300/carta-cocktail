---
id: B-29
title: "Protéger les autres nettoyages du dossier des photos de test"
phase: B
lane: backend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [B-27]
touches: [backend/src/routes/backup.test.ts, backend/src/services/cocktail/imageVariants.test.ts, backend/src/routes/cocktails.test.ts, backend/src/test/]
sources: ["12-mesures.md §Résultats sur la révision auditée"]
branch:
pr:
---

## Contexte

B-27 fait vérifier à `cocktails.test.ts`, avant suppression, que le dossier est celui créé par `setup.ts` (`CARTA_TEST_UPLOAD_DIR`).

## Problème constaté

`backup.test.ts` et `services/cocktail/imageVariants.test.ts` vident `config.uploadDir` sans ce contrôle. Risque conditionnel : si la configuration désignait un autre dossier (réglage de test défaillant ou `UPLOAD_DIR` remplacé), son contenu serait supprimé. Aucune suppression réelle n'a été observée.

## Ce qu'il faut faire

Partager le contrôle de B-27 dans un module de test sans effet de bord et l'appliquer avant ces suppressions.

## Critères d'acceptation

- [ ] Les deux fichiers refusent de vider un dossier autre que celui de la suite.
- [ ] Les trois fichiers utilisent le même contrôle.

## Tests à ajouter ou adapter

Vérifier le refus avec des chaînes et une doublure de suppression, sans écriture hors du dossier de la suite.

## Points d'attention

Ne jamais pointer la configuration de la suite vers un dossier tiers.

## Journal

- 2026-12-22 — Créée pendant la relecture de B-27.
