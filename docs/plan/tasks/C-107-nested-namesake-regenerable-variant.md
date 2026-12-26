---
id: C-107
title: "Empêcher un homonyme imbriqué de remplacer une variante photo régénérable à la restauration"
phase: C
lane: backend
criticite: basse
effort: M
status: done
owner: agent
depends_on: [C-106]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts, backend/src/routes/backup.ts, backend/src/i18n/en.json, backend/src/i18n/fr.json, docs/operations.md, docs/agents/backend.md, docs/plan/tasks/C-108-duplicate-zip-entry-names.md, backend/src/services/cocktail/imageVariants.ts, docs/plan/tasks/C-109-root-case-variant-takes-copy-slot.md, backend/src/services/cocktail/imageVariants.test.ts]
sources: []
branch: feature/C-107-nested-namesake-regenerable-variant
pr: 437
---

## Contexte

Depuis [C-100](C-100-orphan-photo-cleanup.md), l’export omet les copies d’un original moderne lorsqu’il en est le seul propriétaire et qu’il se décode : la restauration les régénère. [C-106](C-106-restore-root-photo-variants.md) donne la priorité à la copie présente à la racine du ZIP sur ses homonymes des sous-dossiers. Quand le ZIP ne contient aucune copie à la racine, il conserve la règle précédente : la première entrée admissible est extraite à plat.

## Problème constaté

**Sonde du 2026-12-25**, sur le code de C-106, avec une base de test et des images synthétiques.

Conditions :

- un seul original moderne référencé, `U.webp` pour un UUID v4 `U`, lisible et envoyé par l’application ;
- ses copies à la racine, créées par ce même envoi ;
- un WebP de contenu différent, déposé à la main sous `uploads/sub/U-480.webp`.

Résultat d’un export suivi d’un import :

- le ZIP ne contient pas `uploads/U-480.webp`, mais contient `uploads/sub/U-480.webp` ;
- l’import répond HTTP 200 avec `skippedFiles = 0` ;
- `uploads/U-480.webp` reçoit les octets du fichier imbriqué, et non ceux de la copie d’origine ;
- après `backfillImageVariants`, ces octets sont toujours en place, car le rattrapage ne remplace aucun fichier existant.

Aucun message ne signale la substitution. D’après la lecture de `extractUploads`, le comportement existait avant C-106, qui ne modifie pas ce cas.

**Hypothèses à vérifier.**

- Les suffixes `-960.webp` et `-og.jpg` suivent le même chemin. Seul `-480.webp` a été reproduit.
- L’application n’écrit aucune photo dans un sous-dossier. Le cas demanderait donc un fichier déposé ou copié à la main.
- Aucune installation réelle n’a été examinée. La fréquence et l’intérêt de ces fichiers pour leur propriétaire sont inconnus.

## Ce qu'il faut faire

Traiter le cas où une copie peut être régénérée sans ambiguïté à partir d’un original moderne lisible, et où un homonyme imbriqué prendrait sa place faute de vraie copie dans le ZIP. La restauration ne doit plus substituer ce fichier en silence, et le contenu utile de l’archive doit rester récupérable.

La forme de la solution reste à choisir. Si elle impose d’abandonner, de déplacer ou de renommer un fichier de l’archive, ou de changer la réponse de l’API, demander d’abord la décision du propriétaire.

**Décision du propriétaire, 2026-12-26.** Question posée : « Quand une miniature peut être régénérée, je propose de garder les fichiers homonymes dans leurs sous-dossiers d’origine. Si le chemin est ambigu ou impossible à recréer sans collision, quel comportement veux-tu ? » Réponse : « Refuser toute la restauration avant remplacement (HTTP 400), en conservant la base et les photos actuelles. »

- Cas ordinaire : les homonymes restent dans leurs sous-dossiers d’origine et les copies sont régénérées à partir de la seule source vérifiée.
- Chemin ambigu ou impossible à recréer sans collision : HTTP 400 avant toute bascule, base, photos et accès conservés.
- Aucune substitution ni suppression silencieuse.

**Application aux noms de casse différente**, précisée par le coordinateur après la relecture du 2026-12-26, sans nouvelle réponse du propriétaire : la décision porte sur les chemins réellement conservés. Un fichier de sous-dossier que le volume prend pour la copie garde son chemin s’il est libre. Le refus est réservé aux chemins qui se confondent et à la place d’une copie à recréer déjà occupée.

