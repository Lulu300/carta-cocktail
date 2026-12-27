---
id: C-110
title: "Refuser un fichier racine de casse différente à la place d’une copie recréable d’une photo ancienne, partagée ou de plus de 5 Mio"
phase: C
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-109]
touches: [backend/src/services/backupService.ts, backend/src/services/cocktail/imageVariants.ts, backend/src/routes/backup.test.ts, docs/operations.md, docs/agents/backend.md, docs/plan/tasks/C-115-photos-sharing-reduced-copies.md, docs/plan/tasks/C-116-folder-before-unmakeable-copy.md, docs/plan/tasks/C-117-keep-referenced-photos.md]
sources: []
branch: fix/C-110-root-case-variant-other-copies
pr: 445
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
- Une copie est régénérable quand le rattrapage peut réellement la recréer : au moins une de ses sources disponibles se décode et donne, une fois réduite, une image que le format de la copie accepte (WebP : 16 383 pixels par côté). Pour une copie partagée, examiner toutes les sources disponibles. Une source utilisable suffit, même à côté d’une source illisible.
- Quand aucune source ne permet de recréer la copie, restaurer et préserver le fichier : il est peut-être la seule image utilisable.
- Ne déduire le comportement ni de la seule taille ni de la seule extension. Une photo ancienne ou de plus de 5 Mio peut se décoder ou non.

## Critères d'acceptation

- [x] La décision du propriétaire est consignée.
- [x] Sur un volume où les deux noms entrent en collision, les trois sortes de sources et les trois suffixes reçoivent 400 avant toute bascule, et la base, les photos et les accès (sessions et jetons d’API) sont conservés.
- [x] Sur un volume où les deux noms coexistent, les mêmes cas sont restaurés, le fichier est conservé et la copie recréée.
- [x] Une copie partagée entre une source lisible et une source illisible est traitée comme régénérable.
- [x] Sans source capable de recréer la copie, le fichier est restauré et conservé sur les deux types de volumes.
- [x] `docs/operations.md` et `docs/agents/backend.md` décrivent la nouvelle portée à la place de la limite actuelle.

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

### 2026-12-26 · Première phase, locale et sans Docker

Base `1a7df2eedabfdb818df56ae7f77702ffc5e93651`, code au commit local `0fe05fc9e654b4f5941c97c3c29c06ba09187e85`, Node 26.15.0. Données synthétiques seulement. Ni Docker, ni navigateur, ni banc, ni publication. Les critères restent décochés jusqu’à la vérification réelle.

**Correction.** Une fois les fichiers à plat écrits dans le dossier de préparation, `requireFreeCopyNames` cherche, pour chaque photo référencée, les copies absentes de la racine du ZIP dont le volume trouve pourtant la place occupée. Il refuse avec le message existant `errors.backupPhotoNameCollision` quand un fichier racine l’occupe et qu’une des photos peut faire la copie. Toutes les sources d’une copie partagée sont examinées, une seule suffit. Une photo n’est lue et décodée que si une de ses copies a sa place prise. Les noms tirés de la base servent seulement à lire dans le dossier de préparation, qui ne contient aucun lien. Le dossier de comparaison reçoit des noms de la racine du ZIP.

**Deux lectures de la décision, à relire.**

- **« Peut être recréée » se vérifie en faisant la copie.** Une photo de 400 × 17 000 pixels se décode, mais ses copies dépassent la limite de WebP (16 383 pixels par côté) et le rattrapage n’en fait aucune. S’en tenir au décodage refusait une sauvegarde dont le fichier renommé est peut-être la seule miniature. `canMakeVariants` encode donc les copies manquantes dans l’ordre du rattrapage, jusqu’à la copie prise.
- **Un fichier qui a son propre rôle sous son nom exact n’est pas refusé** : photo référencée, ou copie exacte d’une autre photo. Avec `A.jpg` et `a.png` sur un volume insensible, un seul fichier `A-480.webp` tient les deux places. Le refuser rendrait inutilisable l’export ordinaire de cette instance, et le retirer du ZIP ne servirait à rien : le rattrapage le recréerait. Le comportement reste celui d’avant.

Un fichier de sous-dossier aplati ne déclenche pas le refus (règles de C-107). S’il a un doublon à la racine sous la même autre casse, la restauration est refusée dans les deux ordres du ZIP.

**Extension de `touches`.** `imageVariants.ts` : `canMakeVariants` doit partager le décodeur, l’encodeur et l’ordre du rattrapage.

**Avant et après.** `backup.test.ts` et `imageVariants.test.ts`, 259 cas, sur l’APFS ordinaire et sur une image disque APFS sensible à la casse :

| Service | Volume insensible | Volume sensible |
| --- | ---: | ---: |
| base | 22 échecs (200 au lieu de 400) | 22 échecs (les mêmes) |
| corrigé | 259 réussites | 259 réussites |

