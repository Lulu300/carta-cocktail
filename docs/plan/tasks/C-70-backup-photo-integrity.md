---
id: C-70
title: "Contrôler les photos principales avant le remplacement des données"
phase: C
lane: backend
criticite: haute
effort: M
status: todo
owner: agent
depends_on: [C-69]
touches: [backend/src/routes/backup.ts, backend/src/services/backupService.ts, backend/src/i18n/, docs/operations.md, frontend/src/pages/admin/SettingsPage.tsx, frontend/src/i18n/locales/admin/, frontend/src/services/api.ts, backend/src/services/uploadsCheck.ts, backend/src/services/cocktail/cocktailImage.ts, backend/src/services/cocktail/imageVariants.ts, backend/src/validation/backup.ts, e2e/tests/backup.spec.ts]
sources: ["11-fiabilite.md §Q2"]
branch:
pr:
---

## Contexte

La copie de secours automatique précédant une restauration protège la base. Les photos doivent être sauvegardées séparément.

## Problème constaté

Un ZIP sans la photo principale référencée a été accepté avec zéro fichier ignoré. Une photo remise en place depuis l’export a disparu à la restauration.

## Ce qu'il faut faire

Comparer les références du cliché SQLite aux photos principales archivées puis extraites avant toute bascule. Réutiliser le contrôle des fichiers manquants. Distinguer une variante régénérable de l’original. Renforcer le parcours navigateur avec un témoin créé après l’export.

## Critères d'acceptation

- [ ] Une photo principale absente est signalée avant de remplacer quoi que ce soit. Aucun remplacement silencieux.
- [ ] Une ancienne archive sans miniature reste exploitable et les copies sont régénérées.
- [ ] La restauration nominale conserve A et sa photo, retire B créé après l’export et invalide l’ancienne session.

## Tests à ajouter ou adapter

Ajouter une intégration avec une référence absente et vérifier la base et la photo en place après refus. Suspendre l’export après le cliché, remplacer une photo puis reprendre. Dans Playwright, contrôler A et B avant restauration et les deux états après reconnexion.

## Points d'attention

Garder une issue de secours pour les sauvegardes déjà incomplètes. Demander un arbitrage avant d’offrir une restauration partielle destructive. Ne jamais utiliser un volume réel.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