## Critères d'acceptation

- [x] Dans les conditions de la sonde, la copie restaurée ou régénérée vient de l’original, pour les trois suffixes. Aucun fichier de l’archive n’est écarté ni substitué en silence.
- [x] Quand l’original est illisible, incertain ou partagé, les copies et homonymes restent récupérables comme aujourd’hui.
- [x] La priorité de la copie racine (C-106), les doublons ordinaires, le refus des liens et les anciens ZIP sans copies ne changent pas.
- [x] Les trois plafonds de [C-69](C-69-backup-restore-limits.md) comptent toujours toutes les entrées. Les contrôles des originaux et la création exclusive de [C-70](C-70-backup-photo-integrity.md), l’isolation de la bascule de [C-97](C-97-restore-maintenance.md) et les protections de [C-100](C-100-orphan-photo-cleanup.md) sont conservés.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), repartir des conditions de la sonde par un export réel puis un import. Comparer les octets après import et après rattrapage, la réponse et le compteur. Ajouter les trois suffixes, puis un original illisible, un original trop grand pour être vérifié et deux originaux partageant leurs copies.

## Points d'attention

La lisibilité d’un original est vérifiée à l’export. À la restauration, ne pas tenir une copie pour régénérable sans l’avoir vérifiée de nouveau : une archive peut avoir été modifiée ou venir d’une ancienne version. Un nom ressemblant à une copie ne prouve pas que le fichier en est une. Ne jamais écrire à partir d’un chemin de la base ni suivre un lien de l’archive. Travailler sur des données synthétiques isolées.

## Journal

### 2026-12-25 · Découverte pendant C-106

La sonde temporaire de la première phase de C-106 a reproduit le cas, puis a été retirée du worktree. Le coordinateur a décidé que C-106 garde le comportement actuel sans vraie copie à la racine et que ce cas fait l’objet de cette fiche. Aucun code écrit pour C-107.

### 2026-12-26 · Première phase, sans Docker (travail local non commité)

Base `7bf5f788`, branche `feature/C-107-nested-namesake-regenerable-variant`, Node 26.15.0. Le périmètre reste celui de `touches`. Aucune commande Docker, aucun banc, navigateur ni donnée réelle.

**Reproduction.** Sur la base, avec une sonde temporaire retirée ensuite : un original moderne envoyé par l’application et trois homonymes distincts sous `uploads/sub/`. Le ZIP ne contient aucune copie à la racine. L’import répond 200 avec `skippedFiles = 0`. Après rattrapage, `-960.webp`, `-480.webp` et `-og.jpg` portent les octets des fichiers imbriqués. Les hypothèses sur les trois suffixes sont confirmées.

**Correction.** À la restauration, quand une copie omissible à l’export manque à la racine, et que son unique original moderne tient dans la limite de 5 Mio et se décode encore, chaque homonyme imbriqué revient dans son dossier d’origine. Le rattrapage recrée alors la copie depuis l’original. Aucun fichier n’est déplacé, renommé ou abandonné par une nouvelle règle, et le schéma de la réponse ne change pas. Les noms viennent de `photoReferences`. Les chemins écrits viennent du ZIP, jamais de la base : seuls des noms de dossiers simples sont acceptés, hors dossiers de restauration, dans le dossier de préparation vide. Le retour arrière retire désormais les dossiers déjà mis en place (`recursive`), sans quoi il échouait et laissait l’instance en maintenance.

**Effets à relire.**

- C’est la première exception à l’aplatissement de [C-05](C-05-backup-robust.md) : `uploads/` peut garder des sous-dossiers après une restauration. Ces fichiers sont servis sous leur chemin d’origine et repartent dans l’export suivant.
- Plusieurs homonymes d’une même copie sont tous conservés. `skippedFiles` vaut alors 0, contre le nombre de doublons auparavant. Les autres doublons gardent leur règle.

**Limites de cette première phase**, levées en seconde phase par la décision ci-dessus : les chemins non simples, les dossiers impossibles à recréer et les homonymes distingués par la seule casse gardaient le comportement antérieur.

**Avant et après.** Le fichier de tests final contre le service de la base donne 5 échecs sur 135 : quatre cas reproduisent la substitution, le cinquième vise l’écriture dans un sous-dossier, absente de la base. Les cas « comme aujourd’hui » passent sur les deux versions. Après correction, 135 sur 135. Douze mutations volontaires du service sont chacune détectées.

