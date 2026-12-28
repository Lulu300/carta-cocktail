---
id: C-116
title: "Ne pas refuser un dossier à la place d’une copie que le rattrapage ne peut pas créer"
phase: C
lane: backend
criticite: basse
effort: S
status: review
owner: agent
depends_on: [C-110]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts]
sources: []
branch: fix/C-116-folder-before-unmakeable-copy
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

### 2026-12-28 · Correction locale et témoins synthétiques

Base `00f4357edba4cb8df5ba68472859e0e0cc0ff6d9`, code et tests `5a815c16ba624d95903f88bab4e60abfe705da30`, Node 26.15.0. Aucune installation ni archive réelle examinée.

**Avant modification du service.** Le JPEG de 400 × 17 000 se décode. Le rattrapage échoue sur le premier WebP manquant, même si celui de 960 px est déjà fourni et qu’il commence donc par celui de 480 px. Pour 960 × 17 000, le premier WebP échoue aussi, mais si son chemin existe, le rattrapage produit le second en 480 × 8 500 et le JPEG. Il saute même un dossier au chemin final. Quatre imports témoins reçoivent à tort 400 sur la base. Avec les sept tests définitifs, un cinquième échec apparaît à la reprise quand seul le dossier au chemin de 960 px reste.

**Coût et choix.** Sur ces deux images, une observation par cas donne 15 à 20 ms pour `canMakeVariants` en échec et 102 à 111 ms pour la copie de 480 px réalisable. Sur 1 200 × 17 000, les deux WebP prennent 383 ms, contre 32 ms pour le décodage seul. Ces durées locales ne prédisent pas celles d’un import complet. Le contrôle réutilise C-110 et ne lit la photo qu’en présence d’un dossier en conflit. Il peut refaire un encodage si plusieurs dossiers occupent des chemins finaux. Ce coût ciblé permet de lever les refus injustifiés sans changer le rattrapage.

**Correction.** `requireRoomForCopies` vérifie les copies manquantes dans l’ordre jusqu’à celle dont le chemin final ou temporaire est occupé. Une copie déjà présente dispense de vérifier son `.partial`. Après un échec au chemin final, les copies suivantes restent à vérifier puisque le rattrapage saute ce dossier. Après un échec sur une copie absente, il s’arrête. Le refus reste antérieur à la bascule dès qu’une source peut faire la copie.

**Résultats locaux.** Les sept cas passent. Les imports acceptés conservent les octets des originaux, homonymes et copies, avec `skippedFiles = 0`. Les refus préservent la base, les photos, la session et le jeton d’API. La reprise sans obstacle au chemin de 480 px produit le WebP attendu. Les tests de la route, du service, des variantes et du partage public donnent 432 réussites, dont les diagnostics C-98, C-114, C-121 et C-123. Un test d’export qui change les permissions d’un fichier est exclu. Couverture limitée à `backupService.ts`, 508/512 lignes et 9/9 lignes modifiées.

Format, contrôle de format, types, lint et compilation backend passent. Le service passe de 1 298 à 1 295 lignes et le fichier de tests de 4 842 à 4 901. Le score ESLint de `requireRoomForCopies` passe de 4 à 9. Aucun nouveau score supérieur à 10.

**Reprise.** Sur signal du coordinateur, vérification ciblée réelle, publication puis vérification complète et relecture indépendante sur la tête à publier. Cette phase locale se limite aux simulations de `verify`, sans pile, banc, navigateur ni Docker. Les critères restent ouverts.
