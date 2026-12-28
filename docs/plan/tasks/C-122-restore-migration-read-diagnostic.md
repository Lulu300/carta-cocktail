---
id: C-122
title: "Diagnostiquer un échec de lecture du répertoire des migrations pendant la validation d’une restauration"
phase: C
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-114]
touches: [backend/src/routes/backup.test.ts, backend/src/services/backupService.test.ts]
sources: []
branch: feature/C-122-restore-migration-read-diagnostic
pr: 477
---

## Contexte

Lors de la restauration, [`validateDatabase`](../../../backend/src/services/backupService.ts) compare la version du schéma de la base extraite à la dernière migration livrée avec l’application. Ce contrôle intervient après la lecture du ZIP traitée par [C-114](C-114-backup-read-error-invalid.md).

## Problème constaté

**Hypothèse par lecture du code le 28 décembre 2026, sans reproduction HTTP.** Si le répertoire des migrations est absent, `latestAppMigration` renvoie `null` sans l’énumérer. Si le répertoire existe et que `readdirSync` lève `EACCES` au premier appel, le `catch` de `validateDatabase` transforme cette exception en `errors.invalidBackup`. Si le nettoyage réussit, une archive saine pourrait donc recevoir HTTP 400.

Le second appel de `latestAppMigration`, dans `replaceLiveData` après la préparation de la base, est hors de ce bloc. Le contrôle de l’en-tête précède le `try`. Le `catch` conserve les refus explicites pour intégrité incorrecte, tables manquantes et schéma trop récent.

## Ce qu'il faut faire

Établir la réponse et les effets observables de la seule panne d’énumération au premier appel. Comparer les résultats aux témoins et consigner les observations dans le Journal avant toute proposition de correction.

## Critères d'acceptation

- [x] Le diagnostic distingue l’absence du répertoire et l’échec de son énumération. Il établit quel appel a été atteint et rapporte le statut HTTP, le corps traduit et la présence ou l’absence de l’erreur dans les journaux du serveur.
- [x] Les témoins couvrent une archive saine, les refus liés au contenu de la base et le refus propre à un schéma trop récent.
- [x] Pour la panne ciblée, l’état actif et les fichiers temporaires sont comparés avant et après la requête.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), exporter une base SQLite et une photo synthétiques. Créer ensuite des données actives distinctes, une session et un jeton d’API. À l’import de cette archive valide, faire échouer uniquement la première énumération du répertoire des migrations. Tracer les appels, relayer les autres lectures et rétablir les espions après chaque cas.

Relever la réponse et les journaux. Vérifier les lignes actives, les octets des photos, les accès, les copies de secours et le plancher des sessions. Contrôler le retrait du ZIP reçu, de la base de préparation, de ses fichiers annexes et des dossiers temporaires.

Comparer avec la même archive sans panne et avec les témoins d’en-tête invalide, d’intégrité incorrecte, de tables manquantes et de schéma trop récent (`errors.backupSchemaTooNew`). Réutiliser le cas du répertoire absent dans [backupService.test.ts](../../../backend/src/services/backupService.test.ts).

## Points d'attention

Ne modifier ni les permissions ni le contenu du répertoire réel des migrations. Ne pas injecter de panne au second appel, à la déconnexion ou au nettoyage. Aucune décision de changement de statut HTTP. Ne tirer aucune conclusion générale sur les exceptions SQLite ou Prisma.

## Journal

### 2026-12-28 · Découverte pendant la relecture de C-114

Fiche de diagnostic distincte. Aucune sonde exécutée et aucun changement de comportement.

### 2026-12-28 · Diagnostic HTTP local sur `991b3692`

**Une archive saine reçoit HTTP 400 si la première énumération échoue.** Sur `POST /api/backup/import`, la base extraite est ouverte en lecture. L’espion sur `readdirSync` relève une seule énumération du répertoire des migrations, avant la création du dossier de préparation des photos. Il lève alors `EACCES` dans le premier appel de `latestAppMigration`, celui de `validateDatabase`. Le second appel dans `replaceLiveData` n’est pas atteint. Les autres lectures sont relayées.