**Contrôles backend.** Typecheck, lint, format, build, `db:check` et 2 690 tests sur 105 fichiers passent. Les trois cas `scripts/performance on a tiny menu` sont écartés (banc). Couverture : lignes 99,62 % (4283/4299), branches 96,46 % (2485/2576), fonctions 99,48 % (1169/1175), instructions 99,10 % (4870/4914). Lignes modifiées : 49/49, estimation sur l’arbre de travail avec `delta-coverage-lib.mjs`, le script officiel ne lisant que les commits. Le frontend ne change pas et n’a pas de mesure. 78 tests Node hors Docker (plan, guides, issues, couverture différentielle, rapport qualité) et `build.mjs --check` passent. Rapport qualité backend : 47 → 47 constats de production, 11 → 11 dans les tests, aucun nouveau.

**Tailles et scores ESLint (lignes / score).** `backupService.ts` passe de 783 / 10 à 879 / 10, `backup.test.ts` de 2 629 / 9 à 2 852 / 9. `extractUploads` passe de 28 / 10 à 55 / 10, dont `writeFlat` 18 / 4 : les deux passes partagent les noms écrits et le compteur. Autres fonctions nouvelles : `rootPhotoNames` 7 / 1, `missingCopies` 7 / 1, `photosAbleToMakeCopies` 9 / 4, `nestedPath` 8 / 4, `writeToOwnFolder` 12 / 5. Aucun score ne dépasse 10. Le diff dépasse 200 lignes surtout par les tests (223) : deux ordres, trois suffixes, original dégradé, trop grand ou partagé, liens, chemins non simples, conflits sur le volume et retour arrière.

**Découverte hors périmètre, sans fiche créée.** Un ZIP contenant deux entrées de même nom reçoit HTTP 500 au lieu de 400 : `adm-zip` lève à `getEntries`, dans `checkArchive`, hors du traitement d’erreur d’`openArchive`. Le code est identique sur la base. Aucune donnée n’est remplacée. À faire ficher par le coordinateur.

### 2026-12-26 · Seconde phase : refus des chemins ambigus

**Extensions de `touches`.** `backup.ts` (description du 400 dans le contrat OpenAPI), `en.json` et `fr.json` (message `errors.backupPhotoPathConflict`), `docs/operations.md` et `docs/agents/backend.md` (exception à l’aplatissement), et la fiche [C-108](C-108-duplicate-zip-entry-names.md) pour le 500 préexistant des entrées de même nom, sans correctif ici. La PR #436 (C-76) modifie aussi les quatre fichiers d’i18n et de guides, à d’autres endroits.

**Règle appliquée.** Elle ne concerne que les homonymes imbriqués d’une copie absente de la racine que sa photo peut régénérer. La restauration est refusée avant la bascule quand :

- le chemin contient un segment vide, `.`, `..`, une barre oblique inverse ou un octet nul, ou commence par un dossier de travail de restauration ;
- un de ses dossiers est aussi un fichier ou un lien du ZIP, porte le nom d’un fichier restauré ou d’une copie à recréer, ou existe déjà sous une autre orthographe ;
- le volume refuse le chemin (`EEXIST`, `ENAMETOOLONG`, `EINVAL`, `EILSEQ`). Les autres codes, comme `ENOSPC` ou `EACCES`, restent des erreurs d’entrée ou de sortie (500) ;
- le volume confond le nom de l’homonyme avec celui de la copie (casse ou forme Unicode) : message existant `errors.backupPhotoNameCollision`.

Les noms sont comparés avec les règles du volume : un dossier provisoire, placé dans le dossier de préparation sous un nom qu’aucune entrée ne peut prendre, contient un fichier par copie manquante. Il n’existe que pour les archives avec des sous-dossiers. Les dossiers sont créés un niveau à la fois et les fichiers en création exclusive.

Restent inchangés : les originaux illisibles, trop grands ou partagés (aplatissement, même pour un chemin qui serait refusé), la priorité exacte de la copie racine (C-106), les doublons, les liens, les compteurs et les trois plafonds.

**Limites.** Une entrée **à la racine** qui ne diffère d’une copie que par la casse occupe toujours sa place sur un volume insensible : ce n’est pas un homonyme imbriqué, et la comparaison reste exacte comme pour C-106. Les dossiers vides d’un ZIP ne sont pas restaurés, comme auparavant.

