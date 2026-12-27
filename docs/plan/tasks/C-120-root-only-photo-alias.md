---
id: C-120
title: "Guider la récupération sur copie isolée après refus d’un transfert pour alias de casse"
phase: C
lane: backend
criticite: haute
effort: M
status: todo
owner: agent
depends_on: [C-117]
touches: [docs/operations.md, backend/src/routes/backup.test.ts]
sources: []
branch:
pr:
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

- [ ] Le guide limite les opérations à une copie isolée et préserve le ZIP source, vérifié par empreinte, ainsi que chaque contenu nécessaire.
- [ ] La procédure s’arrête si la bonne association, le contenu servi ou la disponibilité des noms nécessaires ne peut pas être établi sans ambiguïté.
- [ ] Après restauration de la copie sur le volume cible, les bonnes recettes retrouvent leurs photos. Les GET et les octets attendus sont vérifiés après rattrapage puis après un nouvel export et une nouvelle restauration.
- [ ] Aucun changement du refus avant bascule de C-117, aucune réattribution automatique ni migration.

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
