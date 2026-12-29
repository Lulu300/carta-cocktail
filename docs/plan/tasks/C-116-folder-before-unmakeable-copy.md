---
id: C-116
title: "Ne pas refuser un dossier à la place d’une copie que le rattrapage ne peut pas créer"
phase: C
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-110]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts, backend/src/services/cocktail/imageVariants.ts, backend/src/services/cocktail/imageVariants.test.ts, docs/plan/tasks/C-124-second-root-copy-alias.md]
sources: []
branch: fix/C-116-folder-before-unmakeable-copy
pr: 484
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

- [x] Un dossier à la place d’une copie impossible à créer n’empêche plus la restauration, ou la fiche est abandonnée avec sa raison.
- [x] Un dossier à la place d’une copie que le rattrapage peut créer, ou de son fichier temporaire, reste refusé avant toute bascule.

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

### 2026-12-28 · Corrections après relecture locale

Les deux constats sont reproduits sur `6893e81a952c850804bc14e60071649667f2cb7c`. Sur les treize nouveaux témoins, cinq collisions reçoivent 200 au lieu de 400 et trois pannes d’encodage reçoivent 200 au lieu de 500. Les treize passent après correction dans `f64d2aa7501d5027ed0fe454670ec8ee02f1d9e2`.

**Dossier et alias racine.** Pour une photo de 960 × 17 000, `old-960.webp/` rend accessible la copie de 480 px. Le fichier racine `OLD-480.WEBP` qui occupe cette place reçoit le 400 de C-110 avant bascule. Le premier contrôle garde sa priorité sur les erreurs de dossier et retient les seuls noms occupés par des fichiers racine sans rôle propre. Après remise en place des dossiers, `copyObstacles` réexamine ces noms quand le rattrapage saute un dossier final. Les témoins couvrent aussi la copie partagée, l’aperçu JPEG après un ou deux dossiers et les octets conservés ou recréés sans conflit.

**Extension de `touches`.** `imageVariants.ts` et son test portent la distinction commune aux deux appels de `canMakeVariants`. Le décodage garde son comportement. Pour chaque copie demandée, la hauteur après orientation et réduction est comparée aux limites des encodeurs installés. Les tests comparent le résultat au rattrapage réel à 16 383 et 16 384 px pour WebP, à 65 500 et 65 501 px pour JPEG. Une erreur inattendue d’encodage remonte au traitement générique 500. Aucun texte d’erreur ne sert à reconnaître une limite. Pour le dossier final, le dossier temporaire et l’alias racine, la panne injectée préserve les données, la session et le jeton, libère le verrou et ne laisse aucun fichier de préparation. Le même import reçoit ensuite 400, puis réussit une fois l’obstacle retiré.

**Volume.** La casse se confond réellement sur le volume local. `foldSpelling` simule une seule paire pour certaines opérations de fichiers. Un témoin supplémentaire rapproche deux noms physiquement distincts, puis retire la simulation et vérifie que les deux fichiers coexistent avec leurs propres octets. La coexistence des deux seules casses sur un autre volume n’a pas été exécutée ici.

**Coût.** Une mesure par appel de `canMakeVariants` avec sharp 0.35.5 et libvips 8.18.7, pendant les tests. Pour 960 × 17 000, le contrôle initial de l’alias de 480 px et celui du dossier de 960 px prennent chacun 20 ms, puis le contrôle de la copie désormais accessible prend 101 ms. Pour 400 × 17 000, le JPEG seul prend 31 ms. Ce sont des mesures unitaires, sans estimation du temps d’import. Le contrôle final réutilise la liste des alias et ne crée aucun dossier de comparaison supplémentaire.

**Tailles depuis la base.** Le service passe de 1 298 à 1 312 lignes et les variantes de 300 à 306. Les deux fichiers de tests passent respectivement de 4 842 à 5 027 lignes et de 305 à 344. Les tests de restauration réutilisent les montages SQLite, les comparaisons d’octets et les contrôles d’accès de la route. Le générateur `copyObstacles` remplace la boucle de `requireRoomForCopies` pour séparer les chemins à contrôler de la lecture des photos. Son score ESLint vaut 7, celui de `canMakeVariants` vaut 5. Aucun nouveau score supérieur à 10.

