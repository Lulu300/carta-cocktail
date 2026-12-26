---
id: C-109
title: "Empêcher un fichier racine de casse différente de prendre la place d’une copie régénérable"
phase: C
lane: backend
criticite: basse
effort: S
status: blocked
owner: mixed
depends_on: [C-107]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts]
sources: []
branch:
pr:
---

## Contexte

Depuis [C-100](C-100-orphan-photo-cleanup.md), l’export omet les copies réduites d’un original moderne qui en est le seul propriétaire. [C-106](C-106-restore-root-photo-variants.md) compare les noms du ZIP à l’identique et laisse la création exclusive refuser les collisions du volume. [C-107](C-107-nested-namesake-regenerable-variant.md) refuse la restauration quand un fichier occupe la place d’une copie à recréer **et** qu’un fichier de sous-dossier porte le nom de cette copie.

## Problème constaté

**Sonde du 2026-12-26**, sur un volume insensible à la casse (APFS), avec une base de test et des images synthétiques.

- un original moderne `U.webp` référencé, sans ses copies dans le ZIP ;
- un autre fichier à la racine nommé comme la copie `U-480.webp` en majuscules ;
- aucun fichier de sous-dossier de ce nom.

L’import répond 200 avec `skippedFiles = 0`. Le rattrapage tient la copie pour présente et ne la recrée pas. Le fichier à la racine est servi à sa place. Le résultat est le même sur le service d’avant C-107 et après.

Sur un volume sensible à la casse, les deux fichiers coexistent et la copie est recréée.

## Ce qu'il faut faire

Demander d’abord la décision du propriétaire : refuser cette archive (HTTP 400), ou garder le comportement actuel. Une instance dont le volume ne distingue pas la casse peut exporter un tel fichier s’il a été renommé à la main, et la restauration fonctionne aujourd’hui.

## Critères d'acceptation

- [ ] La décision du propriétaire est consignée.
- [ ] Le comportement décidé est testé sur un volume insensible et sur un volume sensible à la casse, avec les trois suffixes et les données en place inchangées en cas de refus.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), réutiliser la simulation d’un volume insensible à la casse des cas de C-107.

## Points d'attention

Ne pas écrire de fichier à partir d’un nom lu dans la base. La comparaison doit suivre les règles du volume cible.

## Journal

### 2026-12-26 · En attente de la décision du propriétaire

**Question posée au propriétaire.** Un fichier à la racine du ZIP, seul, qui ne diffère d’une copie réduite à recréer que par la casse, sans homonyme dans un sous-dossier : sur un volume où les deux noms entrent en collision, faut-il refuser la restauration (HTTP 400) avant toute bascule, ou garder le comportement actuel ?

Aucune réponse à ce jour. Rien n’est mis en œuvre.

**Reprise.** Quand le propriétaire a choisi entre ces deux comportements, puis que [C-107](C-107-nested-namesake-regenerable-variant.md) est intégrée.
