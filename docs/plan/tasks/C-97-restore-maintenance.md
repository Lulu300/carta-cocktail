---
id: C-97
title: "Refuser les écritures pendant la restauration et isoler la bascule"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: []
touches: [backend/src/app.ts, backend/src/middleware/maintenance.ts, backend/src/services/backupService.ts, backend/src/services/cocktail/imageVariants.ts, backend/src/routes/backup.ts, backend/src/routes/backup.test.ts, backend/src/test/gate.ts, backend/src/i18n/, docs/operations.md]
sources: ["14-audit.md §BE-01", "14-audit.md §BE-04", "14-audit.md §BE-10", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Le verrou actuel coordonne restaurations et exports. Une écriture ordinaire peut encore chevaucher la fermeture de SQLite et l’échange des photos.

## Problème constaté

Une perte dans le WAL, une mauvaise association de photo ou une écriture dans la nouvelle base sont plausibles, sans course reproduite lors de l’audit.

## Ce qu'il faut faire

Commencer par suspendre la restauration dans les tests. Dès sa prise en charge, refuser les nouvelles écritures et laisser finir celles engagées. Permettre les lectures pendant la préparation. Avant le checkpoint, fermer brièvement tout accès aux données, attendre les opérations restantes puis rouvrir après reconnexion ou retour arrière sûr. Inclure API, MCP, photos et travaux différés.

## Critères d'acceptation

- [ ] Aucune écriture acceptée ne traverse la bascule. Le refus temporaire est explicite et traduit. Les conflits existants entre exports et restaurations restent couverts.
- [ ] Les lectures publiques et privées sont suspendues pendant la seule bascule. Les données et photos concordent après succès ou échec.
- [ ] Les tests démontrent la libération du verrou sur les chemins d’erreur et l’absence d’interblocage.

## Tests à ajouter ou adapter

Utiliser `holdNextRestore` et partager la barrière de test existante. Croiser PUT, photo, lecture et restauration, puis connexion coupée et échec après renommage. Vérifier la copie précédente et le retour arrière. Mesurer séparément la pause maximale sur archive synthétique volumineuse face au délai de santé.

## Points d'attention

Ne pas compter la restauration parmi les écritures qu’elle attend. Une réponse HTTP terminée ne garantit pas la fin du travail. Aucune réécriture asynchrone sur la seule hypothèse BE-04.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (BE-01, BE-04, BE-10, Accords).
