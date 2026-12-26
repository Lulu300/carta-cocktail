---
id: C-108
title: "Répondre 400 à la restauration d’un ZIP contenant deux entrées de même nom"
phase: C
lane: backend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-107]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts]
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
