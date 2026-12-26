---
id: C-109
title: "Empêcher un fichier racine de casse différente de prendre la place d’une copie régénérable"
phase: C
lane: backend
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: [C-107]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts, docs/operations.md, docs/plan/tasks/C-110-root-case-variant-other-copies.md]
sources: []
branch: fix/C-109-root-case-variant-takes-copy-slot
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

**Décision du propriétaire (2026-12-26).** Refuser aussi ce cas, même si certaines sauvegardes acceptées jusqu’ici ne le sont alors plus. Une instance dont le volume ne distingue pas la casse peut exporter un tel fichier s’il a été renommé à la main.

Une copie à régénérer s’entend comme dans C-107 : absente de la racine du ZIP sous son nom exact, avec un seul original moderne qui se décode et tient dans 5 Mio.

- Si un fichier à la racine, sans homonyme en sous-dossier, entre en collision avec cette copie selon les règles du volume cible, refuser toute la restauration (HTTP 400) avant toute bascule. La base, les photos et les accès sont conservés.
- Si les deux noms peuvent coexister sur le volume, autoriser la restauration : conserver le fichier et régénérer la copie.
- Retirer alors la « limite connue » de [docs/operations.md](../../operations.md) et y décrire le refus.

## Critères d'acceptation

- [x] La décision du propriétaire est consignée.
- [ ] Sur un volume où les deux noms entrent en collision, la restauration est refusée en 400 avant toute bascule, pour les trois suffixes, et la base, les photos et les accès sont inchangés.
- [ ] Sur un volume où les deux noms coexistent, la restauration réussit pour les trois suffixes, le fichier est conservé et la copie régénérée.
- [ ] `docs/operations.md` décrit le refus à la place de la limite connue.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), couvrir les trois suffixes sur les deux types de volumes. Réutiliser la simulation d’un volume insensible à la casse des cas de C-107.

## Points d'attention

Ne pas écrire de fichier à partir d’un nom lu dans la base. La comparaison doit suivre les règles du volume cible.

## Journal

### 2026-12-26 · En attente de la décision du propriétaire

**Question posée au propriétaire.** Un fichier à la racine du ZIP, seul, qui ne diffère d’une copie réduite à recréer que par la casse, sans homonyme dans un sous-dossier : sur un volume où les deux noms entrent en collision, faut-il refuser la restauration (HTTP 400) avant toute bascule, ou garder le comportement actuel ?

Aucune réponse à ce jour. Rien n’est mis en œuvre.

**Reprise.** Quand le propriétaire a choisi entre ces deux comportements, puis que [C-107](C-107-nested-namesake-regenerable-variant.md) est intégrée.

### 2026-12-26 · Décision reçue

**Question posée au propriétaire, mot pour mot.** « Pour C‑109, la fiche demande ton arbitrage sur les archives sans homonyme en sous-dossier. Sur un disque qui ne distingue pas les majuscules, un fichier renommé à la racine comme “U-480.WEBP” peut remplacer silencieusement la miniature “U-480.webp”. Faut-il étendre le refus HTTP 400 à ce cas, même si certaines sauvegardes auparavant acceptées seront refusées ? Sur un disque où les deux noms peuvent coexister, la restauration resterait autorisée. »

**Réponse.** « Oui ».

L’attente consignée ci-dessus est levée. La fiche passe en `todo`, `owner: agent`. Elle reste dépendante de C-107 : l’implémentation se fera sur sa propre branche après son intégration. `docs/operations.md` est ajouté à `touches` pour la limite connue à remplacer. Aucun code n’est changé ici.