**Contrôles locaux.** 3 370 tests backend réussis sur 114 fichiers, dont les 396 de la route de sauvegarde avec le test des droits de la photo synthétique, C-98, C-114, C-121 et C-123. Les trois tests du banc de performance sont écartés. La garde de volume ignore six cas de C-117 sur ce disque. Un préchargement local limite à la boucle locale les écoutes sans adresse des tests de démarrage. Couverture backend de 99,61 % des lignes, 96,54 % des branches, 99,53 % des fonctions et 99,12 % des instructions. Les 41 lignes exécutables modifiées depuis la base sont couvertes. Format, types, lint, compilation, plan, guides, liens et diff passent.

**Reprise.** Sur signal du coordinateur, vérifier la base et la tête, lancer la vérification ciblée réelle, publier, puis renouveler la vérification complète et la relecture indépendante sur le SHA à publier. Seules les simulations de `verify` sont autorisées à ce stade. Aucune PR ouverte, critères encore ouverts.

### 2026-12-28 · Arrondi après réduction et suivi distinct

La seconde relecture de `1283286380591c56e522b91846243ed10130e5a6` lève les deux constats précédents. Le commit `9e2ea753e62eb5d35754a44bdc22d49a35cce050` ajoute deux témoins de réduction réelle. Avec le 960 et l’aperçu déjà présents, `canMakeVariants` et le rattrapage concordent. Une photo synthétique de 960 × 32 766 donne un WebP de 480 × 16 383. À 32 767 px de haut, l’arrondi de 16 383,5 dépasse la limite et le rattrapage ne crée aucun fichier. Les octets de la copie de 960 px restent identiques. Aucun code produit ne change.

**Extension de `touches`.** La fiche [C-124](C-124-second-root-copy-alias.md) consigne séparément le risque antérieur de deux alias racine sans dossier. La lecture de la base et de la tête relue confirme l’arrêt au premier alias. La réponse et les octets du scénario restent à établir après C-116. Aucun essai ni correctif de C-124 dans cette phase.

**Contrôles locaux.** Avec un seul worker, les deux témoins seuls prennent 4,16 s pour la commande complète, avec un maximum résident de 637 Mio. Les quatre fichiers de tests de sauvegarde, variantes et partage passent sans exclusion, 448 réussites en 60,23 s sous Vitest. Le maximum résident de la commande complète atteint 1 083 Mio. Format, types, lint et compilation backend passent. La couverture globale indiquée plus haut reste celle de `f64d2aa7`.

**Reprise sur signal du coordinateur.** Les témoins du 480, du JPEG et de la copie partagée retirent déjà les doublures avant de réimporter les deux graphies si le volume les distingue. Vérifier cette coexistence physique sous Linux sur un volume sensible à la casse, avec Node 26, un compte non privilégié et la suite sans filtre ni préchargement. Poursuivre ensuite la validation et la relecture sur la tête à publier. Aucune reprise automatique.

### 2026-12-29 · Validation ciblée et PR 484

Après intégration de la PR 483, la vérification ciblée de `e0d2cdae18068e85d8a73c42331b536b872f99d0` sur `0a199536935ac68a4e852efd0758cf5654dd0aee` réussit ses 24 commandes. Les dossiers sans copie réalisable laissent restaurer les homonymes. Un obstacle final ou temporaire à une copie réalisable entraîne toujours un refus avant bascule. Les tests vérifient les octets, les accès et la reprise.

Les 3 375 réussites backend incluent les droits à l’export et les trois tests de performance. Seuls six cas de C-117 sont ignorés sur le volume local qui confond les casses. Smoke et les 86 parcours passent sans 429. Le profil le plus chargé utilise 441 requêtes sur 600. La [PR 484](https://github.com/Lulu300/carta-cocktail/pull/484) recueille les preuves de la vérification complète et du passage Linux sur la révision finale. C-124 reste distincte.
