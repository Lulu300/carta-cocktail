---
id: C-108
title: "Répondre 400 à la restauration d’un ZIP contenant deux entrées de même nom"
phase: C
lane: backend
criticite: basse
effort: S
status: review
owner: agent
depends_on: [C-107]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts, docs/plan/tasks/C-110-root-case-variant-other-copies.md, docs/plan/tasks/C-114-backup-read-error-invalid.md]
sources: []
branch:
pr:
---

## Contexte

La restauration refuse une archive invalide avec HTTP 400 (`errors.invalidBackup`) et conserve les données en place. `openArchive` traduit les erreurs levées à l’ouverture du ZIP, et `readEntry` celles de la décompression.

## Problème constaté

**Découverte pendant [C-107](C-107-nested-namesake-regenerable-variant.md), le 2026-12-26.** Un ZIP dont deux entrées portent exactement le même nom reçoit HTTP 500. `adm-zip` 0.6 ouvre l’archive, puis lève `ADM-ZIP: Duplicate entry name` au premier `getEntries()`. Cet appel se trouve dans `checkArchive`, hors du traitement d’erreur d’`openArchive`.

Le code est identique avant C-107. L’erreur survient avant toute écriture : la base et les photos ne sont pas remplacées. L’export de l’application ne produit pas de noms en double, le cas demande donc un ZIP fabriqué ou modifié.

## Ce qu'il faut faire

Traiter cette erreur comme les autres archives illisibles : HTTP 400 `errors.invalidBackup`, sans changer la réponse des ZIP valides.

## Critères d'acceptation

- [ ] Un ZIP avec deux entrées de même nom reçoit HTTP 400, et la base, les photos et la session en place sont conservées.
- [ ] Les archives valides et les trois plafonds de [C-69](C-69-backup-restore-limits.md) ne changent pas.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), construire l’archive en renommant une entrée dans les octets du ZIP, comme le fait `withRawEntryName`. Vérifier le statut et les données en place.

## Points d'attention

Ne pas envelopper toute la restauration dans un `catch` qui transformerait une erreur d’entrée ou de sortie en 400.

## Journal

### 2026-12-26 · Première phase locale

**Correction.** `openArchive` appelle `getEntries()` dans son traitement d'erreur. `adm-zip` ne lit la table des entrées qu'à ce premier appel, depuis les octets déjà en mémoire : aucune erreur d'écriture ni conflit n'entre dans ce `catch`. L'ordre des trois plafonds de C-69 ne change pas.

**Effet voisin.** Un répertoire central illisible passait par le même appel et recevait aussi HTTP 500. Il reçoit maintenant HTTP 400 `errors.invalidBackup`, avec un cas de test.

**Avant et après.** Sur des archives synthétiques, les quatre nouveaux cas (photo, `database.db` et `metadata.json` en double, répertoire central cassé) recevaient 500 avant la correction. Ils reçoivent 400 après. Les cas de doublon vérifient la base, la photo, la session, un jeton d'API, l'absence de copie de secours, de plancher de session et de reste temporaire, puis la restauration de l'archive saine.

**Contrôles locaux (Node 26).** Formatage, lint, types et build du backend réussis. `backup.test.ts` : 197 tests. Suite du backend : 110 fichiers et 2 838 tests. Couverture : 99,11 % des instructions, 96,48 % des branches, 99,50 % des fonctions, 99,63 % des lignes. Lignes modifiées : 3 sur 3. Rapport de maintenabilité : aucun nouveau constat.

**Hors périmètre, à décider par le coordinateur.** Le même `catch` couvre depuis avant cette tâche la lecture du fichier reçu par `new AdmZip(zipPath)` : une erreur d'entrée ou de sortie à ce moment reçoit HTTP 400. Constat par lecture du code, non reproduit et non modifié ici.

**Reste à faire.** Validation complète sous garde (`verify --full`, dont la parité Compose, les images Docker, Smoke et Playwright), PR, relecture indépendante et clôture.

### 2026-12-26 · Décision de C-110 et limite restante

**Extensions de `touches`.** La fiche [C-110](C-110-root-case-variant-other-copies.md) pour y transmettre la réponse du propriétaire, et la nouvelle fiche [C-114](C-114-backup-read-error-invalid.md). Aucun code n’est changé par ces deux ajouts.

**Pas de nouvelle entrée ou sortie.** Lecture d’`adm-zip` 0.6.1 : `getEntries()` analyse le contenu déjà lu en mémoire par le constructeur, et son chemin d’analyse n’appelle pas le système de fichiers. `checkArchive` faisait déjà cet appel en premier. Seul le traitement de ses erreurs change.

**Limite non corrigée ici.** Le `catch` d’`openArchive` couvre toujours la lecture du fichier par le constructeur, comme avant cette tâche : une erreur d’entrée ou de sortie à ce moment reçoit HTTP 400. Une sonde confirme que le constructeur lève `EACCES` sur un fichier sans droit de lecture. La réponse HTTP n’est pas reproduite. Le correctif relève de C-114, identifiant libre au moment de sa création.

La fiche passe en `review` : la validation sous garde, la PR et la relecture restent à faire.
