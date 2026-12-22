---
id: B-29
title: "Protéger les autres nettoyages du dossier des photos de test"
phase: B
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [B-27]
touches: [backend/src/routes/backup.test.ts, backend/src/services/cocktail/imageVariants.test.ts, backend/src/routes/cocktails.test.ts, backend/src/test/]
sources: ["12-mesures.md §Résultats sur la révision auditée"]
branch: feature/B-29-guard-test-upload-cleanups
pr: "#390"
---

## Contexte

B-27 fait vérifier à `cocktails.test.ts`, avant suppression, que le dossier est celui créé par `setup.ts` (`CARTA_TEST_UPLOAD_DIR`).

## Problème constaté

`backup.test.ts` et `services/cocktail/imageVariants.test.ts` vident `config.uploadDir` sans ce contrôle. Risque conditionnel : si la configuration désignait un autre dossier (réglage de test défaillant ou `UPLOAD_DIR` remplacé), son contenu serait supprimé. Aucune suppression réelle n'a été observée.

## Ce qu'il faut faire

Partager le contrôle de B-27 dans un module de test sans effet de bord et l'appliquer avant ces suppressions.

## Critères d'acceptation

- [x] Les deux fichiers refusent de vider un dossier autre que celui de la suite.
- [x] Les trois fichiers utilisent le même contrôle.

## Tests à ajouter ou adapter

Vérifier le refus avec des chaînes et une doublure de suppression, sans écriture hors du dossier de la suite.

## Points d'attention

Ne jamais pointer la configuration de la suite vers un dossier tiers.

## Journal

- 2026-12-22 — Créée pendant la relecture de B-27.
- 2026-12-22 — Phase légère : la garde de B-27 passe dans `backend/src/test/uploadDir.ts` (contrôle inchangé, référence toujours `CARTA_TEST_UPLOAD_DIR`) et ses tests dans `uploadDir.test.ts`. Les trois sites passent par `removeSuiteUploadDir` ; `backup.test.ts` recrée ensuite le dossier vide au lieu d'en supprimer les entrées une à une. Sous Node 26, les quatre fichiers passent (245 tests) avec TMPDIR simple et à double séparateur. En modifiant temporairement la seule référence, les trois sites refusent la suppression (modification retirée). Restent l'intégration de la base à jour et la validation complète.
- 2026-12-22 — Après l'avis de relecture intermédiaire : ajout d'un test du refus quand `CARTA_TEST_UPLOAD_DIR` manque (vraie valeur de `config.uploadDir`, doublure de suppression jamais appelée, variable restaurée).
- 2026-12-23 — `develop` (3f4b7dcc) intégré par fusion (30954c05). Sous Node 26, `verify.mjs B-29 --targeted` réussit sur ce commit. Critères cochés, fiche terminée ; le bilan `--full` sur le commit final est consigné dans la PR.
