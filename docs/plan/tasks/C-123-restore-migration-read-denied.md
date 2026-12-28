---
id: C-123
title: "Signaler un refus d’accès aux migrations pendant la validation d’une restauration"
phase: C
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-122, C-98]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts, backend/src/services/backupService.test.ts, docs/operations.md]
sources: []
branch: fix/C-123-restore-migration-read-denied
pr: 482
---

## Contexte

Sur `POST /api/backup/import`, [`validateDatabase`](../../../backend/src/services/backupService.ts) compare le schéma de la base extraite à la dernière migration livrée avec l’application. [C-122](C-122-restore-migration-read-diagnostic.md) a isolé une panne de lecture du serveur. [C-98](C-98-restore-foreign-keys.md) intervient dans cette même validation. Attendre la fin des deux tâches pour éviter de modifier les mêmes fichiers en parallèle.

## Problème constaté

Sur `991b3692`, les tests de C-122 ont soumis un ZIP sain en français et en anglais. Le dossier des migrations existait, mais l’espion sur `readdirSync` a levé `EACCES` au premier appel de `latestAppMigration`, avant la préparation des photos. Le serveur a répondu 400 avec `errors.invalidBackup`, sans trace du refus d’accès dans la console. Le second appel dans `replaceLiveData` n’a pas été atteint. Une fois la panne levée, la restauration du même ZIP a réussi.

## Ce qu'il faut faire

Traiter ce refus d’accès précis comme une panne du serveur. Réutiliser la réponse HTTP 500 traduite `errors.serverError`. Consigner dans le journal interne le refus d’accès (`EACCES`) lors de l’énumération des migrations pendant la validation, avant toute bascule. Écarter les données privées du journal et tout détail interne de la réponse.

