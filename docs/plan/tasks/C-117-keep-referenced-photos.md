---
id: C-117
title: "Ne jamais supprimer une photo principale encore référencée par une autre recette"
phase: C
lane: backend
criticite: haute
effort: M
status: done
owner: agent
depends_on: [C-110]
touches: [backend/src/services/cocktail/cocktailImage.ts, backend/src/services/cocktail/cocktailImage.test.ts, backend/src/services/cocktail/cocktailService.ts, backend/src/services/photoInventory.ts, backend/src/services/backupService.ts, backend/src/routes/cocktails.test.ts, backend/src/routes/backup.test.ts, backend/src/test/volume.ts, backend/src/i18n/en.json, backend/src/i18n/fr.json, docs/operations.md, docs/agents/backend.md, docs/plan/tasks/C-120-root-only-photo-alias.md]
sources: []
branch: fix/C-117-keep-referenced-photos
pr: 454
---

## Contexte

Supprimer une recette ou remplacer sa photo appelle `removeImageFile` ([cocktailImage.ts](../../../backend/src/services/cocktail/cocktailImage.ts)). Cette fonction supprime la photo et les trois fichiers qui portent le nom de ses copies (`derivedVariantNames`). Elle ne regarde pas si une autre recette référence l’un d’eux.

**Règle à garantir : ne pas perdre de données.** Un fichier encore référencé par une recette n’est jamais supprimé.

Les noms que l’application écrit sont uniques : horodatage et nombre aléatoire dans la première version, UUID ensuite. La collision suppose une base ou des fichiers modifiés à la main, ou une coïncidence très improbable. La gravité tient à la perte, pas à la fréquence, qui est inconnue.

## Problème constaté

**Prouvé par une sonde du 2026-12-26**, pendant [C-110](C-110-root-case-variant-other-copies.md), en appelant directement `removeImageFile('old.jpg')` avec des images synthétiques et deux recettes en base :

| Photo principale de l’autre recette | APFS insensible à la casse | APFS sensible |
| --- | --- | --- |
| `old-480.webp` | supprimée | supprimée |
| `OLD-480.WEBP` | supprimée | conservée |

**Établi par lecture, à reproduire par les routes.**

- `DELETE /api/cocktails/:id` passe par `removeCocktail`, puis `removeImageFile`.
- `POST /api/cocktails/:id/image` passe par `setImage`, puis `removeImageFile` sur l’ancienne photo.
- Les suffixes `-960.webp` et `-og.jpg` suivent le même chemin que `-480.webp`. La sonde n’a essayé que ce dernier.
- Deux recettes qui référencent le même `imagePath` : la suppression de l’une retire la photo de l’autre.
- L’export suivant devrait être refusé pour photo manquante ([C-70](C-70-backup-photo-integrity.md)). L’instance n’aurait alors plus de sauvegarde possible avant réparation.

**Inconnu.** Aucune installation réelle n’a été examinée. L’effet d’une suppression et d’un remplacement simultanés n’a pas été étudié.

## Ce qu'il faut faire

