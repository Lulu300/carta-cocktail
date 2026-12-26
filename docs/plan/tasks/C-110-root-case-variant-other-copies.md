---
id: C-110
title: "Refuser un fichier racine de casse différente à la place d’une copie recréable d’une photo ancienne, partagée ou de plus de 5 Mio"
phase: C
lane: backend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-109]
touches: [backend/src/services/backupService.ts, backend/src/services/cocktail/imageVariants.ts, backend/src/routes/backup.test.ts, docs/operations.md, docs/agents/backend.md]
sources: []
branch:
pr:
---

## Contexte

[C-109](C-109-root-case-variant-takes-copy-slot.md) refuse la restauration quand un fichier à la racine du ZIP prend, sur le volume cible, la place d’une copie régénérable au sens de [C-107](C-107-nested-namesake-regenerable-variant.md) : un seul original moderne, qui se décode et tient dans 5 Mio. La décision du propriétaire prise pour C-109 portait sur cette seule classe.

## Problème constaté

**Sonde du 2026-12-26**, sur le code de C-109, avec un export réel, des images synthétiques et une copie renommée en majuscules avant l’export. Les copies au nom exact manquent dans le ZIP.

Sur un volume insensible à la casse, l’import répond 200 avec `skippedFiles = 0`, et le rattrapage tient le fichier renommé pour la copie. Le résultat est le même pour les trois suffixes et pour :

- une photo ancienne (`old.jpg`) ;
- une photo moderne qui partage son radical avec une photo ancienne ;
- une photo moderne qui dépasse 5 Mio d’un octet. L’application n’en écrit pas de cette taille.

Sur un volume sensible à la casse, le fichier est conservé et la vraie copie est recréée dans les neuf cas.

Le rattrapage sait recréer ces copies : il ne regarde ni l’âge de la photo, ni le partage, ni la taille. Pour une photo illisible, il ne le peut pas, et le fichier renommé est peut-être la seule image utilisable.

## Ce qu'il faut faire

**Décision du propriétaire (2026-12-26).** « Étendre le refus HTTP 400 aux trois cas si la miniature peut être recréée, avant tout remplacement ».

Les trois sortes de sources concernées :

- **ancienne** : une photo qui n’a pas la forme des envois actuels (UUID suivi de `.webp`) ;
- **miniature partagée** : une copie que plusieurs photos référencées permettent de recréer, parce qu’elles ont le même radical ;
- **plus de 5 Mio** : une photo qui dépasse la limite d’envoi.

Les trois suffixes : `-960.webp`, `-480.webp` et `-og.jpg`.

- Refuser toute la restauration (HTTP 400) avant toute bascule quand un fichier à la racine du ZIP, de casse différente, occupe effectivement sur le volume cible la place d’une copie régénérable absente sous son nom exact. La base, les photos et les accès (sessions et jetons d’API) en place sont conservés. Le message existant `errors.backupPhotoNameCollision` convient.
- Demander au volume si les deux noms se confondent. Quand ils peuvent coexister, ne rien exclure : restaurer, conserver le fichier et recréer la copie.
- Une copie est régénérable quand le rattrapage peut réellement la recréer : au moins une de ses sources disponibles se décode. Pour une copie partagée, examiner toutes les sources disponibles. Une source lisible suffit, même à côté d’une source illisible.
- Quand aucune source ne permet de recréer la copie, restaurer et préserver le fichier : il est peut-être la seule image utilisable.
- Ne déduire le comportement ni de la seule taille ni de la seule extension. Une photo ancienne ou de plus de 5 Mio peut se décoder ou non.

## Critères d'acceptation

- [x] La décision du propriétaire est consignée.
- [ ] Sur un volume où les deux noms entrent en collision, les trois sortes de sources et les trois suffixes reçoivent 400 avant toute bascule, et la base, les photos et les accès (sessions et jetons d’API) sont conservés.
- [ ] Sur un volume où les deux noms coexistent, les mêmes cas sont restaurés, le fichier est conservé et la copie recréée.
- [ ] Une copie partagée entre une source lisible et une source illisible est traitée comme régénérable.
- [ ] Sans source capable de recréer la copie, le fichier est restauré et conservé sur les deux types de volumes.
- [ ] `docs/operations.md` et `docs/agents/backend.md` décrivent la nouvelle portée à la place de la limite actuelle.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts) :

- couvrir les trois sortes de sources avec les trois suffixes, sur un volume insensible à la casse (réel ou simulé par `foldSpelling`) et sur un volume sensible ;
- à chaque refus, vérifier que la base, les photos, la session et un jeton d’API restent en place ;
- pour le partage, couvrir des sources toutes lisibles, un mélange lisible et illisible, puis des sources toutes illisibles ;
- adapter « still restores a root file alone in another case » : seul le cas sans source lisible reste restauré quand les noms se confondent.

## Points d'attention

- `canMakeCopies` refuse aujourd’hui les photos de plus de 5 Mio. Le rattrapage n’a pas cette limite : ce contrôle ne convient pas tel quel aux trois cas. La limite de l’export et les règles des sous-dossiers de [C-107](C-107-nested-namesake-regenerable-variant.md) ne changent pas, la décision porte sur un fichier de la racine.
- Ne décoder que lorsqu’un fichier occupe la place d’une copie. Les plafonds de [C-69](C-69-backup-restore-limits.md) ne changent pas.
- L’export garde les copies de ces trois sortes de photos. Le conseil de récupération de [docs/operations.md](../../operations.md), écrit pour les copies que l’export omet, est à adapter.
- Ne rien écrire à partir d’un nom lu dans la base. Une photo ancienne peut porter un nom quelconque : ne pas en faire un chemin sans contrôle.

## Journal

### 2026-12-26 · Découverte pendant C-109

Cas signalé comme possible par la relecture de C-107, puis reproduit pendant C-109. Aucun code écrit.

**Question à poser au propriétaire.** Sur un disque qui ne distingue pas les majuscules, faut-il refuser aussi la restauration (HTTP 400) quand le fichier renommé prend la place d’une miniature d’une photo ancienne, partagée ou de plus de 5 Mio, ou garder le comportement actuel ?

**Reprise.** Quand le propriétaire a choisi, puis que [C-109](C-109-root-case-variant-takes-copy-slot.md) est intégrée.

### 2026-12-26 · Décision reçue

**Réponse du propriétaire à la question ci-dessus**, transmise par le coordinateur : « Étendre le refus HTTP 400 aux trois cas si la miniature peut être recréée, avant tout remplacement ».

L’attente est levée : [C-109](C-109-root-case-variant-takes-copy-slot.md) est intégrée (PR [#441](https://github.com/Lulu300/carta-cocktail/pull/441)). La fiche passe en `todo`, `owner: agent`, et dépend de C-109. `docs/agents/backend.md` est ajouté à `touches` : il décrit la portée actuelle du contrôle. Aucun code n’est changé ici.

**Reprise.** Sur une branche et une PR propres, après l’intégration de [C-108](C-108-duplicate-zip-entry-names.md), qui modifie les mêmes fichiers.
