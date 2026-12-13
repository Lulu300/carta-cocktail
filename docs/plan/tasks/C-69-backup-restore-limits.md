---
id: C-69
title: "Détecter les sauvegardes qui dépassent les limites de restauration"
phase: C
lane: backend
criticite: haute
effort: M
status: todo
owner: agent
depends_on: [D-54]
touches: [backend/src/routes/backup.ts, backend/src/services/backupService.ts, backend/src/i18n/, docs/operations.md, frontend/src/pages/admin/SettingsPage.tsx, frontend/src/i18n/locales/admin/, frontend/src/services/api.ts, backend/src/validation/backup.ts]
sources: ["11-fiabilite.md §Q1"]
branch:
pr:
---

## Contexte

Le ZIP de test de 5 000 JPEG pèse environ 1,4 Mo. La base et les métadonnées portent le total à 5 002 entrées.

## Problème constaté

Le téléchargement réussit, puis l’application refuse son propre ZIP comme étranger. Une photo récente génère quatre fichiers.

## Ce qu'il faut faire

Partager le contrôle du nombre d’entrées, de la taille extraite et de la taille du ZIP entre préparation et restauration. Donner la cause précise avant d’annoncer un succès. Documenter les limites et la copie indépendante des volumes. Préserver une possibilité de récupération si le seuil est dépassé.

## Critères d'acceptation

- [ ] Une sauvegarde normale reste restaurable, y compris au seuil exact de chaque limite.
- [ ] Un dépassement est explicite et ne remplace ni une archive saine dans le scénario cron ni les données de l’instance.
- [ ] Les protections de l’import et la lecture des sauvegardes antérieures sont conservées.

## Tests à ajouter ou adapter

Tester 5 000 puis 5 001 entrées totales, 200 Mio compressés et 500 Mio extraits aux bornes et juste au-dessus. Injecter de petits plafonds pour les tests rapides. Rejouer l’aller-retour réel à 5 002 entrées sur une pile jetable.

## Points d'attention

Ne pas déduire la taille compressée du seul poids des photos. Borner l’espace temporaire et tester le nettoyage après interruption. Décrire toute action d’exploitation dans la PR.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