Dans le [guide d’exploitation](../../operations.md#contrôler-la-restauration-et-reprendre-après-un-refus), expliquer en français comment reconnaître ce motif pour la tentative concernée, faire rétablir les droits du compte du backend sur le dossier des migrations puis relancer manuellement l’import du même ZIP. Conserver les précautions en cas de 500 sans motif identifié.

## Critères d'acceptation

- [x] Pour cette panne sur une archive saine, la réponse 500 contient uniquement le champ `error` traduit en français ou en anglais. Le journal interne identifie l’opération, l’accès refusé et le stade avant bascule sans donnée privée.
- [x] La base active, les photos, les sessions, les jetons d’API et les copies de secours restent intacts. Le nettoyage retire les fichiers temporaires et libère le verrou de restauration.
- [x] Aucune nouvelle tentative automatique. Après rétablissement des droits, un nouvel import explicite du même ZIP réussit. Le guide décrit cette reprise.
- [x] Un ZIP mal formé, une base invalide, un schéma trop récent (`errors.backupSchemaTooNew`) et des clés étrangères rompues conservent leurs réponses 400 et leurs diagnostics respectifs.

## Tests à ajouter ou adapter

Adapter d’abord le diagnostic bilingue de C-122 dans [backup.test.ts](../../../backend/src/routes/backup.test.ts). Conserver la preuve de l’échec des nouvelles assertions sur la réponse et le journal avant correction, puis de leur réussite. Exporter une base SQLite et une photo synthétiques. Préparer un état actif distinct. Faire lever `EACCES` par l’espion sur `readdirSync` uniquement à la première énumération du dossier présent, relayer les autres lectures et rétablir les espions après chaque cas. Vérifier qu’une seule énumération a eu lieu avant le refus, sans préparation des photos ni second appel.

Comparer l’identité et les lignes de la base active, les octets des photos, les accès par session et jeton, le plancher des sessions et les copies de secours. Vérifier la suppression du ZIP reçu, de la base extraite, de ses annexes et des dossiers temporaires. Lever la panne et demander un nouvel import des mêmes octets. Vérifier la libération du verrou, le succès HTTP 200, les données et photos restaurées et la révocation des anciens accès.

Conserver les témoins de contenu invalide, dont l’en-tête, l’intégrité et les tables obligatoires, ainsi que les cas de dossier absent ou vide dans [backupService.test.ts](../../../backend/src/services/backupService.test.ts).

## Points d'attention

Ne modifier ni les permissions ni le contenu du dossier réel. Un dossier absent renvoie `null` sans énumération. Laisser inchangés ce cas, le second appel de `latestAppMigration` et le traitement des autres erreurs SQLite ou Prisma. Préserver la distinction entre panne de lecture du ZIP et contenu invalide de [C-114](C-114-backup-read-error-invalid.md), ainsi que les protections et diagnostics de [C-121](C-121-restore-external-writer.md) en cas de verrou externe avec ou sans WAL.

## Journal

- 2026-12-28 — Accord explicite du propriétaire pour un correctif distinct du diagnostic C-122. Si la première énumération des migrations échoue avec `EACCES` pendant la validation d’une archive saine, répondre 500 avec `errors.serverError` traduit, journaliser le motif précis en interne et laisser l’administrateur réessayer manuellement. Les archives invalides gardent leur 400. Un autre auteur prendra ce correctif après C-98, dans son propre worktree et sa propre PR.

### 2026-12-28 · Correctif local soumis à relecture

Sur `7a0cc702`, les deux tests adaptés de C-122 échouent avant correction. En français et en anglais, le serveur répond 400 avec `errors.invalidBackup` et aucun appel à `console.error`. Après correction, le gestionnaire commun répond 500 avec le seul champ `error` traduit et journalise une fois `Restore validation failed before replacement: access denied listing migrations (EACCES)`, sans reprendre le chemin ni l’exception d’origine.

L’espion relève une seule énumération, sans création du dossier de préparation des photos ni déconnexion de la base active. L’inode, la ligne du cocktail, les octets de la photo, les accès par session et jeton, la liste des copies de secours et l’absence de plancher des sessions restent inchangés. Le ZIP reçu, la base extraite et ses annexes ne subsistent pas. Seul le nouvel import explicite des mêmes octets atteint les deux lectures, restaure le cocktail et sa photo (200) et révoque les anciens accès (401).

Les témoins conservent les refus 400 pour le contenu invalide, le schéma trop récent et les clés étrangères rompues. Le traitement de `EIO`, du dossier absent ou vide, de la lecture du ZIP et des verrous DELETE et WAL reste inchangé. Le guide décrit la reprise manuelle et les précautions si le motif du 500 reste inconnu. Validation complète et publication en attente.

### 2026-12-28 · Validation ciblée et PR 482

Sur `5a1097def0fb67ff861f07e08b3fd4afb906e87c` propre, base `7a0cc70269ba2121fc144b3ac9fd220457a14a69`, les 24 commandes ciblées réussissent. La suite backend sans filtre compte 3 353 succès, dont le test d’export avec une photo synthétique illisible. Six cas exigent un volume sensible à la casse et sont ignorés localement. Les deux passages Smoke et les 86 tests Playwright, préparations comprises, réussissent.

| Profil | Tests | Requêtes totales | Dont sans réponse | Libres sur 600 | HTTP 429 |
|---|---:|---:|---:|---:|---:|
| chromium-main | 32 | 442 | 5 | 158 | 0 |
| chromium-menus | 10 | 186 | 0 | 414 | 0 |
| chromium-public | 22 | 345 | 1 | 255 | 0 |
| mobile | 22 | 346 | 0 | 254 | 0 |

La relecture locale précise les limites de la preuve. Le journal peut inclure la pile applicative de la nouvelle erreur. Les tests comparent les noms des copies de secours et constatent l’absence du plancher des sessions. Le refus précède toute écriture dans le dossier des copies. Les témoins d’archive invalide isolent chaque défaut. Un refus d’accès simultané peut interrompre la validation avant le contrôle de version ou des clés étrangères.

La [PR 482](https://github.com/Lulu300/carta-cocktail/pull/482) vers `develop` rassemble les résultats de la validation complète, de la CI et de la relecture à actualiser sur la tête finale. Aucune action de mise à niveau.
