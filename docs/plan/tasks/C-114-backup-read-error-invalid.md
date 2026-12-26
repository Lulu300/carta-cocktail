---
id: C-114
title: "Ne pas déclarer une sauvegarde invalide quand la lecture du ZIP reçu échoue"
phase: C
lane: backend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-108]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts]
sources: []
branch:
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