**Avant et après.** Le fichier de tests final contre le service de la base échoue sur 32 cas sur 155, sur un volume insensible comme sur une image disque sensible à la casse. Après correction, 155 sur 155 sur les deux. Vingt mutations volontaires du service sont chacune détectées.

**Contrôles backend.** Typecheck, lint, format, build, `db:check`, `contracts:generate` sans écart et 2 710 tests sur 105 fichiers passent, les trois cas du banc `scripts/performance` écartés. Couverture : lignes 99,63 % (4310/4326), branches 96,49 % (2502/2593), fonctions 99,49 % (1179/1185), instructions 99,11 % (4907/4951). Lignes modifiées : 76/76 (estimation sur l’arbre de travail). Frontend inchangé, sans mesure. Rapport qualité : production 47 → 47, tests 11 → 11, aucun nouveau.

**Tailles et scores ESLint (lignes / score).** `backupService.ts` passe de 783 / 10 à 947 / 10, `backup.test.ts` de 2 629 / 9 à 3 070 / 9. `extractUploads` passe de 28 / 10 à 67 / 8, dont `writeFlat` 18 / 4 et `namesakesToKeep` 12 / 4, qui partagent les noms écrits et le compteur. Nouvelles fonctions : `writeToOwnFolders` 26 / 7, `createCopyLookup` 16 / 3, `ownPathSegments` 9 / 4, `createOwnPath` 8 / 3. Le diff dépasse 200 lignes surtout par les tests, qui croisent les motifs de refus avec la conservation des données en place.

### 2026-12-26 · Vérification ciblée et PR

`verify --targeted --json --frontend-workers 2` passe sur `ff5baad64c3646670d42926c276380ccb7ad5ca6`, base `7bf5f78849583c09aa99da1f4fdc6186617a94f4`, worktree propre et aucun chemin hors périmètre : suites Node communes, `db:check`, typecheck, lint, format, 2 713 tests backend, Smoke et parcours isolés, sur le moteur Docker privé du lot.

| Pile E2E | Tests réussis | Requêtes (sans réponse) | Libres au pire par fenêtre | Maximum sur 60 s | HTTP 429 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `chromium-main` | 34 | 482 (0) | 118 | 482 | 0 |
| `chromium-public` | 18 | 242 (0) | 358 | 242 | 0 |
| `mobile` | 18 | 244 (0) | 356 | 244 | 0 |

`chromium-main` garde 118 requêtes libres pour 100 exigées. Ce changement n’en ajoute aucune.