1. **Reproduire d’abord par les deux routes**, avant tout correctif, et consigner les réponses HTTP et les octets restants.
2. Avant de supprimer un fichier, vérifier qu’aucune recette restante ne le référence. La vérification porte sur la photo et sur chacune de ses copies, et suit les règles du volume : deux noms qu’il confond désignent le même fichier.
3. **Dans le doute, conserver.** Si la vérification échoue (base ou volume), ne supprimer aucun fichier et le journaliser. La commande des photos orphelines ([C-100](C-100-orphan-photo-cleanup.md)) ne propose que les fichiers qu’elle reconnaît. Les autres demandent un examen manuel.
4. Continuer à supprimer les fichiers qui ne sont plus référencés par personne.
5. Mettre à jour l’avertissement de [docs/operations.md](../../operations.md#deux-photos-pour-une-même-copie-réduite) et la ligne de `docs/agents/backend.md`.

Le contrat des deux routes ne change pas : la recette est déjà supprimée ou modifiée quand les fichiers sont traités. **Si un arbitrage produit apparaît**, par exemple refuser l’opération, avertir l’administrateur ou choisir le sort d’une copie commune, passer la fiche en `blocked` et poser la question au propriétaire avant tout changement de contrat.

## Critères d'acceptation

- [x] La perte est reproduite par les deux routes avant correctif, avec les preuves au Journal.
- [x] Après suppression ou remplacement, toute photo principale encore référencée garde ses octets et sa référence, pour les trois suffixes et sur les deux types de volumes.
- [x] Une photo référencée par deux recettes reste en place tant que l’une d’elles l’utilise, et disparaît avec la dernière.
- [x] Si la vérification des références échoue, aucun fichier n’est supprimé, la réponse de la route ne change pas et l’échec est journalisé.
- [x] Quand la vérification et le nettoyage réussissent, les fichiers que plus aucune recette n’utilise sont supprimés. En cas d’échec du nettoyage, le fichier concerné reste en place et l’erreur est journalisée.
- [x] Pour une sauvegarde initialement complète, l’aller-retour automatique réussit en dehors des motifs de refus admis. Toute restauration réussie restitue les octets des photos restantes aux chemins demandés. Si un échec de vérification ou de nettoyage laisse une ancienne photo sans référence à la place d’une copie recréable, C-110 refuse avant toute bascule (400) quand cette copie manque sous son nom exact et que le volume confond les deux graphies. Le retrait sur copie exige une entrée simple, unique, réellement inutilisée et mise à l’abri.
- [x] Avec ou sans fichier en sous-dossier, refuser avant tout remplacement (HTTP 400) si l’accès à une photo principale n’est pas garanti sur le volume cible. Vérifier l’adresse réellement demandée en plus du nom littéral. Aucune substitution. Une largeur WebP facultative absente ne suffit pas à justifier ce refus. Préserver l’instance, la session, le jeton et le ZIP.
- [x] Quand les deux images sont nécessaires, conserver les chemins à la racine et en sous-dossier et leurs contenus, ou refuser avant bascule (400) si leur coexistence sûre est impossible. Aucune image nécessaire ignorée, aplatie ou remplacée. Vérifier l’instance, la session, le jeton et le ZIP après refus.
- [x] Pour l’alias encore servi qui déclenche C-110, documenter et tester séparément la réattribution à la bonne recette sous un nom distinct sur copie isolée. Vérifier les associations, les GET, les octets et le nouvel aller-retour, l’intégrité du ZIP source et les arrêts au moindre doute.
- [x] Maintenir C-107 à C-110, les plafonds, les contrats des deux routes, le format et le traitement des autres archives. Aucune migration ni réattribution automatique en production.

## Tests à ajouter ou adapter

Dans [cocktails.test.ts](../../../backend/src/routes/cocktails.test.ts), par les routes, sur un volume insensible à la casse et sur un volume sensible. Chaque cas vaut pour les **deux opérations**, suppression et remplacement.

**Photos envoyées par l’application**, sans intervention dans la base :

- sans collision, la photo et ses trois copies disparaissent, celles des autres recettes gardent leurs octets.

**Base modifiée à la main**, dans un groupe de tests séparé qui écrit `imagePath` avec Prisma :

- `old.jpg` avec une photo principale nommée `old-960.webp`, `old-480.webp` ou `old-og.jpg` ;
- les mêmes noms dans une autre casse : fichier commun sur le volume insensible, fichiers distincts sur le volume sensible ;
- l’ordre inverse, où la recette de `old-480.webp` est traitée en premier : `old.jpg` reste ;
- deux recettes avec le même `imagePath`, la première puis la seconde traitée ;
- deux photos de même radical, `photo.jpg` et `photo.webp` : aucune photo principale perdue ;
- vérification des références en échec, côté base puis côté volume.

Pour chaque cas, comparer les octets de la photo voisine et la valeur de sa référence, la liste exacte des fichiers restants, puis exporter et restaurer.

Le volume insensible peut être simulé comme dans [backup.test.ts](../../../backend/src/routes/backup.test.ts) (`foldSpelling`). Cette aide ne couvre pas `fs.promises.unlink`, que `removeImageFile` utilise : l’étendre ou essayer sur un vrai volume, et dire au Journal ce qui est mesuré ou simulé.

Pour les deux opérations, transférer les mêmes ZIP entre volumes. Tester les cibles absentes et ambiguës, les graphies exactes, la casse et les formes Unicode, avec et sans note. Comparer les GET et les empreintes avant et après rattrapage, ainsi que les données et les accès en cas de refus.

## Points d'attention

- **Concurrence.** Lire les références après la modification de la recette ne suffit pas si une autre requête modifie une recette entre la lecture et la suppression du fichier. L’étudier et consigner la garantie obtenue.
- **Comparaison des noms.** `photoReferences` ([photoInventory.ts](../../../backend/src/services/photoInventory.ts)) compare en minuscules, ce qui conserve par prudence sur un volume sensible mais ne couvre pas les formes Unicode. Ne pas créer de fichier à partir d’un nom lu en base : `safeUploadPath` reste le seul passage.
- **Copie commune.** La supprimer est sans perte si la photo restante permet de la refaire. La garder peut montrer l’image de la photo supprimée. Le sort de la miniature relève de [C-115](C-115-photos-sharing-reduced-copies.md), jamais au prix d’une photo principale.
- **Restauration.** Ne jamais écrire à partir d’une référence décodée. Sélectionner uniquement des entrées du ZIP et contrôler leurs chemins, fichiers et dossiers sur le volume de préparation avant la bascule. Distinguer une mention dans une URL d’une image réellement demandée.
- **Réattribution.** Conserver le ZIP source et toutes les images. Aucune intervention sur l’instance active. Confirmer l’identité de la recette et de la photo servie sur une copie de confiance. Vérifier les noms réservés aux copies, y compris absentes. Arrêter en cas d’ambiguïté. Ne jamais confondre cette intervention avec le retrait d’une entrée inutilisée.
- `setImage` retire aussi les fichiers d’un envoi qui échoue. Leur nom est un UUID neuf : ce nettoyage doit continuer.
- Données synthétiques seulement, aucun détail d’installation réelle dans la fiche ou la PR.

## Journal

### 2026-12-26 · Découverte pendant C-110

Fiche ouverte à la demande du coordinateur, séparée de C-115 parce qu’elle porte sur une perte de données. La sonde a été retirée du worktree. Aucun code écrit.

### 2026-12-26 · Première phase, locale et sans Docker

Base `69c3ee69d6861eeeb2a3373abb6387b95ea34966`, code au commit local `2c30cb1db3fe9d18044982bfb72c46a60807dae7`, Node 26.15.0. Données synthétiques seulement. Ni Docker, ni navigateur, ni banc, ni publication. Les critères restent décochés jusqu’à la vérification réelle.

**Reproduction par les deux routes, avant tout correctif.** Sonde temporaire, douze situations pour chaque opération, sur l’APFS ordinaire du Mac et sur une image disque APFS sensible à la casse. Les deux volumes sont réels, rien n’est simulé dans ce tableau. « Perdue » : la route répond 200, la recette voisine garde sa référence, son fichier n’existe plus et l’export suivant est refusé (HTTP 400, `missingPhotos: 1`). Résultats identiques pour la suppression et le remplacement.

| Photo traitée, photo principale de l’autre recette | Insensible, avant | Sensible, avant | Après, sur les deux |
| --- | --- | --- | --- |
| `old.jpg`, `old-960.webp`, `old-480.webp` ou `old-og.jpg` | perdue | perdue | mêmes octets |
| `old.jpg`, les trois mêmes noms en majuscules | perdue | conservée | mêmes octets |
| `café.jpg`, `café-480.webp` sous une autre forme Unicode | perdue | perdue | mêmes octets |
| même `imagePath` | perdue | perdue | mêmes octets |
| `old-480.webp`, `old.jpg` (ordre inverse) | conservée | conservée | mêmes octets |
| `photo.jpg` et `photo.webp`, dans les deux ordres | conservée | conservée | mêmes octets |
| envois de l’application | conservée | conservée | mêmes octets |

Soit 16 pertes sur 24 sur le volume insensible et 10 sur 24 sur le volume sensible, puis aucune. Après correction, les 48 exports et restaurations répondent 200 et rendent les octets de la photo restante. APFS confond toujours les formes Unicode, d’où la perte sur les deux volumes.

**Correction.** `removeImageFile` lit les références restantes une fois la recette supprimée ou modifiée, puis demande au volume l’identité (`dev` et `ino`) de chaque photo référencée et de chaque fichier à supprimer. Même identité : même fichier, quelle que soit l’écriture du nom. Toutes les vérifications passent avant la première suppression. Si la base ou le volume répond par une erreur, tout est gardé, une ligne `[uploads] Kept …` part au journal et la route répond comme avant. `safeUploadPath` reste le seul passage d’un nom de la base vers un chemin, et rien n’est créé.

**Choix à relire.**

- **Tant qu’une recette utilise la même photo, ses copies restent aussi.** Leur contenu peut déjà être celui d’une autre photo du même radical.
- **Les copies communes à deux photos différentes partent comme avant**, sauf si l’une est elle-même une photo principale. Leur sort relève de [C-115](C-115-photos-sharing-reduced-copies.md).
- **Un envoi raté est nettoyé sans vérification.** Son nom est un UUID neuf qu’aucune recette n’a reçu, et une base en panne ferait aussi échouer la vérification.

Aucun arbitrage produit n’est apparu. Ni règle de refus, ni migration, ni changement de contrat.

**Accès concurrents.** Garantie : une suppression faite par l’application ne retire pas une photo principale référencée au moment de la vérification, ni après.

- Aucune requête ne donne à une recette le nom d’une photo existante : seul `setImage` écrit `imagePath`, avec un UUID neuf. Pendant la vérification, une référence peut donc disparaître, jamais apparaître.
- Chaque opération lit les références après sa propre écriture. Dans les deux ordres testés, la dernière des deux recettes qui partagent une photo la retire et ne laisse aucun fichier en trop. Une régénération qui a déjà lu la photo peut encore publier des copies après le nettoyage. Ces tests ne couvrent pas cet ordre.
- Une restauration attend la fin des écritures en cours, suppression des fichiers comprise, et refuse les nouvelles (HTTP 503). Une suppression ne touche donc jamais les photos restaurées.

Ces trois ordres sont forcés dans les tests en retenant la lecture des références. La garantie repose sur un seul processus backend. Elle ne couvre ni une base modifiée de l’extérieur pendant la vérification, ni un second processus.

**Extension de `touches`.** `foldSpelling` passe de `backup.test.ts` à `src/test/volume.ts` pour servir aux deux fichiers de tests, et couvre en plus `fs.promises.stat` et `unlink`. `cocktailService.ts` n’a pas eu besoin de changer.

**Tests.** `cocktails.test.ts` et `cocktailImage.test.ts`, 218 cas. La première série compare la référence et les octets de la voisine, puis la liste exacte des fichiers avant restauration. Elle ne revérifiait ensuite que la voisine et ne restaurait pas après le retrait de la dernière référence.

| Service | Volume insensible | Volume sensible |
| --- | ---: | ---: |
| base | 37 échecs, 6 ignorés | 37 échecs (les mêmes) |
| corrigé | 212 réussites, 6 ignorés | 218 réussites |

Parmi les 37 échecs de la base, 21 montrent un fichier perdu et 8 l’absence de vérification à faire échouer. Les 8 derniers, sur les accès concurrents, échouent parce que l’ancien code n’a aucune lecture à retenir : ils ne prouvent pas une perte. Le premier script de mutations comptait toute sortie non nulle, sans vérifier la cause. La suite backend complète, sans `scripts/performance`, passe aussi sur les deux : 3 006 réussites et 9 cas ignorés, puis 3 012 et 3.

**Mesuré ou simulé.** Volume insensible : les collisions de casse et d’Unicode sont réelles. Volume sensible : celles de casse sont simulées par `foldSpelling`, celle d’Unicode est réelle, et la coexistence de `old-480.webp` et `OLD-480.WEBP` est réelle. Ces six derniers cas sont ignorés sur un volume insensible, qui ne peut pas contenir les deux fichiers. En CI sous Linux, casse et Unicode sont simulées. Les erreurs de lecture sont toujours simulées.

**Durée de la vérification**, volume ordinaire, machine chargée, médiane de quinze appels directs : 0,4 ms sans autre photo, 3,2 ms avec 500, 23,7 ms avec 5 000.

**Contrôles backend.** Typecheck, lint, format, build, `db:check` et `contracts:generate` sans différence. Couverture : lignes 99,64 % (4473/4489), branches 96,53 % (2564/2656), fonctions 99,51 % (1235/1241), instructions 99,12 % (5092/5137). Lignes modifiées : 20/20. Rapport qualité : production 92 → 92, tests 22 → 22, aucun nouveau constat. Sur 210 tests Node sans Docker, 171 passent et 39 sont ignorés (`yq` absent). `build.mjs --check` passe. `verify --targeted --dry-run` seulement. Frontend inchangé, sans mesure.

**Écart à la consigne.** Un premier passage de la suite backend a exécuté les trois cas `scripts/performance` de `public.test.ts`, qui devaient être écartés. Ils n’utilisent pas Docker, ont réussi et n’ont rien laissé. Les mesures ci-dessus viennent des passages suivants, sans eux.

**Tailles et scores ESLint (lignes / score).** `cocktailImage.ts` passe de 84 / 4 à 138 / 4, `cocktails.test.ts` de 2 789 à 3 106 lignes, `backup.test.ts` de 3 645 à 3 610, `cocktailImage.test.ts` de 82 à 163. Le diff dépasse 200 lignes par les tests, qui croisent opérations, suffixes et volumes.

**Limites.**

- Un volume qui donnerait deux numéros au même fichier, ou des numéros instables, tromperait la comparaison. Seul APFS a été essayé, ni montage Docker ni partage réseau.
- Un nom en base que le volume refuse (trop long, octet nul) fait échouer chaque vérification : plus aucun fichier n’est supprimé tant qu’il reste, avec une ligne au journal à chaque fois.
- La commande des photos orphelines ne reconnaît que les noms produits par l’application. Un nom ancien laissé après un échec est à examiner à la main. La fiche supposait le contraire, le guide le précise.
- Deux recettes qui écrivent différemment le nom d’une même photo ne peuvent toujours pas être exportées : l’export compare les noms exacts.

**Guides.** L’avertissement de `docs/operations.md` vise maintenant les versions jusqu’à 1.24.0 incluse, dernière publiée sans la correction. À ajuster si une autre sort avant. Il distingue les noms anciens ou modifiés à la main, à risque, de ceux des photos envoyées depuis l’admin.

**Pour les notes de version.** Supprimer une recette ou remplacer sa photo ne retire plus la photo principale d’une autre recette. Aucune action de mise à niveau. Une photo déjà perdue ne revient pas.

**Reprise.** Sur signal du coordinateur : intégration de `develop`, `verify --targeted`, publication, puis `verify --full` et relecture indépendante.

### 2026-12-27 · Relecture intermédiaire, deuxième passe locale

Reprise à `59a8420e57b35f7a41306992bbf196f2b25a54ae`, sans changer de base. Extension de `touches` à `photoInventory.ts` pour exporter le prédicat d’ambiguïté de C-100. Le service l’importait déjà pour lire les références. Aucun import du nettoyage hors ligne, aucune dépendance circulaire. Après filtrage par `safeUploadPath`, un seul nom ambigu parmi les références restantes suffit à garder tous les anciens fichiers et à journaliser le doute. Aucune URL n’est résolue en chemin. Les UUID neufs d’un envoi échoué restent nettoyés directement.

**Témoins HTTP.** Code corrigé `27c0ded22a4891c4a1fe602c9a6db11ce302a473`, Node 26.15.0. Sur chaque tête, huit situations par opération sur chaque APFS réel, soit 32 avant et 32 après. Images synthétiques, SQLite du worktree, aucune simulation du volume dans la sonde. Pour chaque cas, comparaison des références et des empreintes SHA-256 des fichiers, export et tentative de restauration avant puis après la route. Un témoin ajouté après l’export permet de déceler une bascule. Les deux routes répondent 200 dans tous les cas.

**URL ambiguë.** Une recette garde `old-480.webp#ancienne.jpg`, `old-480.webp?v=1.jpg` ou `old%2D480.webp` pendant le retrait de `old.jpg`. Le GET construit avec l’URL demande les octets de `old-480.webp`, différents de ceux du nom littéral. Avant correction, le GET passe de 200 à 404 dans les douze cas alors que les ZIP se restaurent et gardent le fichier littéral. Après correction, le GET reste à 200 avec les mêmes octets, les deux fichiers restent distincts et les douze ZIP les restituent. Quatre essais de plus sans fichier littéral, avec le fragment, donnent la même différence pour le GET. L’export de ces bases déjà incomplètes reste refusé avant et après l’opération (400, `missingPhotos: 1`, C-70).

**Ordre inverse.** La recette retirée ou modifiée avait pour photo `OLD-480.WEBP`, l’autre garde `old.jpg`. Variante Unicode avec `café.jpg` en NFC et `café-480.webp` en NFD. Avant l’opération, chaque ZIP se restaure avec ses octets. On fait ensuite échouer la lecture Prisma des références après l’écriture, ou on la laisse réussir. Résultats identiques sur les deux têtes, pour les deux routes.

| Vérification et noms | Export | Restauration APFS insensible | Restauration APFS sensible |
| --- | --- | --- | --- |
| Sans panne, casse ou Unicode | 200 | 200 | 200 |
| Panne, autre casse | 200 | 400 | 200 |
| Panne, autre forme Unicode | 200 | 400 | 400 |

Avec la panne injectée, tous les anciens octets restent et le journal signale leur conservation. L’ancienne photo n’est plus référencée. Si le volume la confond avec la copie absente sous son nom exact et que la source peut recréer cette copie, [C-110](C-110-root-case-variant-other-copies.md) impose le refus `backupPhotoNameCollision`. Les six refus par tête précèdent toute bascule. Les tests vérifient aussi la session et le jeton d’API. Sur l’APFS sensible, les deux casses coexistent réellement. Les tests permanents y ajoutent deux refus simulés par `foldSpelling`. Les deux volumes confondent réellement les formes Unicode. Pour [récupérer](../../operations.md#fichier-de-casse-différente-à-la-place-dune-copie-réduite), préserver le ZIP intact, mettre le fichier de côté et examiner son contenu. Si c’est une autre photo, lui donner un nom entièrement distinct une fois les références vérifiées. Tester la restauration du nouvel export ou de la copie de travail. Ne pas forcer le nettoyage.

**Tests renforcés.** Les trois noms exacts de copies restent protégés en plus de l’identité, même si le premier `stat` simulé donne `ENOENT` et que le second trouve le fichier. Sur chaque volume, les premiers tests sur le service de départ échouent pour les six GET et ces trois copies. La suite corrigée compare les listes de fichiers et les références après restauration, avec les octets de toutes les photos principales, y compris les nouveaux envois et le cas de la dernière référence. Les tests libèrent les barrières en `finally`, attendent les requêtes engagées et préparent SQLite une seule fois par fichier. Les 3 250 lignes de `cocktails.test.ts` regroupent ces combinaisons autour des mêmes aides de route et de restauration.

**Mutations.** Dix-sept modifications temporaires du service, une à la fois sur chaque APFS. Les 34 sorties ont été contrôlées par le nom du test et la cause de l’échec. Sans la garde d’ambiguïté, les six GET répondent 404. Sans la comparaison exacte des copies, les trois noms disparaissent. La simple mise en minuscules perd les fichiers Unicode et laisse six copies en trop sur le volume sensible. Les autres témoins distinguent fichier manquant ou conservé à tort, lecture hors dossier, avertissement manquant ou indu et fichiers neufs laissés après échec. Aucun délai dépassé ne compte comme détection.

**Contrôles locaux sur le code corrigé.** Tests ciblés sur APFS insensible puis sensible, 231 réussites et 6 cas ignorés, puis 239 réussites. Les suites backend passent dans 111 fichiers sur chaque volume, avec 3 025 réussites et 9 cas ignorés, puis 3 033 réussites et 3 cas ignorés. Les trois cas `scripts/performance` sont exclus à chaque passage de cette deuxième passe. Les six autres demandent la coexistence des deux casses. Sur chaque APFS, couverture des lignes 99,64 %, branches 96,54 %, fonctions 99,51 % et instructions 99,12 %. Delta depuis `69c3ee69` de 30/30 lignes mesurables. Typecheck, lint, format, build, `db:check`, diff, validation du plan et 19 tests du plan et des guides réussis. Les deux simulations `verify --dry-run` sur la tête propre de code ne signalent aucun chemin hors périmètre. Aucun lancement réel de `verify`, Docker, navigateur, banc, changement du frontend ou publication.

**Question au propriétaire et reprise.** Le critère d’aller-retour systématique reste décoché. Acceptez-vous de limiter ce critère aux archives initialement complètes et de prévoir, en cas de conservation prudente qui crée une collision C-110, un refus 400 sans bascule suivi de la récupération documentée ? La présente passe conserve les fichiers et respecte le refus existant. Aucun changement de contrat, de restauration ou de schéma. Reprendre après décision consignée et signal du coordinateur, avant toute intégration ou validation complète.

### 2026-12-27 · Accord du propriétaire et reprise locale

Le propriétaire répond « Oui » à la question « Pour C-117, acceptes-tu une exception à la restauration automatique des sauvegardes initialement complètes ? Si le nettoyage échoue après suppression ou remplacement d’une photo, l’ancien fichier conservé peut bloquer une miniature. L’export réussit alors, mais la restauration refuse le ZIP (HTTP 400) avant de toucher aux données actuelles. Je recommande de garder les fichiers et de documenter la récupération sur une copie du ZIP. »

L’accord porte uniquement sur l’aller-retour automatique en cas de collision C-110 après échec. La protection de chaque photo encore référencée reste absolue. Conserver et journaliser en cas de doute, sans forcer le nettoyage ni modifier le refus avant bascule, les contrats ou le schéma. Garder le ZIP initial intact, vérifier les références et sauvegarder le fichier à part avant de corriger la copie. Le coordinateur a donné le signal de reprise locale sur la branche existante.

### 2026-12-27 · Preuve de récupération et retour en relecture

Accord consigné au commit `5c84e3d8`, puis fusion locale de `origin/develop` à `b26bffa49a0655866a88ae5cf7e977359c0945e0` dans `ffc24c14`, sans conflit. Tests et guide au commit `1b7d8543174d0094d52f0f08955628a3d67d9e42`. Aucun défaut supplémentaire établi. La reprise ne modifie aucun code de production de C-117.

**Sonde HTTP après fusion.** Sur chaque APFS réel, deux routes, trois suffixes, deux différences de nom et trois situations, soit 36 cas. Images synthétiques uniquement. Les 72 sauvegardes témoins avant opération sont complètes et se restaurent. Chaque opération et chaque export suivant répondent 200. Sans panne, les 24 restaurations suivantes réussissent. Avec une panne injectée, la lecture Prisma en échec laisse tous les anciens fichiers (`Kept`), tandis que le refus de `unlink` sur l’ancienne photo laisse cette photo mais pas ses copies inutilisées (`Could not delete`, `EBUSY`). Les photos principales encore utilisées gardent toujours leurs octets.

| Après panne, deux routes et trois suffixes | APFS insensible à la casse | APFS sensible à la casse |
| --- | --- | --- |
| Casse différente | 12 refus 400 | 12 restaurations directes, les noms coexistent |
| Accent composé et décomposé (NFC et NFD) | 12 refus 400 | 12 refus 400 |

**36 refus avant bascule, 36 copies corrigées restaurées.** Une recette et une photo ajoutées après l’export restent en place à chaque refus. Sur une copie du ZIP, lecture des références SQLite en mode lecture seule, extraction et comparaison des octets de l’ancien fichier, retrait de cette seule entrée avec `zip -d`, puis contrôle de l’archive et import HTTP 200 sans fichier ignoré. Le ZIP original et le fichier mis à l’abri gardent leurs empreintes SHA-256. Les références et les octets de toutes les photos principales, y compris les nouveaux envois, sont restitués et la copie manquante est recréée. Ici `unzip -Z1` affiche mal l’accent décomposé. La lecture des noms avec Python 3 décrite dans le guide distingue bien les deux formes. Aucun volume simulé dans la sonde.

**Tests permanents.** La matrice sur `-480.webp` couvre les deux pannes et les deux routes. Elle vérifie aussi la conservation des accès lors du refus, la base archivée, le fichier mis à l’abri, le ZIP initial et les octets après correction de la copie. Les tests de routes et du service passent sur APFS insensible (235 réussites, 6 cas de coexistence ignorés) et sensible (243 réussites, dont deux simulations supplémentaires de collision de casse dans la matrice inverse). Sur chaque volume, 39 tests ciblés de restauration C-110 réussissent. Les tests utilisent `foldSpelling` quand le volume distingue les noms.

**Reprise.** Node 26.15.0, types, lint et format backend vérifiés. Les mesures de couverture précédentes restent celles de leur commit. Pas de validation complète, de Docker, de navigateur, de banc, de tests de performance ni de publication pendant cette passe. Relecture indépendante de la tête locale avant toute validation réelle sur signal du coordinateur.

### 2026-12-27 · Deuxième relecture, protection des octets servis

**Témoins à `84fb88e1`.** Deux opérations sur deux APFS réels. Avec `/old-480.webp` en base, le GET de `old-480.webp` passe quatre fois de 200 à 404. La sauvegarde était déjà incomplète. Autre montage, trois recettes pour `U.webp` (UUID v4), `U-480.webp` et un nom littéral contenant un fragment, une requête ou un tiret encodé. Les douze ZIP témoins se restaurent. Après suppression ou remplacement de la deuxième photo, son fichier reste servi avec ses octets mais disparaît des douze ZIP. Chaque restauration répond 200 puis le GET renvoie d’autres octets, malgré le maintien du fichier littéral. L’accord sur les refus C-110 ne couvre aucune de ces pertes.

**Extension autorisée de `touches` à `backupService.ts`.** La conservation sur disque ne suffit donc pas. Seule la décision d’omettre une copie à l’export change. Pour les références ambiguës de C-100, l’export recherche les noms possibles de copies UUID dans les chaînes de la photo et des variantes, sans résoudre de chemin. Un nom trouvé même dans un paramètre peut coûter une entrée de plus. Aucun changement de `photoReferences`, de `missingCopies`, de `scanPhotos`, des plafonds, du schéma, des contrats ou de la restauration. Le nettoyage contrôle désormais les références brutes avant tout filtrage de chemin.

**Après correction à `dac3576ed0bc65235a3524f7a4021348b7b2d4e8`.** Les deux routes répondent 200. Pour les quatre noms avec barre initiale, le GET conserve ses octets et le journal signale le doute. C-70 continue de refuser l’export car le nom littéral manque toujours. Dans les douze cas UUID, le GET construit depuis la référence garde les mêmes octets avant, après, puis après restauration et rattrapage. L’inventaire contient le fichier servi et le fichier littéral distinct. Chaque ZIP de cet échantillon gagne une entrée de 84 octets hors compression. Écart observé de 280 à 293 octets par ZIP, y compris les variations de base, d’UUID et de date. Les quatre témoins ordinaires gardent trois entrées après suppression et quatre après remplacement. Les tests de budget montrent que les copies sans rapport restent omises et que la copie protégée compte dans la limite, avec refus 400 une entrée au-dessus.

**Création entre les lectures.** Une barrière après le premier constat d’absence laisse publier la copie avant la deuxième série de lectures. La photo était absente au départ. Sur les deux APFS, les deux écritures de l’accent désignent le même fichier. Seul l’APFS insensible confond les casses. Avant correction, les six GET devenus possibles repassaient à 404. Après correction, les candidats sont lus en premier, un fichier absent n’est jamais programmé pour retrait et ces six GET restent à 200 avec les octets publiés. Dans les deux cas de casse distincte, le nouveau fichier reste aussi sur disque mais le GET de l’autre nom reste à 404. Les huit exports restent refusés pour référence littérale manquante. Les tests de service protègent en plus chaque nom exact des trois copies quand les identités simulées diffèrent.

**Liens physiques.** Deux noms distincts, un seul inode et deux liens, sans restaurer préalablement sur le dossier. À `84fb88e1`, aucune perte d’original mesurée, mais la conservation restait silencieuse. Le contrôle signale maintenant le doute et garde les fichiers. Sur les trois suffixes et les deux routes, les 24 ZIP témoins sont restaurables. Après opération, six restaurations directes pour la casse distincte sur APFS sensible, 18 refus C-110 avant bascule et 18 récupérations sur copie. Le ZIP reproduit les contenus, pas la relation de lien physique.

**Récupération du guide `60509a72`.** Les vérifications antérieures avec `zip -d` portaient sur l’inventaire restauré. Cette fois le script publié dans le guide et un contrôle indépendant comparent aussi chaque entrée avant et après correction. La matrice des pannes Prisma et `EBUSY` donne toujours 36 restaurations directes et 36 refus sur 72 opérations. Pour ces 36 refus et les 18 refus avec liens, le témoin ajouté après export reste intact. Le script sélectionne une entrée exacte et unique, sauvegarde ses octets et vérifie le ZIP de départ, la photo mise à l’abri et les empreintes des contenus de toute la copie moins cette entrée. Les 54 copies corrigées se restaurent sans fichier ignoré, avec les références et les octets principaux attendus. Confirmations automatisées sur images synthétiques, lecture des fichiers par décodeur. Dix-huit contrôles négatifs par volume confirment l’arrêt, notamment pour un motif, un alias d’URL, plusieurs candidats ou une référence restante.

**Portée.** Sonde HTTP avec la fonction de construction de l’URL, aucun navigateur. Les inventaires et mesures portent uniquement sur les montages synthétiques décrits. L’écriture externe concurrente, la réutilisation d’un UUID présumé neuf et le choix d’une miniature commune à deux sources (C-115) restent hors périmètre. Aucun changement du refus C-110 ni extension de l’accord du propriétaire.

**Contrôles locaux.** Node 26.15.0. Quatre suites ciblées, 509 réussites et six cas de coexistence ignorés sur APFS insensible, 517 réussites sur APFS sensible, dont deux cas supplémentaires de pliage simulé. Aucun volume simulé dans les sondes. Format, types, lint, plan et 19 tests du plan et des guides réussis. Base inchangée `b26bffa4`. Pas de couverture actualisée, de validation réelle, de Docker, de navigateur, de banc, de performances ni de publication. Relecture indépendante de la tête locale avant validation complète sur signal du coordinateur.

### 2026-12-27 · Troisième relecture, chemins imbriqués et arbitrage

**Comparaison.** Deux opérations sur chacun des deux APFS réels. Images synthétiques, GET du chemin construit avec `getUploadUrl` ou d’un candidat de `getUploadSrcSet`, sans sélection par un navigateur. Les inventaires distinguent la référence, le fichier littéral, la copie racine et l’image du sous-dossier par nom et empreinte SHA-256. Une seconde sonde compare trois exports successifs du même état après la route, avec le service de la base `b26bffa4`, celui de `1e776f1d` et le correctif `8c66201a4a4d4ae0c91555e8f3bb7e08ba2e259d`. Elle restaure d’abord le ZIP témoin de la base et compare les fichiers, les références et les réponses GET après rattrapage.

**Régression corrigée pour un seul chemin.** Une recette garde `U.webp`, avec U un UUID v4, une autre `sub%2FU-480.webp`. Le GET lit `sub/U-480.webp`, distinct du littéral et de la copie racine. Après suppression ou remplacement de la photo d’une troisième recette, les trois exports gardent le fichier imbriqué. À `1e776f1d` la copie racine entre aussi dans le ZIP. Les quatre imports répondent 200 avec un fichier ignoré, puis le GET répond 404. La base et le correctif omettent la copie racine. Les quatre imports répondent 200 sans fichier ignoré et les GET conservent leurs octets. Avec `plain.jpg?next=U-480.webp`, la photo demandée reste `plain.jpg` dans les trois versions, mais seule la version relue perd l’homonyme imbriqué à la restauration. Les huit témoins initiaux sont complets.

**Autre casse.** Sur l’APFS insensible les deux témoins initiaux sont complets. La rétention indue à `1e776f1d` provoque cette fois un refus 400 à l’extraction. Le correctif rétablit les deux chemins. Sur le sensible, les noms diffèrent et la restauration aplatit le fichier dès le témoin initial. Les trois versions donnent 200 sans fichier ignoré mais le GET imbriqué répond 404. Limite antérieure, sans perte des octets retrouvés à la racine.

**Protection maintenue.** Seul le calcul local d’omission écarte les mentions dans les paramètres et fragments d’une URL simple et les chemins clairement imbriqués. Aucun accès disque à partir du nom décodé. Les formes incertaines, notamment avec séparateurs de `srcset`, gardent une protection prudente qui peut encore retenir des entrées en trop. Vingt-quatre témoins de véritable alias racine conservent le GET après les deux routes et après import. Ils couvrent fragment, requête, tiret encodé, radical encodé donnant le candidat de largeur 480, espace et tabulation. Le calcul partagé de `photoReferences`, l’import, C-110, les plafonds, le format et les contrats restent inchangés.

**Deux chemins indispensables, non résolu.** Une recette demande aussi `U-480.webp#ancienne.jpg`. Quand la copie racine provenait du rattrapage, les quatre allers-retours initiaux et ceux de la base reproduisent les deux GET. La protection de la racine introduite par C-117 conserve les deux fichiers dans le ZIP mais l’import ignore le fichier imbriqué. Cette régression persiste après correction des faux positifs. Quand la racine contient d’autres octets, même la base échoue dès le témoin initial. Omettre la racine change silencieusement le GET de la racine lors de sa régénération. La garder fait disparaître le GET imbriqué. Aucune des deux décisions d’omission ne protège les deux contenus dans ce cas. Le guide demande de conserver les fichiers et le ZIP intacts. Le critère d’aller-retour reste décoché.

**Refus et récupération.** Les 36 refus après panne injectée et les 18 refus après conservation volontaire de liens physiques sans panne système sont distincts. L’accord du propriétaire ne concerne que l’exception déjà consignée après échec. Les 54 récupérations précédentes portent toutes sur une entrée simple, unique et réellement inutilisée. Avec `old.jpg`, `OLD-480.WEBP` et `OLD-480.WEBP#ancienne.jpg`, retirer la référence exacte laisse le second fichier indispensable au GET de la troisième recette. Les quatre témoins initiaux se restaurent. Après l’une ou l’autre opération, C-117 conserve le fichier. Sur le volume sensible l’import réussit. Sur l’insensible C-110 refuse deux fois avant bascule, sans panne injectée. Le script s’arrête sans produire de copie corrigée. Ce cas existait déjà à `84fb88e1`. À la base, la route supprimait l’image et le GET passait à 404. Ne jamais retirer l’entrée servie.

**Questions au propriétaire et reprise.** Quand le ZIP contient deux images indispensables sous le même nom à la racine et en sous-dossier, faut-il étendre la restauration pour conserver les deux chemins avec contrôle préalable des collisions, ou refuser avant bascule si les deux ne peuvent être garantis ? La première option modifie le traitement des sous-dossiers. La seconde préserve l’instance mais le ZIP n’est plus automatiquement restaurable. Pour le cas mixte C-110, faut-il prévoir une procédure distincte de réattribution sur copie isolée après identification des images, ou s’en tenir à l’arrêt et à une intervention manuelle spécialisée ? Aucune extension d’accord ni décision appliquée. Reprendre après réponse consignée et signal du coordinateur.

**Contrôles locaux.** Quatre suites ciblées sous Node 26.15.0, 515 réussites et six cas de coexistence ignorés sur APFS insensible, 523 réussites sur le sensible, dont deux simulations supplémentaires. Aucune simulation du volume dans les sondes. Format, types et lint réussis. Guide à `80044e08`. Aucun changement de base, de restauration ou de frontend, aucune validation réelle ni publication.

### 2026-12-27 · Décisions du propriétaire sur les deux cas et reprise

1. « Conserver les deux chemins si les contrôles le permettent, sinon refuser avant tout remplacement (recommandé) ». La restauration doit restituer les deux images nécessaires à leur chemin, ou refuser en HTTP 400 avant la bascule si elles ne peuvent coexister en sécurité. L’autorisation concerne ces chemins indispensables uniquement.
2. « Prévoir et tester une procédure séparée sur une copie isolée, en gardant le ZIP original intact (recommandé) ». Pour le refus C-110 avec alias encore servi, rattacher la photo sous un nom distinct à la bonne recette uniquement sur une copie isolée et vérifiée. Aucune réattribution automatique en production.

Ces décisions remplacent la restriction antérieure sur la restauration dans ces cas. Elles ne dispensent d’aucun contrôle de confinement, de collision ou de taille. Le retrait d’une entrée inutilisée reste une procédure distincte. Reprise locale autorisée à `882f264c8254beed8c531680154a5fb14f5d1f6c`, sur la même branche et sans changement de base.

### 2026-12-27 · Contrôles de coexistence et réattribution sur copie

Décisions consignées d’abord à `75e11563`. Code et tests à `0be21733b7d351f411b18b8e1f0154407ab9e66d`, guides à `a45d2359`. La reprise étend l’intervention déjà déclarée dans `backupService.ts` au choix des entrées à remettre dans leur dossier, conformément à la première décision. Aucun nouveau chemin hors périmètre. Les noms décodés ne servent qu’à comparer des chaînes en mémoire. Seules les entrées de l’archive passent par `ownPathSegments` et les créations exclusives de `writeToOwnFolders`. Les contrôles de place, de taille et de propriété C-107 à C-110 restent en vigueur avant bascule. La priorité sur un troisième homonyme a été vérifiée ici avec trois graphies identiques. Les graphies différentes font l’objet de la reprise suivante.

**Avant et après.** Sonde HTTP sur données synthétiques, deux routes, douze montages par route et par APFS réel, soit 48 essais par tête. Comparaison des GET de chemins construits côté frontend, des références et des empreintes des fichiers et des entrées ZIP. Import témoin et import après opération, suivis du rattrapage. Pour les deux chemins demandés à la fois avec le suffixe 480, huit imports après opération rendaient 200 avec un fichier ignoré et un GET imbriqué à 404. La racine pouvait être régénérée à l’identique ou contenir d’autres pixels. Les huit imports conservent désormais les deux contenus avec zéro fichier ignoré. Les deux aplatissements observés avec une autre casse sur APFS sensible disparaissent aussi. Les témoins de mention, d’alias racine et de sous-dossier seul restent intacts.

**Après correction.** Les 48 témoins initiaux retrouvent les GET. Après opération, 46 restaurations directes sans fichier ignoré et deux refus C-110 du cas mixte sur APFS insensible. Sur le sensible, les deux casses coexistent. Une matrice complémentaire de 24 essais couvre les deux routes, les trois suffixes, les deux origines de la racine et les deux volumes. Elle reprend aussi les huit situations de largeur 480. Les deux GET distincts restent identiques après chacun des deux imports de chaque essai. Aucun choix de navigateur simulé. Les tests permanents contrôlent également les deux ordres du ZIP, les liens, les chemins réservés, les conflits de dossiers et de fichiers, la casse et les accents. Après un refus ils vérifient les données, les accès session et jeton, l’absence de bascule et les octets du ZIP.

**Réattribution distincte du retrait.** Les 36 refus antérieurs après panne injectée et les 18 refus après conservation volontaire de liens physiques concernaient une entrée simple, unique et réellement inutilisée. Ici, la procédure de retrait s’arrête. Après les deux opérations sur APFS insensible, `OLD-480.WEBP` reste indispensable au GET de `OLD-480.WEBP#ancienne.jpg`. Deux ZIP produits en reproduisant ces refus (`4228e0ca`, `4dddb78c`) sont conservés intacts pendant les essais. Les deux ZIP de la matrice des 48 ont d’autres empreintes (`7e2a8018`, `5fd2253c`). Sur chaque APFS, dans des dossiers et bases de test isolés, le script exact du [guide](../../operations.md#réattribuer-une-photo-encore-servie-sur-une-copie-isolée) crée un autre ZIP. Seuls changent le nom de l’image servie et la référence de la recette identifiée. Vérification indépendante du schéma et des 19 tables SQLite, de chaque contenu du ZIP et des empreintes du ZIP source et de sa copie. Le fichier littéral reste intact.

Les quatre copies corrigées et leurs quatre nouveaux exports se restaurent sans fichier ignoré. Vérification des identifiants, références, GET et octets de chaque photo principale, nouvel envoi inclus. La miniature de `old.jpg` est recréée, lisible et distincte de l’image réattribuée. Pour chaque ZIP sur chaque volume, 22 contrôles négatifs confirment l’arrêt sûr, notamment autre alias, référence directe, doublon, destination prise, identifiant erroné et empreinte du littéral à la place du fichier servi. Confirmations fournies par les témoins synthétiques et décodage des images, sans examen visuel humain. Aucun traitement automatique de réattribution dans le backend.

**Notes de version.** Aucune action de mise à niveau ni migration. Une restauration auparavant acceptée avec perte de chemin peut maintenant restituer les deux images ou répondre 400 avant tout remplacement si leur coexistence est incertaine. Garder le ZIP initial et les images. Pour le cas mixte précis du guide, la réattribution demande une copie isolée et des preuves indépendantes. Ne retirer aucune image encore utilisée.

**Relecture.** Node 26.15.0, format avant commit, types, lint et quatre suites ciblées. Sur APFS insensible, 535 réussites et six cas de coexistence ignorés. Sur APFS sensible, 543 réussites dont deux simulations supplémentaires de pliage. Aucun volume simulé dans les sondes. Même ancêtre commun `b26bffa4`. Pas de validation complète, de couverture actualisée, de Docker, de navigateur, de banc, de performances ou de publication. Les critères restent décochés avant la relecture indépendante et la validation réelle sur signal du coordinateur.

### 2026-12-27 · Priorité de la racine, aperçu JPEG et destinations réservées

**Reproduction à `e640c24e`.** Deux opérations, deux ordres du ZIP, casse et NFC/NFD, deux APFS réels. Dans 16 des 52 essais, la première entrée de `other` remplace à tort l’image demandée à la racine. Le GET reste à 200 avec les octets de l’intrus et le compteur indique toujours un fichier ignoré. Le chemin imbriqué conserve ses octets. L’erreur concerne la racine demandée sous une autre graphie et les deux demandes exactes dont les derniers segments diffèrent. Sur le sensible, quatre demandes en majuscules sans cette entrée étaient déjà à 404 avant toute opération.

**Correction à `61d7b38da8e2f42faa0149e848d1c4d4d7154c02`.** Chaque racine demandée est sélectionnée parmi les entrées de la racine indépendamment du nom final imbriqué. La graphie exacte prime. À défaut, deux sondes de noms fixes testent la casse ASCII et la normalisation canonique sur le volume de préparation. Une graphie voisine sans correspondance unique établie impose l’arrêt. Les chemins imbriqués demandent toujours la graphie exacte. Aucun accès disque ne prend pour chemin une référence décodée. Créations exclusives, confinement, propriétaires C-110 et plafonds inchangés.

**Résultats.** Les 32 essais avec deux GET initialement lisibles et sans obstacle retrouvent les deux réponses et leurs empreintes après rattrapage. Seul l’homonyme sans rapport est ignoré. Les 16 conflits fichier-dossier et les quatre alias initialement introuvables sur le sensible donnent 400 avant bascule. Dans 16 essais complémentaires, le troisième fichier a lui-même une autre graphie que la racine. Quatre imports sur le sensible conservent les deux casses et les deux GET. Douze refus correspondent à une collision réelle à l’écriture. Contrôle après refus des références, des octets, du témoin ajouté, de la session, du jeton et du ZIP. Aucun constat d’identité binaire de toute la base active.

**URL.** Le nom interpolé de la photo et les deux candidats WebP de `uploads.ts` sont communs aux calculs d’import et d’export. Le JPEG de partage de `public.ts` est encodé en entier. L’export conserve sa règle prudente d’omission, y compris pour un radical UUID échappé. Un lien imbriqué sans rapport ou une autre graphie isolée de l’aperçu ne bloquent plus l’import. Si l’aplatissement du JPEG heurte un vrai fichier racine sur le volume, le refus subsiste. Les GET d’une vraie référence à `-og.jpg` et de la largeur WebP restent exacts. Après une virgule de séparation suivie d’un espace, le GET du premier candidat passait à 404 après import sur les deux volumes. Il conserve maintenant ses octets. Espace, tabulation et virgule interne également couverts. Les sondes vérifient des candidats précis, sans sélection par navigateur.

**Guide à `2c6b9a01`.** Pour les identifiants 480 et 960 avec `reassigned.jpg`, l’ancien script créait une collision avec une miniature absente. Les quatre imports sur les deux APFS rendaient 200 sans fichier ignoré. La miniature prenait les octets réattribués au lieu de ceux produits à partir de la même source sous un autre nom. Un simple contrôle de format ne suffisait pas. Le script compare désormais le nouveau nom et ses trois variantes aux originaux et aux variantes réservées de chaque autre référence, sans distinction de casse ASCII. Chaque couple ZIP et volume présente 26 arrêts contrôlés et quatre refus de destinations réservées absentes, soit 120 contrôles pour 30 cas.

**Réexécution des guides.** Le rejeu des 48 essais retrouve 46 succès directs et deux refus C-110 sur l’insensible (`b7b702e2`, `99e6d577`). Les 24 contrôles des trois suffixes restent conformes, dont huit communs à cette matrice. Deux ZIP produits séparément en reproduisant les refus avant correction (`02f9120e`, `267e187f`) alimentent chacun les deux volumes. Le script de retrait s’arrête sur ces archives. Les quatre réattributions isolées puis leurs quatre réexports se restaurent sans entrée ignorée. Contrôle du schéma, des 19 tables, des associations, des empreintes des sources et copies, des GET des photos et de leurs trois variantes. Les variantes régénérées sont comparées aux octets obtenus depuis leur propre original. Les confirmations humaines sont automatisées uniquement pour ces données synthétiques. Le script distinct de retrait a été rejoué sur les 36 refus après panne parmi 72 essais. Les 18 refus antérieurs après conservation de liens physiques sans panne restent une série séparée.

**Contrôles locaux.** Node 26.15.0, format avant commit, types, lint et quatre suites ciblées. Sur APFS insensible, 553 réussites et six cas de coexistence ignorés. Sur APFS sensible, 561 réussites dont deux simulations supplémentaires de pliage. Le maximum de complexité ESLint est 10 dans les sept fichiers backend du diff. Le service de sauvegarde atteint 1 175 lignes, le service photo 155 et son test 260, les suites backup et cocktails 3 862 et 3 418. Les contrôles partagent la préparation SQLite et les vérifications de restauration. Le dernier tag stable disponible localement, `v1.24.0`, contient encore le retrait sans garde. Confirmer la borne avant publication. Aucune action de mise à niveau supplémentaire. Fiche en relecture, sans intégration, validation complète ni couverture actualisée.

### 2026-12-27 · Entrée sans rapport avec une largeur WebP absente

**Avant à `efe3e50e`.** Deux recettes référencent `cover%2Dmain.jpg` et `COVER-MAIN.png`. Les deux fichiers littéraux, le fichier réellement servi `cover-main.jpg` et les six variantes des littéraux ont des entrées au ZIP. Deux séries avec import de l’état initial et de l’état après suppression d’une troisième recette ou remplacement de sa photo. Pour chaque état, mêmes contenus à la racine avec quatre montages. Sans entrée imbriquée, les deux APFS restaurent. Avec `sub/notes.txt` ou `sub/other.jpg`, huit refus inutiles sur le sensible, aucun sur l’insensible. Avec `sub/cover-main-480.webp`, quatre refus par volume pour un véritable homonyme.

**Portée du correctif à `b2435ef351e2576e26e1ea15198688dd564eedc0`.** Quand la graphie proche ne désigne pas le même fichier, une largeur facultative peut manquer sans empêcher la restauration. Le contrôle porte sur le nom qui rejoint effectivement la racine, celui du fichier aplati ou du premier dossier d’un chemin conservé. Un lien demandé reste un motif de refus. Une adresse principale, même si elle apparaît aussi parmi les largeurs, garde la protection antérieure. Pas de changement d’omission, de propriétaires C-110, de plafonds ou de contrats. Les noms décodés ne quittent pas les comparaisons en mémoire.

**Après.** 24 imports réussis et huit refus du véritable homonyme. La note compte chaque fois pour un fichier ignoré. Sans ajout ou avec l’image ordinaire aplatie, aucun fichier ignoré. Une barrière libérée en `finally` permet d’observer le résultat immédiatement après import puis d’attendre le rattrapage engagé. Les références restent inchangées. Les deux GET principaux et les six variantes fournies conservent leurs empreintes aux deux étapes. Trois copies sont recréées pour le nouvel envoi après remplacement, aucune dans les autres cas. Les deux candidats décodés `cover-main-480.webp` et `cover-main-960.webp` donnent déjà 404 sur le sensible avant opération et continuent de le faire. Sur l’insensible, ils rendent les octets des variantes en capitales. Les adresses de `uploads.ts` ont été interrogées directement, sans présumer du choix du navigateur.

**Transfert entre volumes et limite antérieure.** Dix autres ZIP produits sur l’insensible contiennent `COVER.JPG#photo.jpg` et `cover.jpg`. Le GET principal vaut 200 au départ. Les dix restaurations sur ce volume retrouvent les GET. Sur le sensible, le premier essai à `a645edcd` assouplissait aussi le contrôle des adresses principales. Six imports supplémentaires répondaient 200 suivis d’un GET à 404, avec une note, une autre image ou un second chemin demandé. Cet assouplissement a été retiré. Le correctif final et le témoin utilisant le module de sauvegarde de `efe3e50e` donnent sur les mêmes ZIP huit refus avant bascule dès qu’une entrée imbriquée est présente, y compris les deux cas avec troisième homonyme. Les deux ZIP entièrement à la racine restent acceptés par les deux versions. Le GET en capitales répond alors 404 malgré la présence des octets sous le nom en minuscules. Cette limite préexistante de transfert est documentée dans le guide à `ce97f7a0`. Généraliser le refus aux archives sans entrée imbriquée ou réattribuer automatiquement une image sortirait des décisions reçues. Aucun élargissement effectué.

**Témoins de contrôle.** La matrice des 52 cas retrouve les 32 succès avec leurs deux GET et les 20 refus. Avec un autre choix de graphie du troisième fichier, quatre succès et douze refus sur 16 essais. Les refus vérifient les références, les fichiers et le témoin en place, la session, le jeton et le ZIP. Les scripts du guide sont inchangés. Deux ZIP créés en reproduisant les refus mixtes (`6195e18b`, `7a50e84f`) ont alimenté chacun les deux APFS. Les quatre réattributions isolées puis leurs quatre réexports se restaurent sans entrée ignorée. Les 20 GET principaux et 60 GET de variantes concordent. Les 120 contrôles négatifs de la passe précédente restent une preuve distincte.

**Contrôles locaux.** Node 26.15.0, format avant commits, types, lint et 40 tests ciblés réussis par APFS réel. Les quatre suites backend donnent 563 réussites et six cas ignorés sur l’insensible, 571 réussites sur le sensible dont deux simulations supplémentaires. Complexité ESLint maximale de 10 sur les sept fichiers backend. Le service de sauvegarde (1 209 lignes) réutilise la préparation des fichiers et les contrôles d’écriture. La suite backup (3 952 lignes) partage la base SQLite et les vérifications de refus. Aucun changement de version ou de mise à niveau. La borne du tag stable local `v1.24.0` reste à confirmer avant publication. Relecture indépendante en attente, sans intégration, validation complète ni couverture actualisée.

### 2026-12-27 · Intégration locale et suivi du transfert sans sous-dossier

Fusion de `a88b04c5abbf8c24338009c454f15bcf4d0a55d7` sur `2bfc7ead1f1b4705e96610ea700f2465f8d4de36` au commit `1edc8a0f7f97a3d683332a1f08b80ca2ef4fce46`. Aucun des 17 fichiers entrants ne recoupe les dix fichiers du diff antérieur. Les changements backend concernent les catégories, les unités, une aide de test et la construction de l’image. Aucun changement de dépendances, de schéma ni de code photo.

**Extension des touches.** Ajout de [C-120](C-120-root-only-photo-alias.md) pour suivre séparément la limite antérieure des ZIP dont tous les fichiers de `uploads/` sont à la racine. Le propriétaire doit choisir le comportement en cas d’alias principal devenu inaccessible. Seule C-120 attend cet arbitrage et la fusion de C-117. Aucun changement de contrat dans C-117. Le critère général d’aller-retour reste ouvert. Le guide précise qu’une simple note imbriquée suffit à déclencher le contrôle de l’adresse principale.

**Versions.** La coordination confirme que `v1.24.0` est le dernier tag stable distant. La lecture des tags stables locaux montre le retrait de l’original partagé dès `v1.0.1`, et celui des trois copies de `v1.19.0` à `v1.24.0` incluse. Avertissement ajusté en conséquence. Aucune migration ni action de mise à niveau supplémentaire.

**Rejeu sur les deux APFS réels.** Suppression et remplacement, données synthétiques. Les 32 imports avec largeur facultative absente ou disponible selon le volume donnent 24 succès avec les mêmes GET principaux et six variantes fournies avant et après rattrapage, huit refus du véritable homonyme. La note compte pour un fichier ignoré lors des succès. Les 52 témoins de chemins et de graphies donnent 32 succès avec deux GET exacts, 16 refus de conflit fichier/dossier et quatre refus pour adresse déjà inaccessible. Les 16 changements de graphie du troisième fichier donnent quatre succès et douze refus. Les 16 contrôles des aperçus et de `srcset` donnent quinze succès et un refus. Aucun choix de navigateur déduit.

**Transferts.** Dix nouveaux ZIP produits sur l’insensible conservent leurs GET sur ce volume. Sur le sensible, huit refus avant bascule, note comprise. Les deux ZIP entièrement à la racine (`a83f6939`, `811d7ec0`) rendent 200 sans entrée ignorée, mais le GET de `COVER.JPG` répond 404 malgré la conservation des deux fichiers. Un second passage sur les mêmes ZIP avec rattrapage suspendu puis libéré confirme ce 404 aux deux étapes. Trois copies sont recréées après suppression et six après remplacement, sans échec. Comparaison sur ces dix mêmes ZIP avec le seul module `backupService.ts` de `efe3e50e` substitué dans l’arbre intégré, résultats identiques sur le sensible. Les refus vérifient les références et les empreintes des fichiers en place, le témoin ajouté, les accès session et jeton et l’intégrité du ZIP.

**Réattribution sur copie.** Les 48 essais de chemins conservent tous les GET initiaux. Après opération, 46 succès et deux refus C-110 sur l’insensible (`f8db4b86`, `d3d9a101`). Deux ZIP distincts produits en reproduisant ces refus (`511526a6`, `18380f42`) ont alimenté chacun les deux APFS. Les quatre réattributions isolées puis leurs quatre réexports se restaurent sans entrée ignorée. Contrôle du schéma, des 19 tables, des associations, des 20 GET principaux, des 60 GET de variantes et des sources intactes.

**Autres contrôles sur copies synthétiques.** Les 24 cas des trois suffixes, dont huit communs avec la matrice des chemins, conservent leurs deux GET. Les 30 arrêts de la réattribution ont été rejoués pour chacun des deux ZIP sur les deux volumes, soit 120 contrôles. La procédure distincte de retrait d’une entrée inutilisée donne 36 restaurations directes et 36 refus après panne injectée (18 erreurs de lecture des références et 18 erreurs de retrait) sur 72 essais. Les 36 copies corrigées se restaurent sans entrée ignorée. Les 18 refus après conservation volontaire de liens physiques sans panne système restent une preuve antérieure séparée.

**Contrôles locaux.** Node 26.15.0, format avant commits, types, lint et complexité ESLint maximale de 10 sur les sept fichiers backend. Les trois suites entrantes donnent 116 réussites. Les quatre suites ciblées donnent 563 réussites et six cas ignorés sur l’insensible, 571 réussites dont deux simulations supplémentaires sur le sensible. Les 40 tests ciblés de sauvegarde par volume sont compris dans ces suites. C-117 reste en relecture dans l’attente du signal de vérification ciblée réelle. Aucune validation complète ni couverture actualisée.

### 2026-12-27 · C-117 suspendue en attente de la décision du propriétaire

La relecture de `0c45b6d3` confirme que les deux GET principaux à 404 après import réussi des ZIP sans sous-dossier contreviennent au critère de restitution des octets aux adresses demandées. Les accords précédents ne couvrent pas non plus l’ensemble des huit refus avant bascule sur le volume sensible. Une simple note imbriquée peut déclencher le contrôle sans établir de conflit entre deux images indispensables. La création de [C-120](C-120-root-only-photo-alias.md) ne dispense d’aucun critère de C-117.

**Question transmise au propriétaire par la coordination le 27 décembre 2026.** Quelle règle appliquer dès C-117 ?

1. Refuser la restauration avant bascule dès que l’accès à une photo principale ne peut pas être garanti, avec ou sans sous-dossier, puis traiter la récupération dans C-120.
2. Admettre les huit refus et accepter temporairement les deux pertes d’accès documentées après import réussi, puis traiter ces deux cas dans C-120.

**Condition de reprise.** Aucune réponse reçue à ce stade. C-117 reprendra uniquement sur décision explicite du propriétaire transmise par la coordination. C-120 reste séparée et en attente. Sa réalisation ne conditionne pas la reprise de C-117.

### 2026-12-27 · Décision du propriétaire transmise par la coordination

« Dès C‑117, refuser avant remplacement si l’accès à une photo principale n’est pas garanti, avec ou sans sous-dossier. Réserver la procédure de récupération à C‑120. »

L’attente est levée. C-117 reprend sous la responsabilité de l’agent. La garantie vaut pour toute restauration réussie. La présence d’une note ne détermine pas le contrôle. Seule la future récupération de ce transfert sur copie isolée relève de C-120. Les deux procédures déjà décidées pour C-117 et la conservation des deux chemins indispensables quand elle est sûre restent en vigueur. Aucune migration ni réattribution automatique.

**Extension des touches.** Le refus `backupPhotoPathConflict` évoquait systématiquement un sous-dossier. La même erreur doit désormais pouvoir expliquer l’absence de chemin sûr à la racine. Les deux traductions de `backend/src/i18n/` sont ajustées ensemble, sans nouvelle clé ni changement du format de réponse.

### 2026-12-27 · Contrôle de l’adresse principale sur le volume cible

**Reproduction après intégration.** Décision consignée à `50ac6354`, puis fusion locale de `b673846d763b349aebdcf62a6f5b1f5788197b3f` à `b9e5888c9cfff4884dad1bb6363787bfba437638`. Aucun des quatre fichiers entrants de C-112 ne recoupe le diff. Les anciens ZIP jetables avaient été retirés. Sur APFS insensible, création de dix nouveaux ZIP après suppression ou remplacement et de dix témoins avant opération, cinq montages par route. Sur APFS sensible, chaque série donne huit refus avant bascule et deux imports 200 sans entrée ignorée suivis d’un GET de `/uploads/COVER.JPG` à 404. Pour les ZIP entièrement à la racine, préfixes SHA-256 `1679b9bc` et `f0aaaf64` après opération, `e19a9420` et `b322bbde` avant. Sur l’insensible, les deux séries gardent leurs GET et les bons octets.

**Correction à `c3d6936548def4d1cac3163b16c86d1a06c0545d`.** Au contrôle du nom littéral s’ajoute toujours celui de l’adresse principale construite par le site. Les comparaisons des adresses décodées restent en mémoire. Les seules destinations sont issues des entrées contrôlées du ZIP. Avant tout aplatissement ou rattrapage, exiger une entrée utilisable, sous sa graphie exacte pour un chemin imbriqué. À la racine, à défaut du nom exact, exiger une correspondance unique selon les sondes fixes de casse ASCII et de normalisation Unicode du volume de préparation. Une adresse illisible, cachée ou ambiguë entraîne un refus prudent. Un mot isolé dans un nom avec espaces ne devient pas pour autant une photo obligatoire. Les miniatures WebP restent facultatives. Aucun changement de l’omission à l’export, de C-107 à C-110, des plafonds, du schéma ni des deux routes de modification.

**Après, mêmes 20 ZIP vérifiés par empreinte.** Sur le sensible, les dix imports de chaque série sont refusés avant remplacement (400), avec ou sans note. Sur l’insensible, dix succès par série avec GET et octets exacts. La barrière libérée en `finally` permet d’observer les GET dès l’import, puis d’attendre le rattrapage et de comparer à nouveau. Après refus, aucun rattrapage lancé. Les références et les empreintes des fichiers en place, le témoin ajouté, la session, le jeton et le ZIP sont préservés.

**Contrôle complémentaire.** Sur chaque APFS, vingt autres essais des deux opérations partent d’une adresse principale déjà à 404. Avant correction, dix-huit imports la laissent inaccessible et deux fournissent les octets étrangers de `sub/missing.jpg` après aplatissement. Après correction, vingt refus avant bascule. Certains anciens témoins de largeur, d’espace, de virgule ou de tabulation vérifiaient uniquement un candidat de `srcset`. Leurs cas positifs fournissent et vérifient désormais aussi le fichier réellement demandé par `src`. Aucun choix de navigateur présumé.

**Non-régression.** La matrice des largeurs facultatives garde 24 succès et huit refus du véritable homonyme. Sur 52 essais des deux ordres, de la casse et des formes Unicode, 32 succès conservant les deux GET, 16 refus de conflit fichier/dossier et quatre refus d’alias déjà absents. Seize autres graphies donnent quatre succès et douze refus. Quinze succès et un conflit réel parmi les 16 contrôles des aperçus et candidats. Les 48 contrôles initiaux des chemins sont exacts, puis 46 succès et deux refus C-110 (`f66890fc`, `68f2ec1d`). Les 24 cas des trois suffixes, dont huit communs à cette matrice, conservent leurs deux GET.

**Récupérations de C-117.** Deux autres ZIP (`d4a0375b`, `0683b481`) issus de la reproduction des refus C-110 ont alimenté chacun les deux APFS. Les quatre réattributions sur copies isolées et leurs quatre réexports se restaurent sans entrée ignorée. Contrôle du schéma, des 19 tables, des associations, des 20 GET principaux, des 60 GET de variantes et des empreintes. Trente motifs d’arrêt vérifiés pour chaque couple ZIP et volume. Le retrait d’une entrée inutilisée donne 36 restaurations directes et 36 refus après panne injectée, avec restauration des 36 copies corrigées. Les 18 refus après conservation volontaire de liens physiques sans panne système restent une preuve historique distincte. Aucune procédure de récupération de C-120 réalisée.

**Contrôles locaux.** Node 26.15.0, format avant commits, types, lint et complexité ESLint maximale de 10 sur les sept fichiers TypeScript concernés. Les 63 tests filtrés de sauvegarde par volume recoupent les quatre suites ciblées, qui donnent 596 réussites et six cas ignorés sur APFS insensible, 604 réussites dont deux simulations supplémentaires sur APFS sensible. Les sondes de transfert utilisent les volumes réels. Un premier lancement groupé des tests des bouteilles et des traductions à deux workers a provoqué 33 échecs sur leur base SQLite commune. Le rejeu en série des cinq fichiers donne 250 réussites. C-117 repasse en relecture. Vérification réelle et couvertures actualisées en attente du signal de la coordination. Aucune migration ni action de mise à niveau requise.

### 2026-12-27 · Premier mot d’un nom composé et nom principal trop long

**Reproduction à `7044256f`.** Sur chacun des deux APFS réels, le GET de `/uploads/notes.txt%20holiday.jpg` renvoie les octets du JPEG et l’export contient aussi le texte ordinaire `notes.txt`. Avec ou sans `sub/notes.txt`, la restauration répondait 400. Dans un autre ZIP synthétique, une photo à la racine dont le nom contient 300 lettres puis `.jpg`, référencée sous ce nom exact, produisait réellement `ENAMETOOLONG` à l’écriture et HTTP 500 avant bascule. Ces trois échecs par volume sont reproduits par les tests de route.

**Correction à `ccc71f0a`.** Le contrôle de `src` reste obligatoire, même sans sous-dossier. Dans `srcset`, quand aucune virgule ne sépare le premier mot du reste du nom et de la largeur ajoutée, la suite terminée par une extension d’image ne constitue pas un descripteur valide. Les quatre ZIP du JPEG répondent maintenant 200, avec une ou deux notes ignorées, la même recette et les mêmes octets avant et après rattrapage. Les cibles principales en texte et le lien à la place d’un vrai candidat restent refusés. Les deux écritures de nom trop long donnent 400. L’erreur de collision garde son message. Les erreurs simulées `EIO`, `EACCES` et `ENOSPC` ainsi qu’un `ENAMETOOLONG` simulé sur une image sans rapport restent des 500. La traduction des erreurs de nom concerne l’écriture des fichiers requis, sans englober la lecture du ZIP.

**Transferts et récupération.** Les douze ZIP des nouveaux cas ont été rejoués à empreintes identiques. Les vingt ZIP de transfert ont été recréés sur l’insensible avant correction, puis réutilisés pour les deux versions sur chaque volume. Les dix témoins avant opération et les dix après suppression ou remplacement gardent chacun les GET attendus sur l’insensible et donnent chacun un refus sur le sensible. Les vingt cibles absentes par volume restent refusées. Contrôles de l’instance, des photos, de la session, du jeton et des empreintes en cas de refus. Les observations historiques de C-120 sont datées et renvoient au refus actuel. Sa procédure reste à faire séparément.

Les 48 essais de chemins donnent 46 succès et deux refus C-110 (`aaafd9be`, `0186d44e`). Deux autres ZIP reproduisant le conflit (`569895b8`, `40800fd0`) ont alimenté les quatre réattributions isolées, leurs quatre réexports et 120 contrôles d’arrêt. Les 36 copies corrigées après panne ont été restaurées. Les 18 refus après conservation volontaire sans panne restent une preuve antérieure distincte. Les contrôles de casse, de normalisation et de largeurs utilisent des GET directs sur données synthétiques, sans navigateur ni proxy. La règle relative à la graphie proche d’une largeur absente à la racine ne s’étend pas aux candidats imbriqués.

**Contrôles locaux.** Node 26.15.0, backend en série. Les 76 tests filtrés par volume recoupent les quatre suites photo, avec 607 réussites et six cas de coexistence ignorés sur l’insensible, 615 réussites dont deux simulations supplémentaires sur le sensible. Les cinq fichiers bouteilles et traductions donnent 250 réussites. Format, types et lint réussis. Complexité ESLint maximale de 10 sur les sept fichiers TypeScript du diff. Le service de sauvegarde (1 232 lignes) garde les règles d’écriture et de conflit communes. Les tests de sauvegarde (4 096 lignes) réutilisent les montages SQLite et les contrôles de refus. C-117 reste en relecture, sans action de mise à niveau. Vérification réelle et couvertures actualisées en attente du signal de la coordination.

### 2026-12-27 · Descripteur invalide avant une virgule dans un nom de photo

**Intégration et reproduction.** Fusion locale d’E-100 (`cd803852`) à `adea5ed4`, neuf chemins entrants distincts des treize de C-117. Sur les deux APFS réels, la recette référence `notes.txt holiday,summer.jpg`. Le GET de `/uploads/notes.txt%20holiday,summer.jpg` retrouve le JPEG. L’export contient aussi la note ordinaire `notes.txt` à la racine. Avec ou sans `sub/notes.txt`, la présence d’une virgule après `holiday` suffisait à rendre le texte obligatoire et l’import répondait 400. Par volume, les deux cas et dix autres descripteurs invalides échouaient parmi 96 tests filtrés.

**Correction à `728f7970`.** Pour chacune des trois adresses interpolées par `getUploadSrcSet`, contrôler le début du candidat selon les [règles HTML de lecture de srcset](https://html.spec.whatwg.org/multipage/images.html#parse-a-srcset-attribute). Une virgule interne au jeton fait partie de l’adresse. En fin de jeton elle peut terminer le candidat sans descripteur. Après un espace ASCII, `holiday` avant la virgule n’est ni une densité ni une largeur. Les essais gardent notamment la densité `1x`, la largeur seule ou accompagnée d’une hauteur, la virgule finale et les liens refusés aux adresses plausibles. La vérification indépendante de `src` reste obligatoire, même sans sous-dossier. Aucune destination ne provient d’une adresse décodée.

**Rejeu.** Parmi seize nouveaux ZIP rejoués à empreintes identiques, les quatre refus du JPEG avec virgule deviennent des 200, avec une ou deux notes ignorées. Identifiant, référence et octets du GET concordent avec la source avant et après rattrapage. Les quatre cas sans virgule restent à 200. Les quatre adresses principales visant réellement le texte, les deux liens et les deux noms excessifs restent refusés avant bascule. Les vingt ZIP de transfert recréés sur l’insensible, dix avant opération et dix après suppression ou remplacement, donnent les bons GET sur l’insensible et un refus préservant les données et les accès sur le sensible, aux deux révisions. Les vingt cibles absentes par volume restent refusées. La récupération de ce transfert demeure réservée à C-120.

**Autres contrôles.** Les 52 témoins de casse, de normalisation et d’ordre donnent 32 succès avec les deux GET exacts, 16 refus de conflit fichier/dossier et quatre refus d’alias déjà absents. Les 48 cas de chemins donnent 46 succès et deux refus C-110 (`8e56b743`, `80df83b6`). Deux autres ZIP (`45af0fae`, `db89403c`) ont alimenté les quatre réattributions sur copies isolées, leurs quatre réexports et 120 arrêts sûrs. Les 36 corrections après panne de vérification ou de retrait se restaurent aussi. Les 18 refus après conservation volontaire sans panne restent historiques.

**Quotas.** Les sondes locales en série ont rapproché les envois, les réponses et leurs en-têtes sans appel à la remise à zéro des compteurs. Avant correction, 838 réponses sur 30 instances de test isolées. Après correction, 4 756 réponses sur 138 instances. Aucun envoi sans réponse ni 429. Maximum par instance de 20 appels API sur 600, sauvegardes comprises. La série la plus chargée en sauvegardes atteint 10 sur 10. Les suites permanentes conservent leur isolation habituelle et restent hors de ce relevé. Ces essais directs ne mesurent ni le choix du navigateur ni le passage par nginx. Les quatre profils sur pile restent à contrôler séparément.

**Validation locale.** Node 26.15.0, backend strictement en série. Les 96 tests filtrés passent sur chaque volume et recoupent les quatre suites photo. Sur l’insensible, 627 réussites et six cas de coexistence ignorés. Sur le sensible, 635 réussites dont deux simulations supplémentaires. Les cinq fichiers bouteilles et traductions donnent 250 réussites. Format, types et lint réussis. Complexité ESLint maximale de 10 sur les sept fichiers TypeScript concernés. Les aides locales du service de sauvegarde (1 257 lignes) séparent l’analyse des descripteurs du contrôle de l’adresse principale. Les tests de sauvegarde (4 130 lignes) réutilisent les montages d’import et de refus. C-117 reste en relecture, sans action de mise à niveau. Vérification réelle et couvertures actualisées en attente du signal de la coordination.

### 2026-12-27 · Intégration d’E-112 et préparation de la validation

Fusion locale de `8a8381f4` à `959925a0`. Les quinze chemins entrants sont distincts des treize de C-117. Renommage de la branche locale encore inédite en `fix/C-117-keep-referenced-photos`. Le backend entier, les constructeurs d’adresses et le composant de photo, les deux guides concernés et la fiche C-120 ont les mêmes objets Git qu’à `728f7970`. Les résultats APFS ci-dessus restent ceux des sondes à `adea5ed4` et `728f7970`. Parmi les 138 instances de la seconde révision, 18 atteignent 10 sauvegardes sur 10 sans 429. Les 5 594 réponses cumulées des deux révisions ne mesurent aucun profil de pile.

### 2026-12-27 · Validation ciblée et PR 454

Le ciblé réel à `c66a034f4a003fc8b540dc491ef084eaa60d89de`, base `8a8381f4996704f5dea3da3668b9cc2a523eb3f8`, passe les 24 commandes sur tête propre. Backend en série, 3 289 réussites et six cas de coexistence ignorés sur le volume insensible. Parité Compose, Smoke et UID personnalisé réussis. Les quatre profils Playwright passent sur leurs piles isolées. Les marges ci-dessous portent sur chaque lancement entier et incluent les requêtes sans réponse. Aucun HTTP 429.

| Profil | Tests réussis | Requêtes | Sans réponse | Décompte API | Marge sur 600 |
| --- | ---: | ---: | ---: | ---: | ---: |
| chromium-main | 29 | 387 | 0 | 387 | 213 |
| chromium-menus | 10 | 188 | 2 | 188 | 412 |
| chromium-public | 22 | 345 | 0 | 345 | 255 |
| mobile | 22 | 344 | 0 | 344 | 256 |

Les deux requêtes sans réponse ont été transmises par nginx. Le ciblé ne vaut pas contrôle complet. La [PR 454](https://github.com/Lulu300/carta-cocktail/pull/454) porte le bilan du dernier commit, les couvertures et l’état de la CI. Aucune migration ni action de mise à niveau requise. C-120 reste à réaliser après la fusion de C-117.
