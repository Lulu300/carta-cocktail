---
id: C-69
title: "Détecter les sauvegardes qui dépassent les limites de restauration"
phase: C
lane: backend
criticite: haute
effort: M
status: done
owner: agent
depends_on: [D-54]
touches: [backend/src/routes/backup.ts, backend/src/services/backupService.ts, backend/src/services/cocktail/imageVariants.ts, backend/src/i18n/, docs/operations.md, frontend/src/pages/admin/SettingsPage.tsx, frontend/src/i18n/locales/admin/, frontend/src/services/api.ts, backend/src/validation/backup.ts]
sources: ["11-fiabilite.md §Q1"]
branch: feature/C-69-backup-restore-limits
pr: 350
---

## Contexte

Le ZIP de test de 5 000 JPEG pèse environ 1,4 Mo. La base et les métadonnées portent le total à 5 002 entrées.

## Problème constaté

Le téléchargement réussit, puis l’application refuse son propre ZIP comme étranger. Une photo récente génère quatre fichiers.

## Ce qu'il faut faire

Partager le contrôle du nombre d’entrées, de la taille extraite et de la taille du ZIP entre préparation et restauration. Donner la cause précise avant d’annoncer un succès. Documenter les limites et la copie indépendante des volumes. Préserver une possibilité de récupération si le seuil est dépassé.

## Critères d'acceptation

- [x] Une sauvegarde normale reste restaurable, y compris au seuil exact de chaque limite.
- [x] Un dépassement est explicite et ne remplace ni une archive saine dans le scénario cron ni les données de l’instance.
- [x] Les protections de l’import et la lecture des sauvegardes antérieures sont conservées.

## Tests à ajouter ou adapter

Tester 5 000 puis 5 001 entrées totales, 200 Mio compressés et 500 Mio extraits aux bornes et juste au-dessus. Injecter de petits plafonds pour les tests rapides. Rejouer l’aller-retour réel à 5 002 entrées sur une pile jetable.

## Points d'attention

Ne pas déduire la taille compressée du seul poids des photos. Borner l’espace temporaire et tester le nettoyage après interruption. Décrire toute action d’exploitation dans la PR.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-13 — PR #350. L'export prépare un ZIP temporaire borné avant la réponse. Les deux sens comptent les entrées, les octets extraits et ceux du ZIP complet. Les messages en français et en anglais précisent le plafond atteint. Seules les variantes régénérables des photos WebP récentes référencées sont omises après archivage de leur source.
- 2026-12-13 — Les tests aux bornes et après interruption passent. Sur une pile jetable de données synthétiques, le ZIP de 5 000 entrées (1 425 597 octets) se restaure sans omission. Les cas à 5 001 et 5 002 entrées sont refusés dans les deux sens sans changement des données. Les 1 250 photos récentes donnent 1 252 entrées et retrouvent leurs 5 000 fichiers après restauration. Les deux voies de récupération sur volumes vierges ont été vérifiées, depuis une copie à froid puis depuis le seul ZIP de 5 002 entrées de provenance connue.
- 2026-12-13 — Notes de version — Avant la mise à jour ou un retour arrière, suspendre le cron et conserver le dernier ZIP restaurable. Faire une copie indépendante à froid des deux volumes, prévoir l'espace du cliché SQLite et jusqu'à 200 Mio de ZIP par export, épingler les deux images sur la version mineure visée et remplacer l'ancien cron par le script du guide avec `mktemp` et `unzip`. Après la mise à jour, vérifier la version du backend, tester le script dans un dossier vide et restaurer le ZIP sur une installation isolée avant de réactiver le cron. Après un retour à une version qui ne contrôle pas les plafonds à l’export, laisser le cron suspendu. Au-delà des limites, utiliser les copies à froid et vérifier la récupération sur une installation isolée.
- 2026-12-13 — Après relecture, extension à `backend/src/services/cocktail/imageVariants.ts` pour réutiliser le décodage complet de la régénération sur les octets réellement archivés. Une photo WebP dont seul l’en-tête est lisible conserve ses variantes, vérifiées après restauration. Le contrôle traite une photo à la fois et garde les copies au-delà de 5 Mio. Sur 1 250 WebP synthétiques de 1 600 × 1 200 pixels, préparation locale du ZIP de 1 252 entrées en 8,91 s contre 0,30 s avant le contrôle.
