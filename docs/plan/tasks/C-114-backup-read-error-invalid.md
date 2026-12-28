---
id: C-114
title: "Ne pas déclarer une sauvegarde invalide quand la lecture du ZIP reçu échoue"
phase: C
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-108]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts, docs/plan/tasks/C-122-restore-migration-read-diagnostic.md]
sources: []
branch: fix/C-114-backup-read-error-invalid
pr: 475
---

## Contexte

La restauration refuse une archive invalide avec HTTP 400 (`errors.invalidBackup`). Une erreur d’entrée ou de sortie du serveur doit rester une erreur HTTP 500.

## Problème constaté

**Lecture du code, 2026-12-26, pendant [C-108](C-108-duplicate-zip-entry-names.md).** `openArchive` passe un chemin à `adm-zip`, dont le constructeur lit le fichier à l’intérieur du `catch` qui traduit toute erreur en 400. L’administrateur apprend alors que son archive n’est pas une sauvegarde, même si elle est saine.

Le comportement est antérieur à C-108. Une sonde confirme que le constructeur lève `EACCES` sur un fichier sans droit de lecture. La réponse HTTP n’est pas reproduite. L’erreur survient avant toute écriture : les données en place ne sont pas touchées.

## Ce qu'il faut faire

Laisser une erreur de lecture du fichier reçu répondre 500, et garder 400 pour un contenu illisible.

## Critères d'acceptation

- [x] Une erreur de lecture du ZIP reçu répond 500, et la base, les photos et les sessions en place sont conservées.
- [x] Les archives illisibles, dont les noms en double, gardent 400 `errors.invalidBackup`. Les ZIP valides et les trois plafonds de [C-69](C-69-backup-restore-limits.md) ne changent pas.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), simuler l’échec de la lecture et vérifier le statut, les données en place et la suppression du fichier temporaire.

## Points d'attention

Ne pas garder en mémoire une seconde copie de l’archive.

Vu à la lecture, non vérifié : le `catch` de `validateDatabase` traduit lui aussi toute erreur inattendue en 400. L’examiner à part, en distinguant les erreurs SQLite qui signalent un fichier corrompu.

## Journal

### 2026-12-26 · Découverte pendant C-108

Fiche ouverte sur demande du coordinateur. Aucun code écrit.

### 2026-12-28 · Reproduction HTTP et correction locale

**Rouge filtré à 17 h 25 min 42 s, avant le commit des tests `2b9ed2a2`.** Après un export valide, les deux cas injectent `EACCES` à la lecture du ZIP reçu. En français et en anglais, le fichier temporaire a disparu et la restauration répond 400 au lieu de 500. L’échec sur le statut interrompt le test avant le contrôle du corps et des données.

**Vert filtré à 17 h 26 min 13 s, avant le commit du correctif `0a84265a`.** Avec le même filtre, les deux cas obtiennent le 500 générique traduit. Ils vérifient la journalisation de l’erreur, la suppression du ZIP, le cocktail en base, les octets de la photo, la session et le jeton d’API. Aucune copie de secours, aucun plancher de session ni reste de préparation.

**Sur le commit propre `0a84265a`.** `openArchive` lit le fichier après le contrôle de taille et avant le `try`. Le constructeur d’`adm-zip` 0.6.1 utilise directement le tampon reçu. Les erreurs d’analyse du ZIP et de sa table d’entrées, dont les doublons, gardent le 400 `errors.invalidBackup`.

Le passage lancé à 17 h 26 min 26 s sur ce commit donne 480 succès dans dix fichiers backend, dont 372 dans la route avec les plafonds de C-69 et les verrous DELETE et WAL de C-121. Types, formatage et compilation réussis. Lancé en parallèle de Vitest, le premier lint échoue sur `ENOENT` en parcourant un dossier temporaire `.pre-restore-…`. Le nettoyage concurrent est une explication possible. Relancé seul après Vitest, le lint réussit sans changement de code.

### 2026-12-28 · Suites de la relecture locale de `b3e72127`

**Extension de `touches`.** Ajout de [C-122](C-122-restore-migration-read-diagnostic.md) pour isoler le diagnostic du premier appel de `latestAppMigration` dans `validateDatabase`. La lecture du code suggère qu’un échec d’énumération du répertoire des migrations pourrait faire refuser une base saine comme invalide. Aucune reproduction HTTP de cette panne ni modification de cette fonction dans C-114.

### 2026-12-28 · Validation ciblée et PR 475

Après relecture locale de `a4ede57c`, les 24 commandes de la validation ciblée passent sur cette tête propre, avec `00eabcfc` pour base. Le backend compte 3 342 succès et six cas ignorés sur le volume insensible à la casse. Les deux passages Smoke et les 86 tests Playwright réussissent.

| Profil | Tests | Requêtes totales | Dont sans réponse | Libres sur 600 | HTTP 429 |
|---|---:|---:|---:|---:|---:|
| `chromium-main` | 32 | 441 | 0 | 159 | 0 |
| `chromium-menus` | 10 | 188 | 0 | 412 | 0 |
| `chromium-public` | 22 | 345 | 1 | 255 | 0 |
| `mobile` | 22 | 346 | 2 | 254 | 0 |

La [PR 475](https://github.com/Lulu300/carta-cocktail/pull/475) vers `develop`, label `fix`, porte les résultats de la validation complète et de la CI à actualiser sur la tête finale. Aucune action de mise à niveau. La relecture indépendante de cette tête reste à faire.