Le corps contient uniquement le champ `error` avec la traduction de `errors.invalidBackup`. Aucun appel à `console.error`, `console.warn` ou `console.log` pendant ce refus. Le journal d’accès Morgan est désactivé en test.

- **FR** — Ce fichier n'est pas une sauvegarde de Carta Cocktail : choisissez l'archive ZIP téléchargée avec « Exporter la sauvegarde » depuis cette application
- **EN** — This file is not a Carta Cocktail backup: choose the ZIP archive downloaded with "Export Backup" from this application

**Avant et après le refus**, même inode de la base active, même ligne complète du cocktail `Live`, seule photo `live.jpg` avec les mêmes octets. La session sur `/api/auth/me` et le jeton d’API sur `/api/units` obtiennent toujours 200. La liste des copies de secours ne change pas et le plancher des sessions reste absent. Le ZIP reçu a disparu. Aucune base `.restore-…` ni annexe (`-wal`, `-shm`, `-journal`), aucun dossier `.restore-…` ou `.pre-restore-…` dans les photos.

| Témoin | Énumérations des migrations | Réponse |
|---|---|---|
| Même ZIP réimporté sans panne | Deux, avant et après préparation des photos | 200, `message` « Sauvegarde restaurée » ou « Backup restored successfully », `skippedFiles: 0`, `restartRecommended: false`. Retour du cocktail `Saved` et des octets de `saved.jpg`. Les deux anciens accès reçoivent 401. |
| Répertoire simulé absent | Deux contrôles d’existence, aucune énumération | 200, même corps anglais. Le service renvoie `null` sans énumérer, contre une énumération pour un répertoire vide. |
| En-tête invalide, intégrité incorrecte ou tables manquantes | Aucune | 400, même champ `error` en anglais. Le témoin d’intégrité garde les tables applicatives et `PRAGMA integrity_check` renvoie `CHECK constraint failed in Checked`. |
| Schéma trop récent | Une, avant préparation des photos | 400, `errors.backupSchemaTooNew`. Le champ `error` vaut « This backup comes from a newer version of Carta Cocktail: update the application before restoring it ». |

Aucune erreur ni alerte de console pour ces témoins. Sur cette tête propre, 35 tests ciblés réussissent, puis 206 dans neuf fichiers avec les tests voisins, filtres distincts et résultats non cumulables. Le diagnostic reste limité à cette première énumération, avec déconnexion et nettoyage normaux. Aucun changement du produit ni décision sur le statut HTTP.

### 2026-12-28 · Validation ciblée et PR 477

Après intégration de la seule fiche E-130, les 24 commandes de la validation ciblée passent sur `ab9d5d0ec7b1d9555eb1f278fe88b5b156fc4e4f` propre, avec `a554d0aa3e1bdf7f44c7b36a09c24526bbea5f64` pour base. Les deux sélections locales de 35 et 206 tests passent aussi sur cette tête. Elles se recouvrent et ne s’ajoutent pas à la suite backend de 3 346 succès et six cas ignorés sur le volume insensible à la casse. Les deux passages Smoke et les 86 tests Playwright, préparations comprises, réussissent.

| Profil | Tests | Requêtes totales | Dont sans réponse | Libres sur 600 | HTTP 429 |
|---|---:|---:|---:|---:|---:|
| chromium-main | 32 | 441 | 0 | 159 | 0 |
| chromium-menus | 10 | 188 | 0 | 412 | 0 |
| chromium-public | 22 | 347 | 1 | 253 | 0 |
| mobile | 22 | 346 | 0 | 254 | 0 |

La [PR 477](https://github.com/Lulu300/carta-cocktail/pull/477) vers `develop` porte le bilan de la validation complète, de la CI et de la relecture à actualiser sur la tête finale. Ce diagnostic ne modifie ni le comportement livré ni les étapes de mise à niveau. Le statut HTTP souhaitable reste hors périmètre.
