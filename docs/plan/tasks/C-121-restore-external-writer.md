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

Le 27 décembre 2026, pendant [C-113](C-113-write-lock-waits.md), un processus distinct a tenu `BEGIN IMMEDIATE` sur la base active jusqu’après la réponse de `POST /api/backup/import`. Essai local sur copies synthétiques, avec une vraie session, une archive valide et un dossier de photos vide.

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

Sonde sur macOS avec Prisma 7.10.1. Le réglage à 5 000 ms reproduit celui de l’ancienne connexion. Aucun changement de la bascule dans C-113.
