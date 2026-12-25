---
id: C-106
title: "Préserver la variante photo de la racine lors de la restauration d’un ZIP"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [C-100]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts, docs/plan/tasks/C-107-nested-namesake-regenerable-variant.md]
sources: []
branch: feature/C-106-restore-root-photo-variants
pr: 434
---

## Contexte

La relecture de [C-100](C-100-orphan-photo-cleanup.md) (PR #433) a révélé une limite de l’extraction à plat des photos. Deux originaux référencés de même radical, par exemple `U.jpg` et `U.webp` pour un UUID v4 `U`, partagent les mêmes variantes. Une copie peut rester utile si l’un des originaux est illisible.

## Problème constaté

**Reproduction locale.** Sur `fec08362` avec les corrections locales de C-100, un export synthétique contient un JPEG dégradé, un WebP lisible, leurs trois variantes et un autre WebP de contenu distinct sous `uploads/sub/U-480.webp`. Deux ZIP reconstruits à partir du même export ont les mêmes entrées et les mêmes octets décompressés. Après vérification de leur ordre à la relecture, les deux imports renvoient HTTP 200 et `skippedFiles = 1`. Si le sous-dossier précède `uploads/U-480.webp`, ses octets sont restaurés à la place de la variante racine. Dans l’ordre inverse, la bonne variante est restaurée. Les deux originaux et les autres variantes restent identiques. Un passage supplémentaire de `backfillImageVariants` ne crée aucun fichier.

**Lecture du code.** Dans [backupService.ts](../../../backend/src/services/backupService.ts), `extractUploads` réserve aux originaux référencés la protection `shadowsOriginal`. Pour les autres fichiers, `writtenNames` garde la première entrée admise de même nom après aplatissement. La fonction est identique sur `develop` à `6817b160`. Dans [imageVariants.ts](../../../backend/src/services/cocktail/imageVariants.ts), `addMissingVariants` laisse en place les fichiers existants. Le même mécanisme peut donc toucher les variantes `-960.webp` et `-og.jpg`, non reproduites séparément.

## Ce qu'il faut faire

Lors de la préparation de la restauration, donner la priorité à l’entrée ordinaire `uploads/<variante>` d’une photo référencée dans la base du ZIP, indépendamment de l’ordre des entrées. Réutiliser les noms calculés par `derivedVariantNames` et l’inventaire de [photoInventory.ts](../../../backend/src/services/photoInventory.ts). Conserver le décompte des entrées ignorées. Limiter le changement à cette collision à l’extraction.

## Critères d'acceptation

- [x] Dans les deux ordres, la variante racine conserve ses octets après import et rattrapage, y compris si plusieurs originaux la partagent. Chaque homonyme écarté compte une fois dans `skippedFiles`.
- [x] Aucun lien ne fournit les octets d’une photo ni ne prend la priorité sur un fichier ordinaire. Une variante ou un homonyme imbriqué ne remplace jamais un original manquant. Les anciens ZIP sans variantes restent restaurables.
- [x] Les autres doublons entre sous-dossiers conservent la règle de la première entrée admissible. Les plafonds du ZIP comptent toujours les entrées ignorées. Les collisions de noms sur le volume cible restent refusées avant la bascule, sans modifier la base ni les photos en service.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), partir du cas des copies partagées. Créer deux images distinctes, forcer les deux ordres avec `noSort: true`, puis rouvrir les octets sérialisés pour vérifier les chemins, l’ordre et le contenu avant import. Comparer les fichiers restaurés aux octets attendus après `backfillImageVariants`, contrôler les références et le compteur. Couvrir les trois suffixes, les liens à la racine et en sous-dossier, l’absence de variante, l’original manquant, les doublons ordinaires et les collisions de casse ou de normalisation sur la destination. Vérifier la conservation de l’état initial en cas de refus.

## Points d'attention

Préserver l’extraction confinée, le retour arrière et l’aplatissement de [C-05](C-05-backup-robust.md), les trois limites inclusives de [C-69](C-69-backup-restore-limits.md), les contrôles des originaux et la création exclusive de [C-70](C-70-backup-photo-integrity.md), ainsi que l’isolation de la bascule de [C-97](C-97-restore-maintenance.md). Ne jamais écrire à partir d’un chemin de la base ni suivre un lien de l’archive. Travailler sur des données synthétiques isolées.

