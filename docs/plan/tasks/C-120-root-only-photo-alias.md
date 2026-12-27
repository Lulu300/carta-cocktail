---
id: C-120
title: "Traiter une adresse principale devenue inaccessible après transfert d’un ZIP sans sous-dossier"
phase: C
lane: backend
criticite: haute
effort: M
status: blocked
owner: mixed
depends_on: [C-117]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts, docs/operations.md]
sources: []
branch:
pr:
---

## Contexte

Pendant [C-117](C-117-keep-referenced-photos.md), un transfert entre deux volumes APFS réels a révélé une limite antérieure. Les fichiers de `uploads/` sont tous à sa racine. Le nom littéral en base et le chemin demandé en HTTP peuvent désigner deux fichiers différents. Le [guide de restauration](../../operations.md#fichiers-des-sous-dossiers-de-uploads) recommande déjà un essai sur une installation séparée.

## Problème constaté

Sur APFS insensible à la casse, une recette référence `COVER.JPG#photo.jpg`. Le fichier portant ce nom littéral et `cover.jpg` ont des octets distincts. Le fragment ne part pas dans la requête. Le GET de `/uploads/COVER.JPG` répond 200 avec les octets de `cover.jpg`, avant et après suppression d’une troisième recette ou remplacement de sa photo. L’export réussit.

Sur APFS sensible, les deux ZIP sont restaurés avec HTTP 200 et `skippedFiles: 0`. La référence et les deux fichiers sont intacts, mais le GET principal répond 404 après rattrapage. La recette perd l’accès à l’image à cette adresse. Aucune suppression de ces octets par les deux routes n’a été observée.

Sur le volume d’origine, les mêmes ZIP rendent les bons octets. Avec un fichier imbriqué, même une note normalement ignorée, C-117 refuse déjà sur le sensible quand la graphie proche ne permet pas de retrouver la photo principale. Une largeur WebP facultative déjà absente est un cas différent.

## Ce qu'il faut faire

Après décision du propriétaire et fusion de C-117, reproduire le transfert sur la base courante. Mettre en œuvre uniquement le choix consigné au Journal. Adapter le guide et les tests à ses conséquences pour une restauration complète et pour la récupération sur copie.

## Critères d'acceptation

- [ ] Le choix du propriétaire et le comportement attendu en cas d’ambiguïté sont consignés.
- [ ] Les deux opérations et les mêmes ZIP transférés entre volumes permettent de vérifier le résultat retenu, par les références, les octets et les GET après rattrapage.
- [ ] Le ZIP source et tous les contenus nécessaires restent intacts. Tout refus intervient avant bascule et laisse l’instance, la session et le jeton utilisables.
- [ ] Les témoins sans conflit et les contrôles de C-107 à C-110 et C-117 restent conformes. Le guide décrit comment vérifier la restauration et s’arrêter en cas de doute.

## Tests à ajouter ou adapter

- Rejouer les deux ZIP de principe sur les deux types de volumes avec des données synthétiques. Comparer les empreintes des fichiers littéraux et servis, les références et les compteurs avant et après rattrapage.
- Contrôler une graphie exacte, une cible absente dès le départ et plusieurs graphies possibles. Vérifier la distinction avec une largeur WebP facultative.
- Répéter avec une note, une autre image, un second chemin demandé et un troisième homonyme en sous-dossier. En cas de refus, comparer les données en place, les accès et le ZIP.
- Tester sur copie isolée la récupération retenue et ses conditions d’arrêt, puis exporter et restaurer le résultat.

## Points d'attention

Ne déduire aucune destination d’écriture d’une adresse décodée. Une ressemblance de noms ne prouve ni l’identité du fichier ni son association avec une recette. Ne pas confondre ce transfert avec le retrait d’une entrée inutilisée ou la réattribution séparée sur copie approuvés pour C-117. Aucun changement de contrat avant décision.

## Journal

### 2026-12-27 · Arbitrage demandé par la coordination

À `2bfc7ead`, deux transferts sans fichier imbriqué donnent un GET principal à 404 sur le sensible après import réussi (préfixes SHA-256 `d62dd304` et `e0576559`). Les huit témoins avec fichier imbriqué sont refusés avant bascule. Les dix ZIP retrouvent les bons GET sur l’insensible. L’examen du code à `b26bffa4` explique l’antériorité du contrôle limité aux noms littéraux pour les ZIP entièrement à la racine.

À `1edc8a0f`, après intégration locale de `a88b04c5`, dix nouveaux ZIP donnent les mêmes résultats. Les deux ZIP sans sous-dossier portent les empreintes `a83f6939` (suppression) et `811d7ec0` (remplacement). Avec ces dix ZIP sur le sensible, substituer le seul module `backupService.ts` de `efe3e50e` au service intégré reproduit les huit refus et les deux 404 après import réussi.

**Que faire si l’alias de casse de la photo principale devient inaccessible au transfert ?** Trois options ont été soumises au propriétaire.

1. Refuser avant bascule et guider la correction sur une copie.
2. Conserver le comportement actuel et documenter la récupération après un import qui peut laisser le GET en erreur.
3. Réattribuer automatiquement la photo en cas de certitude et refuser avant bascule en cas de doute.

**Reprise après réponse du propriétaire transmise par la coordination et fusion de C-117 dans `develop`.** Aucun choix acquis et aucune mise en œuvre dans C-117.
