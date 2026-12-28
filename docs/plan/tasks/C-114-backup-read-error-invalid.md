---
id: C-114
title: "Ne pas déclarer une sauvegarde invalide quand la lecture du ZIP reçu échoue"
phase: C
lane: backend
criticite: basse
effort: S
status: review
owner: agent
depends_on: [C-108]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts]
sources: []
branch: fix/C-114-backup-read-error-invalid
pr:
---

## Contexte

La restauration refuse une archive invalide avec HTTP 400 (`errors.invalidBackup`). Une erreur d’entrée ou de sortie du serveur doit rester une erreur HTTP 500.

## Problème constaté

**Lecture du code, 2026-12-26, pendant [C-108](C-108-duplicate-zip-entry-names.md).** `openArchive` passe un chemin à `adm-zip`, dont le constructeur lit le fichier à l’intérieur du `catch` qui traduit toute erreur en 400. L’administrateur apprend alors que son archive n’est pas une sauvegarde, même si elle est saine.

Le comportement est antérieur à C-108. Une sonde confirme que le constructeur lève `EACCES` sur un fichier sans droit de lecture. La réponse HTTP n’est pas reproduite. L’erreur survient avant toute écriture : les données en place ne sont pas touchées.

## Ce qu'il faut faire

Laisser une erreur de lecture du fichier reçu répondre 500, et garder 400 pour un contenu illisible.

## Critères d'acceptation

- [ ] Une erreur de lecture du ZIP reçu répond 500, et la base, les photos et les sessions en place sont conservées.
- [ ] Les archives illisibles, dont les noms en double, gardent 400 `errors.invalidBackup`. Les ZIP valides et les trois plafonds de [C-69](C-69-backup-restore-limits.md) ne changent pas.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), simuler l’échec de la lecture et vérifier le statut, les données en place et la suppression du fichier temporaire.

## Points d'attention

Ne pas garder en mémoire une seconde copie de l’archive.

Vu à la lecture, non vérifié : le `catch` de `validateDatabase` traduit lui aussi toute erreur inattendue en 400. L’examiner à part, en distinguant les erreurs SQLite qui signalent un fichier corrompu.

## Journal

### 2026-12-26 · Découverte pendant C-108

Fiche ouverte sur demande du coordinateur. Aucun code écrit.

### 2026-12-28 · Reproduction HTTP et correction locale

Sur `2b9ed2a2`, les deux tests injectent `EACCES` à la lecture du ZIP reçu après un export valide. La restauration répond 400 en français et en anglais. Le fichier temporaire est déjà supprimé dans les deux cas.

Sur `0a84265a`, `openArchive` lit le fichier après le contrôle de taille et avant le `try`. Le constructeur d’`adm-zip` 0.6.1 utilise directement le tampon reçu. Les erreurs d’analyse du ZIP et de sa table d’entrées, dont les doublons, gardent le 400 `errors.invalidBackup`.

Les deux tests obtiennent le 500 générique traduit. Ils vérifient la journalisation de l’erreur, la suppression du ZIP, le cocktail en base, les octets de la photo, la session et le jeton d’API. Aucune copie de secours, aucun plancher de session ni reste de préparation. Les 480 tests de dix suites backend passent, dont les 372 de la route avec les plafonds de C-69 et les verrous DELETE et WAL de C-121. Types, formatage et compilation réussis. Le lint passe seul après un premier échec pendant la suppression d’un dossier temporaire par les tests.

**Examen séparé de `validateDatabase`.** La lecture de l’en-tête précède le `try`. À l’intérieur, le `catch` conserve les `BadRequestError` et convertit toute autre erreur en 400, y compris si la lecture du répertoire des migrations échoue. Une panne de lecture du serveur et un contenu SQLite corrompu demanderaient des traitements distincts. Aucune panne injectée à cette étape, aucun changement de cette fonction.

La validation complète, la PR et la relecture indépendante restent à faire.
