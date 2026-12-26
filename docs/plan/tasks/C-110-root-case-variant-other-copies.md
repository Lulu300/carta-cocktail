---
id: C-110
title: "Décider du sort d’un fichier racine de casse différente à la place d’une copie de photo ancienne, partagée ou de plus de 5 Mio"
phase: C
lane: backend
criticite: basse
effort: S
status: blocked
owner: mixed
depends_on: [C-109]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts, docs/operations.md]
sources: []
branch:
pr:
---

## Contexte

[C-109](C-109-root-case-variant-takes-copy-slot.md) refuse la restauration quand un fichier à la racine du ZIP prend, sur le volume cible, la place d’une copie régénérable au sens de [C-107](C-107-nested-namesake-regenerable-variant.md) : un seul original moderne, qui se décode et tient dans 5 Mio. La décision du propriétaire porte sur cette seule classe.

## Problème constaté

**Sonde du 2026-12-26**, sur le code de C-109, avec un export réel, des images synthétiques et une copie renommée en majuscules avant l’export. Les copies au nom exact manquent dans le ZIP.

Sur un volume insensible à la casse, l’import répond 200 avec `skippedFiles = 0`, et le rattrapage tient le fichier renommé pour la copie. Le résultat est le même pour les trois suffixes et pour :

- une photo ancienne (`old.jpg`) ;
- une photo moderne qui partage son radical avec une photo ancienne ;
- une photo moderne qui dépasse 5 Mio d’un octet. L’application n’en écrit pas de cette taille.

Sur un volume sensible à la casse, le fichier est conservé et la vraie copie est recréée dans les neuf cas.

Le rattrapage sait recréer ces copies : il ne regarde ni l’âge de la photo, ni le partage, ni la taille. Pour une photo illisible, il ne le peut pas, et le fichier renommé est peut-être la seule image utilisable.

## Ce qu'il faut faire

**Décision attendue du propriétaire.** Pour ces photos, quand elles se décodent :

- refuser aussi la restauration (HTTP 400) avant toute bascule, comme C-109 ;
- ou garder le comportement actuel, déjà décrit dans [docs/operations.md](../../operations.md).

Le refus rejette des sauvegardes acceptées aujourd’hui. L’acceptation laisse le fichier renommé servi à la place de la copie, comme il l’est déjà sur une instance d’origine au volume insensible.

## Critères d'acceptation

- [ ] La décision du propriétaire est consignée.
- [ ] Si le refus est choisi, les trois suffixes et les trois sortes de photos sont couverts sur les deux types de volumes, et les données en place sont conservées.
- [ ] Une photo illisible reste restaurée avec ses fichiers dans tous les cas.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), adapter le cas « still restores a root file alone in another case ».

## Points d'attention

Ne rien écrire à partir d’un nom lu dans la base. Une photo ancienne peut porter un nom quelconque : ne pas en faire un chemin sans contrôle.

## Journal

### 2026-12-26 · Découverte pendant C-109

Cas signalé comme possible par la relecture de C-107, puis reproduit pendant C-109. Aucun code écrit.

**Question à poser au propriétaire.** Sur un disque qui ne distingue pas les majuscules, faut-il refuser aussi la restauration (HTTP 400) quand le fichier renommé prend la place d’une miniature d’une photo ancienne, partagée ou de plus de 5 Mio, ou garder le comportement actuel ?

**Reprise.** Quand le propriétaire a choisi, puis que [C-109](C-109-root-case-variant-takes-copy-slot.md) est intégrée.