## Journal

### 2026-12-25 · Première phase, sans Docker

Base `b1ebdf6d`, branche `feature/C-106-restore-root-photo-variants`, Node 26.15.0. Le périmètre reste celui de `touches`.

**Correction.** À l’extraction, l’entrée racine ordinaire d’une copie dérivée d’une photo référencée l’emporte sur ses homonymes imbriqués, quel que soit l’ordre. Les noms viennent de `derivedVariantNames` et des références lues par `referencedPhotos`. Ils sont comparés à l’identique, et non en minuscules comme dans `photoReferences`, pour que la création exclusive continue de refuser les collisions de casse et de normalisation. Une entrée racine qui est un lien ne donne aucune priorité.

**Avant et après.** Sur le code de la base, 2 des 14 nouveaux cas échouent : sous-dossier avant la racine, avec un original puis deux originaux. Après correction, les 115 tests de `backup.test.ts` passent. Trois variantes volontairement fausses de la correction (priorité à tout nom racine, priorité aux liens, homonymes imbriqués toujours écartés) sont chacune détectées.

**Contrôles backend.** Typecheck, lint, format, build, `db:check` et 2673 tests dans 105 fichiers passent. Couverture : lignes 99,62 % (4249/4265), branches 96,43 % (2462/2553), fonctions 99,48 % (1159/1165), instructions 99,09 % (4829/4873). Lignes modifiées : 14/14, soit 100 %. Le frontend ne change pas et n’a pas de mesure différentielle.

**Tailles et scores ESLint (lignes / score).** `extractUploads` passe de 29 / 11 à 28 / 10. Nouvelles fonctions : `isRestorableEntry` 4 / 2, `isRootUpload` 3 / 1, `rootOnlyNames` 8 / 1. Aucun score ne dépasse 10. Le diff dépasse 200 lignes à cause des tests (240 lignes) : les critères demandent de croiser les deux ordres avec un ou deux originaux, les liens, les doublons ordinaires, l’original manquant et les collisions. Le rapport qualité local ne relève aucun constat nouveau (production 90 → 89, tests 21 → 21).

**Limites.**

- Sur ce poste (APFS, insensible à la casse), les collisions sont réelles. La branche qui les simule sur un volume sensible à la casse ne sera exercée qu’en CI Linux.
- D’après le code, une copie racine corrompue précédée d’un homonyme imbriqué fait maintenant refuser l’archive (400), comme c’était déjà le cas dans l’autre ordre.
- **Limite confiée à [C-107](C-107-nested-namesake-regenerable-variant.md).** L’export omet les copies régénérables d’un original moderne seul. Si un fichier de même nom existe dans un sous-dossier, le ZIP ne contient que celui-ci : la restauration répond 200 avec `skippedFiles = 0`, le place sous le nom de la copie et le rattrapage le conserve. Une sonde temporaire l’a reproduit. Le coordinateur a décidé que C-106 garde ce comportement quand aucune vraie copie racine ne figure dans l’archive. La fiche C-107 entre dans `touches` pour ce seul enregistrement, sans implémentation.

### 2026-12-25 · Vérification ciblée et PR

`verify --targeted --json` passe sur `ba935549abe82b4ff3e947f6a0000a0d53e8722c`, base `b1ebdf6d08884449759d23b7e43732db0b1d9629`, worktree propre et aucun chemin hors périmètre : suites Node communes, `db:check`, typecheck, lint, format, 2673 tests backend, Smoke et parcours isolés, sur un moteur Docker privé au lot.

| Pile E2E | Tests réussis | Requêtes (sans réponse) | Libres au pire par fenêtre | Maximum sur 60 s | HTTP 429 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `chromium-main` | 34 | 481 (1) | 194 | 444 | 0 |
| `chromium-public` | 18 | 242 (0) | 358 | 242 | 0 |
| `mobile` | 18 | 241 (2) | 359 | 241 | 0 |

Sur APFS, les 14 nouveaux cas et les cas existants de liens, de limites, de collisions et de refus avant bascule passent (28 cas rejoués). La CI Linux couvre la branche sensible à la casse. PR [#434](https://github.com/Lulu300/carta-cocktail/pull/434) ouverte vers `develop`, label `fix`. Le bilan de `verify --full` sur le commit final est reporté dans sa description. Aucune action de mise à niveau.
