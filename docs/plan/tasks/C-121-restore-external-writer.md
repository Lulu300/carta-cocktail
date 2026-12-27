---
id: C-121
title: "Vérifier la sécurité de la restauration sans WAL sous verrou externe"
phase: C
lane: backend
criticite: haute
effort: M
status: todo
owner: agent
depends_on: [C-113]
touches: [backend/src/services/backupService.ts, backend/src/lib/prisma.ts, backend/src/routes/backup.test.ts, backend/src/test/databaseLock.ts, docs/operations.md]
sources: []
branch:
pr:
---

## Contexte

Le [guide d’exploitation](../../operations.md) réserve la base à un seul backend. La maintenance empêche deux requêtes du serveur d’écrire pendant la bascule. Un autre programme qui ouvre directement le fichier ne passe pas par cette protection.

## Problème constaté

Le 27 décembre 2026, pendant [C-113](C-113-write-lock-waits.md), un processus distinct a tenu `BEGIN IMMEDIATE` sur la base active jusqu’après la réponse de `POST /api/backup/import`. Essais locaux sur copies synthétiques, avec une vraie session et une archive valide.

Avec `SQLITE_WAL=false`, la restauration a répondu 200 et le fichier de la base a changé d’identité (`stat.ino`) pendant le verrou. Même résultat avec `busy_timeout` à 5 000 et à 0 ms. Le checkpoint n’a pas d’effet dans ce mode. En WAL, le checkpoint occupé a donné 500 avant tout remplacement dans les deux essais.

Le tiers n’a modifié aucune ligne et a annulé sa transaction. Aucune perte de données n’a été observée. Le risque à étudier est celui d’une écriture sur l’ancien fichier ou d’un journal qui ne correspondrait plus à la base. La fréquence en exploitation est inconnue.

## Ce qu'il faut faire

Établir sur copie isolée les conséquences d’une écriture tierce et les garanties possibles avant le remplacement. Examiner la fenêtre entre la vérification et le renommage, y compris en WAL. Proposer une protection ou une consigne d’exploitation selon les résultats. Soumettre toute décision de produit au propriétaire avant de modifier le contrat.

## Critères d'acceptation

- [ ] Le comportement et le risque sont établis dans les deux modes, avec et sans écriture tierce, avant et après la bascule.
- [ ] Les limites de la protection et les précautions d’exploitation sont documentées.
- [ ] Si une restauration est refusée avant la bascule, les données, photos et sessions restent en place. La restauration ordinaire et sa reprise restent couvertes.

## Tests à ajouter ou adapter

Utiliser un processus distinct, une archive et des dossiers synthétiques privés. Synchroniser les requêtes sur le verrou. Comparer les lignes vues par chaque connexion, le fichier actif, les journaux SQLite et les photos après fermeture puis réouverture.

## Points d'attention

Ne jamais tenter cette expérience sur une installation ou une sauvegarde réelle. Un test ponctuel du verrou ne garantit pas l’absence d’un autre programme au moment du renommage. Ne pas appliquer automatiquement le 503 des modifications ordinaires à la restauration.

## Journal

### 2026-12-27 · Découverte pendant C-113

La première sonde sur macOS avec Prisma 7.10.1 comparait deux délais sur le code modifié, sans photos. Une seconde sonde a utilisé deux archives Git compilées séparément, leurs réglages d’origine et des photos distinctes dans l’archive et sur la base active. Les fichiers suivis extraits correspondent aux objets Git des deux SHA.

En DELETE sous verrou maintenu, la base `c64ef279` (5 000 ms) a répondu 200 en 29,1 ms et C-113 `54ba85f7` (0 ms) en 24,3 ms. Sur les deux versions, le chemin désignait déjà un nouvel inode et le serveur lisait les données restaurées avec la nouvelle photo. La session précédente était invalidée. Le tiers lisait encore les anciennes données avant son annulation. Après fermeture et réouverture, le contrôle d’intégrité a réussi. Le remplacement sous verrou sans WAL précède donc C-113.

Le refus en WAL sous verrou maintenu précède aussi C-113. Les résultats différents en cas de libération brève pendant le checkpoint sont consignés dans le Journal de C-113. Aucune écriture tierce testée ici.