Les échecs de la base : six combinaisons de photos pour trois suffixes, une forme Unicode, un doublon en sous-dossier dans deux ordres et l’ordre du rattrapage. **Mesuré** sur le volume insensible : la collision est réelle. **Simulé** sur le volume sensible : `foldSpelling` confond les deux noms, puis le même ZIP est restauré sans simulation. APFS confond toujours les formes Unicode : ce cas est réel sur les deux.

Chaque refus vérifie la base, les octets des photos, la session, un jeton d’API et l’absence de reste. Sur le volume sensible, `skippedFiles = 0`, le fichier garde ses octets et les trois copies retrouvent les leurs après rattrapage. Sans photo utilisable, le fichier est conservé dans les deux modes, pour les trois suffixes. Douze mutations du contrôle sont détectées sur chaque volume.

**Durée.** ZIP de 4 900 fichiers orphelins, base et code corrigé en alternance, neuf imports par cas, machine chargée. Sans place prise, la médiane ne monte pas (1,29 s sur la base, 1,22 s après). Avec une place prise et une photo illisible, elle passe de 1,20 à 1,68 s : c’est le prix du dossier de comparaison.

**Contrôles backend.** Typecheck, lint, format, build, `db:check` et `contracts:generate` sans différence. 2 874 tests sur 110 fichiers passent, les trois cas `scripts/performance` écartés. Couverture : lignes 99,63 % (4425/4441), branches 96,50 % (2537/2629), fonctions 99,50 % (1218/1224), instructions 99,11 % (5034/5079). Lignes modifiées : 25/25. Rapport qualité : production 92 → 92, tests 22 → 22, aucun nouveau constat. 93 tests Node hors Docker et `build.mjs --check` passent. Frontend inchangé, sans mesure.

**Tailles et scores ESLint (lignes / score).** `backupService.ts` passe de 1 014 / 10 à 1 034 / 10, `imageVariants.ts` de 280 / 9 à 300 / 9, `backup.test.ts` de 3 465 / 9 à 3 626 / 9. `requireFreeCopyNames` passe de 13 / 3 à 30 / 5, `canMakeVariants` 15 / 4. Le diff dépasse 200 lignes par les tests, qui croisent photos, suffixes et volumes.

**Limites.** Une sauvegarde acceptée jusqu’ici peut recevoir 400, comme décidé. Les volumes montés par Docker et les systèmes de fichiers autres qu’APFS n’ont pas été essayés. Seul `verify --targeted --dry-run` a été lancé. [C-114](C-114-backup-read-error-invalid.md) n’est pas traitée.

**Reprise.** Sur signal du coordinateur : `verify --targeted`, publication, puis `verify --full` et relecture indépendante.

### 2026-12-26 · Relecture intermédiaire

La relecture de `9967bb3ca38d409716784ab5805f479d352650cc` ne trouve aucun défaut dans le code. Le coordinateur retient les deux lectures de la décision. Le code de production ne change pas.

1. **Hauteur WebP.** Le guide faisait porter la limite de 16 383 pixels sur la photo. Elle porte sur la copie réduite. La règle de « Ce qu’il faut faire » disait « se décode » : elle dit maintenant ce que le code vérifie.
2. **Miniature de l’autre recette.** Le guide décrit l’effet, la limite du fichier déjà légitime et un remède par l’application, à partir des deux originaux mis à l’abri. Il ne conseille ni renommage à la main ni simple restauration.
3. **Témoin ajouté.** Une photo de 1 200 × 17 000 pixels (20,4 Mpx, pour 100 Mpx admis) donne une copie `-960.webp` de 960 × 13 600. Un fichier à sa place reçoit bien 400.

**Extension de `touches`** à deux fiches, aucune n’existait pour ces sujets et les deux identifiants étaient libres dans les références et worktrees locaux, sans fetch :

- [C-115](C-115-photos-sharing-reduced-copies.md) : photos différentes qui partagent leurs copies ;
- [C-116](C-116-folder-before-unmakeable-copy.md) : dossier de C-107 à la place d’une copie impossible à créer.

**Preuves.** `backup.test.ts` et `imageVariants.test.ts` : 260 réussites sur l’APFS insensible, 260 sur l’image APFS sensible. Le nouveau témoin échoue, et lui seul parmi les quatre cas de hauteur, si le contrôle porte sur la hauteur de la photo (mutation temporaire, volume insensible). Typecheck, ESLint et format des fichiers changés, plan, liens et 33 tests Node des documents passent. La couverture n’est pas remesurée : la production est identique à `0fe05fc9e654b4f5941c97c3c29c06ba09187e85`.

**Pour la PR.**

- Tailles : `backupService.ts` 1 034 lignes, le contrôle reste avec l’extraction dont il partage l’état. `backup.test.ts` 3 645 lignes, les cas croisent photos, suffixes et volumes avec les aides de C-107.
- Limites des tests : collision réelle sur APFS insensible, simulée sur APFS sensible. Ni montage Docker, ni autre système de fichiers, ni navigateur. Aucun cas n’échoue pendant la lecture de la photo dans ce contrôle.
- Écart avec C-109 : une photo moderne lisible, mais dont la copie est impossible à encoder, passe de 400 à 200. Un vrai WebP ne peut pas être aussi haut, il faut un autre format renommé en `.webp`.

