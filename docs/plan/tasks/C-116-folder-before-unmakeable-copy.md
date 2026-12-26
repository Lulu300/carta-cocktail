---
id: C-116
title: "Ne pas refuser un dossier à la place d’une copie que le rattrapage ne peut pas créer"
phase: C
lane: backend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-110]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts]
sources: []
branch:
pr:
---

## Contexte

Quand une restauration remet des homonymes dans leurs sous-dossiers ([C-107](C-107-nested-namesake-regenerable-variant.md)), `requireRoomForCopies` refuse un dossier placé là où le rattrapage doit écrire une copie. Il considère que toute photo qui se décode donne ses copies.

[C-110](C-110-root-case-variant-other-copies.md) a montré que ce n’est pas toujours vrai et a ajouté `canMakeVariants` pour les fichiers de la racine. La règle des dossiers n’a pas changé.

## Problème constaté

**Prouvé par une sonde du 2026-12-26**, avec le même résultat sur un APFS insensible à la casse et sur un APFS sensible. L’archive contient une photo ancienne de 400 × 17 000 pixels et, dans un dossier nommé `old-480.webp/`, un homonyme d’une copie d’une autre photo. La restauration reçoit 400 (`errors.backupPhotoPathConflict`). Pourtant, le rattrapage de cette photo échoue et ne crée aucune copie : le dossier ne gênait rien.

**Non démontré.** Aucune archive réelle n’est connue. Il faut à la fois une photo très étroite et haute, un dossier créé à la main au nom de sa copie et un homonyme remis en place. Les données en place sont conservées et le guide permet de renommer le dossier.

## Ce qu'il faut faire

Piste, à confirmer avant tout code : utiliser la capacité réelle de créer la copie, comme C-110, au lieu du seul décodage. Abandonner la fiche si le gain ne justifie pas le changement.

## Critères d'acceptation

- [ ] Un dossier à la place d’une copie impossible à créer n’empêche plus la restauration, ou la fiche est abandonnée avec sa raison.
- [ ] Un dossier à la place d’une copie que le rattrapage peut créer, ou de son fichier temporaire, reste refusé avant toute bascule.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), ajouter la photo trop haute aux cas de dossiers existants, avec un témoin dont la copie est possible.

## Points d'attention

Le rattrapage s’arrête à la première copie impossible : tenir compte de l’ordre et des copies déjà présentes, dossier `.partial` compris.

## Journal

### 2026-12-26 · Découverte pendant C-110

Signalé par la relecture intermédiaire de C-110, puis reproduit par une sonde temporaire. Fiche ouverte à la demande du coordinateur. Aucun code écrit.
