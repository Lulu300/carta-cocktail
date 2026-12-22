---
id: B-27
title: "Vérifier le dossier des photos de test sur un chemin normalisé"
phase: B
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [D-54]
touches: [backend/src/routes/cocktails.test.ts, backend/src/test/setup.ts, docs/plan/tasks/B-29-guard-test-upload-cleanups.md]
sources: ["12-mesures.md §Résultats sur la révision auditée"]
branch: feature/B-27-normalized-test-upload-path
pr: "#385"
---

## Contexte

Le test de remplacement de photo vérifie que le dossier de destination appartient au répertoire temporaire.

## Problème constaté

Un double séparateur dans TMPDIR a donné un faux échec. La comparaison de préfixes ne distingue pas non plus deux noms de répertoires voisins.

## Ce qu'il faut faire

Vérifier la relation entre chemins normalisés, en conservant la preuve que la photo a réellement été écrite dans le répertoire de la suite.

## Critères d'acceptation

- [x] Le test réussit avec ou sans séparateur redondant.
- [x] Un autre dossier de même préfixe et le dossier uploads du dépôt sont refusés par le contrôle.

## Tests à ajouter ou adapter

Tester les cas de chemin avec des chaînes ou des dossiers jetables, sans écrire ailleurs. Exécuter le test de remplacement avec deux formes de TMPDIR.

## Points d'attention

Ne jamais affaiblir l’isolation afin de rendre un test vert.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-22 — Phase légère : le contrôle exige désormais un enfant direct du répertoire temporaire, sur chemins normalisés ; la présence effective de la photo reste vérifiée. `setup.ts` n'a pas eu à changer et `touches` n'est pas étendu. Test de remplacement avec TMPDIR à double séparateur : échec avant, réussite après ; réussite avant et après avec la forme simple. Restent l'intégration de la base à jour et la validation complète.
- 2026-12-22 — Retour de relecture : le parent direct ne distinguait pas deux dossiers du même répertoire temporaire. `setup.ts` publie désormais le dossier qu'il crée dans `CARTA_TEST_UPLOAD_DIR` et `emptyUploadDir` de `cocktails.test.ts` refuse tout autre dossier avant suppression. Les nettoyages de `backup.test.ts` et `imageVariants.test.ts` ne sont pas couverts : fiche B-29 créée et ajoutée à `touches` pour ce suivi.
- 2026-12-22 — `develop` (be9881f7) intégré. Ajout d'une assertion sur la condition d'enfant direct : bon dossier de suite, mauvais parent. Sous Node 26, les tests ciblés (31 réussis, 103 ignorés) passent avec TMPDIR simple et à double séparateur ; `verify.mjs B-27 --targeted` réussit. Critères cochés, fiche terminée ; le bilan `--full` sur le commit final est consigné dans la PR.