**Pour les notes de version.** Sur un volume qui confond deux noms, une sauvegarde acceptée jusqu’ici peut recevoir HTTP 400 si un fichier à la racine de `uploads/` prend la place d’une copie réduite à recréer. Cela vaut maintenant aussi pour les photos anciennes, de même radical ou de plus de 5 Mio. Les données en place sont conservées. Aucune action de mise à niveau.

### 2026-12-26 · Perte d’une photo principale : fiche séparée

La sonde de C-115 montre que `removeImageFile('old.jpg')` supprime la photo principale d’une autre recette nommée `old-480.webp`. Ce comportement est antérieur à C-110, qui ne touche pas à la suppression. À la demande du coordinateur, il est suivi par [C-117](C-117-keep-referenced-photos.md), en priorité haute. C-115 garde le seul diagnostic de l’affichage.

**Extension de `touches`** à cette fiche. L’identifiant est libre dans les références et worktrees locaux, et, par lecture de l’API GitHub sans fetch, sur `develop`, dans les branches et dans les 443 PR.

**Guide.** L’avertissement de `docs/operations.md` précède maintenant toute manipulation. Les photos principales sont enregistrées et ouvertes hors de l’instance avant de remplacer ou supprimer quoi que ce soit. La recette de `old-480.webp` est traitée avant celle de `old.jpg`. Ce remède est vérifié par lecture de `setImage` et `removeImageFile`, sans être exécuté. Aucun code ni test ne change.

### 2026-12-26 · Intégration et clôture

**Base.** `develop` à `02538bc16a2469763622bfc1e364193d116d1b31` (PR [#444](https://github.com/Lulu300/carta-cocktail/pull/444)) intégré par fusion dans `c6ecd65c9c2231e6388182ef4ba80c68d138afa9`, sans conflit ni fichier commun. Le diff de C-110 est identique octet pour octet à celui d’avant la fusion. Aucune correction n’a été nécessaire.

**Preuves APFS rejouées sur la fusion.** `backup.test.ts` et `imageVariants.test.ts`, 260 cas :

| Service | Volume insensible | Volume sensible |
| --- | ---: | ---: |
| base | 23 échecs | 23 échecs (les mêmes) |
| corrigé | 260 réussites | 260 réussites |

Le 23e échec de la base est le témoin de 1 200 × 17 000 pixels, ajouté après la première mesure. Les douze mutations sont détectées sur chaque volume.

**Physique ou simulé, pour ces 23 refus.**

- Volume insensible, celui du Mac : les 23 collisions sont physiques.
- Volume sensible, une image disque APFS : les 22 collisions de casse sont simulées par `foldSpelling`, celle des formes Unicode est physique. La coexistence des deux noms y est physique : le même ZIP est restauré sans simulation, pour toutes les combinaisons de photos et de suffixes.
- CI sous Linux : casse et Unicode sont simulées, la coexistence est physique.

**Contrôle ciblé.** `verify C-110 --targeted --json` sur `c6ecd65c9c2231e6388182ef4ba80c68d138afa9`, arborescence propre, réussi au premier essai, sans chemin hors `touches`. 2 959 tests backend sur 111 fichiers, sans exclusion, parité Compose, Smoke et Playwright. Requêtes sur 600 par pile, sans réponse comprises, aucun 429 :

| Profil | Tests | Requêtes (sans réponse) | Libres |
| --- | ---: | ---: | ---: |
| `chromium-main` | 28 | 361 (0) | 239 |
| `chromium-menus` | 10 | 186 (2) | 414 |
| `chromium-public` | 22 | 345 (1) | 255 |
| `mobile` | 22 | 347 (0) | 253 |

**Limites.** Les piles isolées tournent sur le disque Linux d’une machine virtuelle : aucun volume monté depuis un Mac ou un autre système de fichiers n’a été essayé. Aucun parcours Playwright ne rejoue ce refus, il est couvert par les tests de la route. Pour [C-117](C-117-keep-referenced-photos.md), seule la suppression par appel direct de `removeImageFile` est prouvée, le reste est déduit par lecture.

PR [#445](https://github.com/Lulu300/carta-cocktail/pull/445) vers `develop`, label `fix`. Les notes de version sont plus haut. Aucune action de mise à niveau.

**Reste ouvert.** [C-115](C-115-photos-sharing-reduced-copies.md), [C-116](C-116-folder-before-unmakeable-copy.md) et [C-117](C-117-keep-referenced-photos.md), sans code ici.

La vérification complète porte sur la tête qui contient cette entrée. Son résultat est dans la PR avec la CI. La relecture indépendante de cette tête reste à faire.
