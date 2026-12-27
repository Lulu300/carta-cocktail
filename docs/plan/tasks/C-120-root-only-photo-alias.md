---
id: C-120
title: "Guider la récupération sur copie isolée après refus d’un transfert pour alias de casse"
phase: C
lane: backend
criticite: haute
effort: M
status: done
owner: agent
depends_on: [C-117]
touches: [docs/operations.md, backend/src/routes/backup.test.ts, README.md]
sources: []
branch: docs/C-120-root-only-photo-alias
pr: 456
---

## Contexte

Le 27 décembre 2026, avant la correction de [C-117](C-117-keep-referenced-photos.md), un transfert entre deux volumes APFS réels a révélé une limite antérieure. Les fichiers de `uploads/` sont tous à sa racine. Le nom littéral en base et le chemin demandé en HTTP peuvent désigner deux fichiers différents. Le [guide de restauration](../../operations.md#fichiers-des-sous-dossiers-de-uploads) recommande un essai sur une installation séparée. Le refus actuel est décrit dans [Adresse principale inaccessible sur le volume cible](../../operations.md#adresse-principale-inaccessible-sur-le-volume-cible).

## Problème constaté

Sur APFS insensible à la casse, une recette référence `COVER.JPG#photo.jpg`. Le fichier portant ce nom littéral et `cover.jpg` ont des octets distincts. Le fragment ne part pas dans la requête. Le GET de `/uploads/COVER.JPG` répond 200 avec les octets de `cover.jpg`, avant et après suppression d’une troisième recette ou remplacement de sa photo. L’export réussit.

Le 27 décembre 2026, à `0c45b6d3`, les deux restaurations sur APFS sensible ont répondu HTTP 200 avec `skippedFiles: 0`. La référence et les deux fichiers étaient intacts, mais le GET principal a répondu 404 après rattrapage. La recette avait perdu l’accès à l’image à cette adresse. Aucune suppression de ces octets par les deux routes n’a été observée.

Lors du même essai, les deux ZIP rendaient les bons octets sur le volume d’origine. Avec un fichier imbriqué, même une note normalement ignorée, la restauration était déjà refusée sur le volume sensible. Depuis `c3d69365`, elle est aussi refusée sans sous-dossier quand la graphie proche ne permet pas de retrouver la photo principale. Une largeur WebP facultative déjà absente est un cas différent.

## Ce qu'il faut faire

Après fusion de C-117, documenter et éprouver uniquement la récupération sur copie isolée pour ce transfert refusé. Exiger une preuve de l’association entre la recette et les octets servis sur le volume source. Préserver l’archive originale et l’instance active. Arrêter la procédure au moindre doute.

## Critères d'acceptation

- [x] Le guide limite les opérations à une copie isolée et préserve le ZIP source, vérifié par empreinte, ainsi que chaque contenu nécessaire.
- [x] La procédure s’arrête si la bonne association, le contenu servi ou la disponibilité des noms nécessaires ne peut pas être établi sans ambiguïté.
- [x] Après restauration de la copie sur le volume cible, les bonnes recettes retrouvent leurs photos. Les GET et les octets attendus sont vérifiés après rattrapage puis après un nouvel export et une nouvelle restauration.
- [x] Aucun changement du refus avant bascule de C-117, aucune réattribution automatique ni migration.

## Tests à ajouter ou adapter

- Reproduire sur données synthétiques les transferts refusés après suppression et remplacement, avec et sans note. Conserver les preuves des GET et des contenus distincts sur la source.
- Exécuter les étapes du guide sur des copies jetables. Vérifier les associations, les noms et empreintes des fichiers, les GET et les variantes sur la destination, puis le nouvel aller-retour.
- Vérifier l’arrêt sans altération de l’original en cas d’identité incertaine, de fichier absent, d’empreinte discordante, de plusieurs graphies possibles ou de collision de noms, y compris les miniatures réservées.

## Points d'attention

Ne déduire aucune destination d’écriture d’une adresse décodée. Une ressemblance de noms ne prouve ni l’identité du fichier ni son association avec une recette. Distinguer cette procédure du retrait d’une entrée inutilisée et de la réattribution séparée sur copie approuvés pour C-117. Ne contourner aucun contrôle de restauration.

## Journal

### 2026-12-27 · Arbitrage demandé par la coordination

À `2bfc7ead`, deux transferts sans fichier imbriqué donnent un GET principal à 404 sur le sensible après import réussi (préfixes SHA-256 `d62dd304` et `e0576559`). Les huit témoins avec fichier imbriqué sont refusés avant bascule. Les dix ZIP retrouvent les bons GET sur l’insensible. L’examen du code à `b26bffa4` explique l’antériorité du contrôle limité aux noms littéraux pour les ZIP entièrement à la racine.

À `1edc8a0f`, après intégration locale de `a88b04c5`, dix nouveaux ZIP donnent les mêmes résultats. Les deux ZIP sans sous-dossier portent les empreintes `a83f6939` (suppression) et `811d7ec0` (remplacement). Avec ces dix ZIP sur le sensible, substituer le seul module `backupService.ts` de `efe3e50e` au service intégré reproduit les huit refus et les deux 404 après import réussi.

**Que faire si l’alias de casse de la photo principale devient inaccessible au transfert ?** Trois options ont été soumises au propriétaire.

1. Refuser avant bascule et guider la correction sur une copie.
2. Conserver le comportement actuel et documenter la récupération après un import qui peut laisser le GET en erreur.
3. Réattribuer automatiquement la photo en cas de certitude et refuser avant bascule en cas de doute.

**Reprise après réponse du propriétaire transmise par la coordination et fusion de C-117 dans `develop`.** Aucun choix acquis et aucune mise en œuvre dans C-117.

### 2026-12-27 · Décision du propriétaire transmise par la coordination

« Dès C‑117, refuser avant remplacement si l’accès à une photo principale n’est pas garanti, avec ou sans sous-dossier. Réserver la procédure de récupération à C‑120. »

C-117 assure le refus. C-120 redevient autonome et reste à faire après fusion de C-117. Sa seule portée est la procédure sur copie isolée pour ce transfert. Aucun changement de comportement en production.

### 2026-12-27 · Récupération sur copie et essais locaux

Sur la base `8126b472` après fusion de C-117, [procédure de transfert](../../operations.md#récupérer-sur-copie-un-transfert-refusé-pour-la-casse) et tests à `dffba632301c7f3347f4c83263c5bccbaf211d26`. Une preuve indépendante de l’identité et le corps du GET sur l’essai source sont indispensables. Après confirmation, un nouveau ZIP conserve chaque entrée et ajoute le JPEG servi sous `transfert-<id>.jpg`. Seul le champ `imagePath` de la recette identifiée change dans la base de travail. Aucun nom d’écriture ne vient d’une URL. Ni retrait d’entrée inutilisée, ni déplacement d’une image à la place d’une miniature. Aucune modification du code de production, du contrat ou du schéma.

**Transfert réel de données synthétiques entre APFS.** Avant et après suppression de la troisième recette ou remplacement de sa photo, le GET de `/uploads/COVER.JPG` rend 200 et le SHA-256 de `cover.jpg` (`28bf73ea`), distinct du fichier littéral (`7c50e31b`). Après restauration sur l’insensible, même résultat et même identité de fichier pour les deux graphies. Les quatre ZIP, sans puis avec note, ont pour préfixes SHA-256 `b156ff4b` et `cb7057d8` après suppression, `f48447c3` et `96eb3266` après remplacement. Sur le sensible, quatre refus HTTP 400 avant bascule, sans rattrapage. Références, fichiers, recette témoin, session et jeton restent utilisables. Aucune copie de prérestauration ajoutée.

**Récupération.** Exécution du script extrait du guide sur les quatre duplicatas. Comparaison des entrées, du schéma et des 19 tables. Les quatre restaurations sur le sensible ignorent uniquement la note quand elle existe. Les quatre nouveaux exports se restaurent sur le sensible sans fichier ignoré. Après chaque rattrapage, vérification des associations et des fichiers, dont les deux JPEG initiaux. Sur ces huit restaurations, 20 GET principaux et 60 GET de variantes rendent les octets attendus. Les 30 copies régénérées n’ont connu aucun échec. Les variantes omises à l’export sont comparées à une génération témoin depuis l’original stocké. Les empreintes des ZIP de départ et de leurs duplicatas restent intactes.

**Arrêts et limites.** Sur chacun des quatre ZIP, 52 motifs d’arrêt sur copies, dont identité ou relevé incohérent, réponse absente ou changée, références multiples, fichier manquant, lien, doublon, casse, NFC et NFD, nom occupé ou miniature réservée absente. Aucun résultat accepté ni original altéré. Les autres noms de photos sont limités à des noms simples ASCII. Les sondes locales sur 24 instances isolées donnent 372 réponses pour 372 envois, dont quatre refus attendus et aucun 429. Maximum par instance de 3 appels API sur 600 et 2 sauvegardes sur 10. Les suites permanentes restent hors de ce relevé. Aucun essai par navigateur ou proxy.

**Relecture.** Node 26, backend en série. Les six tests du guide (Python 3.9 ou ultérieur) passent sur chaque volume et font partie des quatre suites photo. Sur l’insensible, 633 réussites et six cas de coexistence ignorés. Sur le sensible, 641 réussites. Format, types, lint et compilation du backend réussis. Vérification réelle, couvertures, publication et CI en attente du signal de la coordination. Aucune action de mise à niveau requise.

### 2026-12-27 · Précisions après relecture de `4d863bee`

Le contrôle de l’essai source énumère les entrées réelles et examine les chemins fixes sans suivre les liens. Il exige un seul lien par fichier ordinaire et compare le couple appareil et inœud pour les deux graphies. Les deux essais doivent utiliser la même version comprenant le refus de C-117. Les tests repèrent chaque script par son titre et signalent explicitement un échec au lancement de Python.

**Extension des touches autorisée.** Le [README, section Running Tests](../../../README.md#running-tests), précise le prérequis des tests backend et de la couverture, qui exécutent les scripts du guide. La borne Python 3.9 est déduite de l’usage de `str.removeprefix`. Les essais locaux utilisent Python 3.15.3 avec `sqlite3`, `zipfile` et la compression DEFLATE de `zlib`. Aucun changement des dépendances du serveur ou de la CI.

**Contrôles à `536d8fb6`.** Le script de transfert est identique à celui des quatre récupérations précédentes (SHA-256 `1a0801b7a3095572b2e6b01a54a52f3b02c79698e75a3a228f8589d8452a2600`). Les 97 empreintes du dossier précédent concordent. Avec les deux JPEG synthétiques reproduits à empreintes égales, la commande de contrôle imprimée confirme l’identité sur APFS insensible. Sur 28 essais en lecture seule, ce seul cas réussit. Les 27 arrêts incluent les graphies concurrentes sur le sensible, une graphie unique incorrecte, les absences, les dossiers, les liens symboliques et les liens physiques supplémentaires. Les inventaires et contenus restent inchangés.

Un processus de test avec un `PATH` privé sans Python échoue comme prévu avec `Could not start python3 for the recovery guide. Check PATH. spawnSync python3 ENOENT`. Avec le chemin habituel, les huit tests du guide passent sur chaque APFS et sont inclus dans les quatre suites photo. Sur l’insensible, 635 réussites et six cas de coexistence ignorés. Sur le sensible, 643 réussites. Format, types, lint et compilation du backend réussis. Aucune image publiée testée. La validation réelle et la publication attendent le signal de la coordination.

### 2026-12-27 · Intégration et [PR 456](https://github.com/Lulu300/carta-cocktail/pull/456)

Après intégration de `c64ef27951ae73066bc95a4d065787dfbf88f356`, les 14 fichiers entrants sont distincts des quatre fichiers de C-120. Les deux scripts du guide, les tests de restauration et les protections de C-117 sont identiques aux versions relues à `89414245`. Les 97 et 52 empreintes des deux campagnes APFS concordent. Les 28 essais d’identité complètent les quatre transferts antérieurs. Sur le sensible, le test constate l’arrêt avant de simuler séparément la transformation avec les octets synthétiques connus. Sur une source réelle, tout arrêt impose d’abandonner la procédure.

Vérification ciblée de `ce15fe1e2d28c6db17a15aa6a04e5014f728b9cd` réussie sur tête propre, 24 commandes sans chemin hors périmètre. Parité Compose, backend en série (3 297 réussites et six cas ignorés sur le volume insensible), Smoke avec essai d’UID personnalisé et 83 essais Playwright réussis. Chaque ligne inclut la préparation et toutes les requêtes du lancement, indépendamment des fenêtres de débit.

| Profil ciblé | Envois | Sans réponse | Marge sur 600 | HTTP 429 |
| --- | ---: | ---: | ---: | ---: |
| chromium-main | 387 | 0 | 213 | 0 |
| chromium-menus | 186 | 0 | 414 | 0 |
| chromium-public | 346 | 0 | 254 | 0 |
| mobile | 344 | 0 | 256 | 0 |

La PR consigne le bilan complet du dernier commit, les couvertures et la CI. Aucune action de mise à niveau requise.