PR [#437](https://github.com/Lulu300/carta-cocktail/pull/437) ouverte vers `develop`, label `fix`. `verify --full` n’est pas lancé : il attend les PR #435 et #436, et son bilan sera reporté dans la description de la PR. Aucune action de mise à niveau.

### 2026-12-26 · Relecture intermédiaire et corrections locales

Fiche rouverte en `review` sur la PR #437. La relecture intermédiaire de `55eb0ee1d8dabb37a9e0a2054f819f2ee15a8919` demande des changements. Les critères restent décochés jusqu’à la vérification sur la base finale. Corrections locales, ni poussées ni vérifiées par `verify`, sans Docker, navigateur ni suite Node appelant Compose.

1. **Régression.** Sur un volume insensible à la casse, un fichier racine `U-480.WEBP` avec l’homonyme `sub/u-480.webp` recevait 400 sur la base et 200 sur la tête relue, le fichier racine prenant la place de la copie. Une fois tous les fichiers à plat écrits, la place de chaque copie protégée est vérifiée avec les règles du volume. Refus 400 `errors.backupPhotoNameCollision` dans les deux ordres et pour les trois suffixes.
2. **Dossiers bloquants.** Après écriture des dossiers, aucune copie que le rattrapage peut créer, anciennes et partagées comprises, ni son fichier temporaire `.partial`, ne doit être un dossier. Le refus n’a lieu que si la photo se décode, sans plafond de taille, comme le rattrapage. Aucun chemin n’est écrit à partir d’une valeur lue en base : les noms sont ceux des entrées racine de l’archive, et `partialName()` est désormais partagé avec `imageVariants.ts`.
3. **Refus trop large.** `other/U-480.WEBP` garde maintenant son chemin et la copie est recréée, seul ou avec l’homonyme exact. Sur un volume sensible à la casse, il est aplati comme avant.
4. **Originaux d’abord.** Leur présence à la racine est vérifiée avant le dossier de correspondance et toute extraction. Une archive qui a à la fois une collision et une photo manquante reçoit maintenant le message de la photo manquante.

**Écart trouvé pendant la correction.** La tête relue reportait à la fin certains homonymes dont la photo ne peut pas recréer la copie, ce qui inversait la règle « premier gagne » entre deux doublons. La photo est maintenant vérifiée dans l’archive avant l’extraction, et ces fichiers suivent l’ordre du ZIP comme sur la base.

**Limite préexistante, hors périmètre.** Un fichier racine seul, de casse différente, prend toujours la place de la copie sur un volume insensible : reproduit à l’identique sur la base et après correction, consigné dans [C-109](C-109-root-case-variant-takes-copy-slot.md). La formulation de la première seconde phase, plus haut, ne signalait pas le cas combiné du point 1.

**Avant et après.** Avec le fichier de tests final, 178 cas : tête relue 22 échecs, base 47 échecs sur APFS et 53 sur une image APFS sensible à la casse, après correction 178 réussites sur les deux. Sur la tête et la base, certains échecs peuvent être en cascade d’un refus manqué. Vingt-cinq mutations du service sur chaque volume : 24 détectées. La survivante retire la garde des segments `.`, `..` et vides, que la création dossier par dossier refuse aussi avec le même 400 ; la garde explicite est conservée.

**Contrôles backend.** Typecheck, lint, format, build, `db:check` et 2 733 tests sur 105 fichiers passent, les trois cas du banc `scripts/performance` écartés. Couverture : lignes 99,63 % (4320/4336), branches 96,50 % (2512/2603), fonctions 99,49 % (1191/1197), instructions 99,11 % (4919/4963). Lignes modifiées depuis la base : 88/88 (estimation sur l’arbre de travail). Frontend inchangé. Rapport qualité : production 47 → 47, tests 11 → 11, aucun nouveau.

**Tailles et scores ESLint (lignes / score).** `backupService.ts` 988 / 10, `backup.test.ts` 3 291 / 9. `extractUploads` passe de 67 / 8 à 57 / 9, l’étape de placement sortie dans `putNamesakesBack` 14 / 3. Nouvelles fonctions : `copiesToProtect` 14 / 3, `requireRoomForCopies` 14 / 4, `canMakeCopies` 4 / 2.

**Reprise.** Après #435 et #436 et sur signal : intégrer la base, `verify --targeted`, publier sur #437 avec la description corrigée, `verify --full`, nouvelle relecture indépendante. Les quotas E2E seront à remesurer avec la pile ajoutée par #436.

### 2026-12-26 · Derniers ajustements avant intégration

La relecture de `a8924cd5179bc75de0f0f60363804b2228aaeb3b` lève les quatre constats et relève deux cas propres aux dossiers que C-107 recrée. Les deux étaient des hypothèses de lecture ; ils sont reproduits sur les deux types de volume, puis corrigés. Commit local `2580a7803395d892b7b3516d68c6bea43a73f8a5`, non poussé.

- **Dossier `.partial`.** `.old-480.webp.partial/` refusait la restauration (400) alors que `old-480.webp` était à la racine du ZIP, et que le rattrapage n’écrit un fichier temporaire que pour une copie absente. La restauration réussit maintenant, avec `skippedFiles = 0`, la copie et le contenu du dossier inchangés, et les deux autres copies créées. Tant que la copie manque, le 400 avant bascule reste. Un dossier au nom de la copie elle-même reste refusé.
- **Dossier `old-og.jpg`.** Quand la photo ne se décode pas, le dossier est toujours accepté, mais `previewImageName()` le prenait pour la copie JPEG. L’aperçu revient à la photo : seul un fichier compte comme copie. Le rattrapage ne change pas. Extension : `imageVariants.test.ts` ajouté à `touches`.
- **Même autre casse à la racine et dans un sous-dossier.** `U-480.WEBP` avec `sub/U-480.WEBP` est refusé (400) sur un volume insensible, comme avec l’homonyme exact. C’était déjà le cas ; seul le test est nouveau. L’arbitrage du propriétaire ne change pas.

Les dossiers `-480.webp` et `-960.webp` d’une photo illisible ne demandent rien : lu dans le code, `UploadedPhoto` abandonne le `srcset` en erreur et affiche la photo. Non exécuté avec un dossier.

**Preuves.** Avant correction, avec les nouveaux tests : 3 échecs et 207 réussites sur APFS comme sur une image APFS sensible à la casse. Après : `backup.test.ts` (187), `imageVariants.test.ts` (23) et `publicShare.test.ts` (16) passent sur les deux. Mutations du service : 26 détectées sur 27 sur chaque volume, la survivante étant l’équivalente déjà décrite. Retirer le contrôle « fichier » de l’aperçu fait échouer deux tests.

**Contrôles backend.** Typecheck, lint, format, build, `db:check`, `contracts:generate` sans différence et 2 743 tests sur 105 fichiers passent, les trois cas `scripts/performance` écartés. Couverture : lignes 99,63 % (4321/4337), branches 96,50 % (2515/2606), fonctions 99,49 % (1191/1197), instructions 99,11 % (4921/4965). Lignes modifiées depuis la base : 90/90. Frontend inchangé. Rapport qualité : production 47 → 47, tests 11 → 11, aucun nouveau.

**Tailles et scores ESLint (lignes / score).** `backupService.ts` 995 / 10, `imageVariants.ts` 280 / 9, `backup.test.ts` 3 339 / 9. `isCopyBlocked` 4 / 2, `requireRoomForCopies` 12 / 4, `previewImageName` 8 / 4.

**Limites.** Ni Docker, ni navigateur, ni `verify`, ni fetch. La base n’est pas intégrée. La reprise décrite ci-dessus reste à faire après #436.

### 2026-12-26 · Décision reçue pour C-109

Le propriétaire a répondu « Oui » à l’extension du refus HTTP 400 au fichier racine seul, sur un volume qui le confond avec la copie à régénérer. La question exacte est au Journal de [C-109](C-109-root-case-variant-takes-copy-slot.md). La limite décrite plus haut reste celle du code de C-107 : la correction est distincte et se fera sur la branche de C-109 après l’intégration de C-107. Aucun code ni comportement de C-107 ne change.

### 2026-12-26 · Intégration de C-76 et clôture

Commit de fusion `10be716839b55dbe34973b58298a2c0aab8d6553`, avec `origin/develop` `8977e71c857cae5b32ac73436a4ba452e00473a6` (C-76, E-115, E-120), sans réécriture et sans conflit. Dans `en.json`, `fr.json`, `docs/operations.md` et `docs/agents/backend.md`, les lignes ajoutées et retirées par chaque côté sont conservées à l’identique. Les sources et les tests de C-107 ne changent pas à la fusion.

**Après intégration.** Les tests de restauration, d’aperçu, de partage et de restauration d’une composition de menu (236 sur 6 fichiers) passent sur APFS et sur une image APFS sensible à la casse. Ils couvrent les refus avant bascule, `skippedFiles`, les octets conservés, l’aperçu et le dossier `.partial`.

**Vérification ciblée** de `10be7168`, moteur Docker privé du lot : `verify --targeted` passe, arbre propre, aucun chemin hors périmètre. 2 828 tests backend sur 110 fichiers, Smoke et les 80 parcours des quatre profils passent. Quota d’API (600, réponses manquantes comprises) : `chromium-main` 321 requêtes, `chromium-menus` 187, `chromium-public` 344, `mobile` 348. Au moins 252 restent libres, aucun 429, aucune requête sans réponse. Le rapport qualité contre la nouvelle base ne change pas : production 47 → 47, tests 11 → 11.

**Périmètre.** Le service et `imageVariants.ts` comptent 248 lignes ajoutées et 24 retirées avec `backup.ts` et les messages ; les deux fichiers de tests en ajoutent 716. Tailles et scores mesurés avant la fusion, toujours valables : `backupService.ts` 995 / 10, `imageVariants.ts` 280 / 9, `backup.test.ts` 3 339 / 9.

**Limites.**

- Une sauvegarde acceptée jusqu’ici peut maintenant recevoir 400 : fichiers déposés à la main dans des sous-dossiers, ou ZIP modifié.
- Un fichier racine seul, de casse différente, prend toujours la place de la copie sur un volume insensible. Le propriétaire a décidé de le refuser ; [C-109](C-109-root-case-variant-takes-copy-slot.md) reste à implémenter après cette fusion.
- [C-108](C-108-duplicate-zip-entry-names.md) reste ouverte, sans changement ici.
- Aucune installation ni photo réelle n’a été examinée.

La vérification complète porte sur la tête qui contient cette entrée. Son résultat est dans la PR #437, avec la CI. La relecture indépendante de cette tête reste à faire.
