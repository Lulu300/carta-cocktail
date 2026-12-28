---
id: C-122
title: "Diagnostiquer un échec de lecture du répertoire des migrations pendant la validation d’une restauration"
phase: C
lane: backend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-114]
touches: [backend/src/routes/backup.test.ts, backend/src/services/backupService.test.ts]
sources: []
branch:
pr:
---

## Contexte

Lors de la restauration, [`validateDatabase`](../../../backend/src/services/backupService.ts) compare la version du schéma de la base extraite à la dernière migration livrée avec l’application. Ce contrôle intervient après la lecture du ZIP traitée par [C-114](C-114-backup-read-error-invalid.md).

## Problème constaté

**Hypothèse par lecture du code le 28 décembre 2026, sans reproduction HTTP.** Si le répertoire des migrations est absent, `latestAppMigration` renvoie `null` sans l’énumérer. Si le répertoire existe et que `readdirSync` lève `EACCES` au premier appel, le `catch` de `validateDatabase` transforme cette exception en `errors.invalidBackup`. Si le nettoyage réussit, une archive saine pourrait donc recevoir HTTP 400.

Le second appel de `latestAppMigration`, dans `replaceLiveData` après la préparation de la base, est hors de ce bloc. Le contrôle de l’en-tête précède le `try`. Le `catch` conserve les refus explicites pour intégrité incorrecte, tables manquantes et schéma trop récent.

## Ce qu'il faut faire

Établir la réponse et les effets observables de la seule panne d’énumération au premier appel. Comparer les résultats aux témoins et consigner les observations dans le Journal avant toute proposition de correction.

## Critères d'acceptation

- [ ] Le diagnostic distingue l’absence du répertoire et l’échec de son énumération. Il établit quel appel a été atteint et rapporte le statut HTTP, le corps traduit et la présence ou l’absence de l’erreur dans les journaux du serveur.
- [ ] Les témoins couvrent une archive saine, les refus liés au contenu de la base et le refus propre à un schéma trop récent.
- [ ] Pour la panne ciblée, l’état actif et les fichiers temporaires sont comparés avant et après la requête.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), exporter une base SQLite et une photo synthétiques. Créer ensuite des données actives distinctes, une session et un jeton d’API. À l’import de cette archive valide, faire échouer uniquement la première énumération du répertoire des migrations. Tracer les appels, relayer les autres lectures et rétablir les espions après chaque cas.

Relever la réponse et les journaux. Vérifier les lignes actives, les octets des photos, les accès, les copies de secours et le plancher des sessions. Contrôler le retrait du ZIP reçu, de la base de préparation, de ses fichiers annexes et des dossiers temporaires.

Comparer avec la même archive sans panne et avec les témoins d’en-tête invalide, d’intégrité incorrecte, de tables manquantes et de schéma trop récent (`errors.backupSchemaTooNew`). Réutiliser le cas du répertoire absent dans [backupService.test.ts](../../../backend/src/services/backupService.test.ts).

## Points d'attention

Ne modifier ni les permissions ni le contenu du répertoire réel des migrations. Ne pas injecter de panne au second appel, à la déconnexion ou au nettoyage. Aucune décision de changement de statut HTTP. Ne tirer aucune conclusion générale sur les exceptions SQLite ou Prisma.

## Journal

### 2026-12-28 · Découverte pendant la relecture de C-114

Fiche de diagnostic distincte. Aucune sonde exécutée et aucun changement de comportement.
