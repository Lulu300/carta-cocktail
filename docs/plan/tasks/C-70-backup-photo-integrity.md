---
id: C-70
title: "Contrôler les photos principales avant le remplacement des données"
phase: C
lane: backend
criticite: haute
effort: M
status: done
owner: agent
depends_on: [C-69]
touches: [backend/src/routes/backup.ts, backend/src/services/backupService.ts, backend/src/i18n/, docs/operations.md, frontend/src/pages/admin/SettingsPage.tsx, frontend/src/i18n/locales/admin/, frontend/src/services/api.ts, backend/src/services/uploadsCheck.ts, backend/src/services/cocktail/cocktailImage.ts, backend/src/services/cocktail/imageVariants.ts, backend/src/validation/backup.ts, e2e/tests/backup.spec.ts, e2e/support/photo.ts]
sources: ["11-fiabilite.md §Q2"]
branch: feature/C-70-backup-photo-integrity
pr: 354
---

## Contexte

La copie de secours automatique précédant une restauration protège la base. Les photos doivent être sauvegardées séparément.

## Problème constaté

Un ZIP sans la photo principale référencée a été accepté avec zéro fichier ignoré. Une photo remise en place depuis l’export a disparu à la restauration.

## Ce qu'il faut faire

Comparer les références du cliché SQLite aux photos principales archivées puis extraites avant toute bascule. Réutiliser le contrôle des fichiers manquants. Distinguer une variante régénérable de l’original. Renforcer le parcours navigateur avec un témoin créé après l’export.

## Critères d'acceptation

- [x] Une photo principale absente est signalée avant de remplacer quoi que ce soit. Aucun remplacement silencieux.
- [x] Une ancienne archive sans miniature reste exploitable et les copies sont régénérées.
- [x] La restauration nominale conserve A et sa photo, retire B créé après l’export et invalide l’ancienne session.

## Tests à ajouter ou adapter

Ajouter une intégration avec une référence absente et vérifier la base et la photo en place après refus. Suspendre l’export après le cliché, remplacer une photo puis reprendre. Dans Playwright, contrôler A et B avant restauration et les deux états après reconnexion.

## Points d'attention

Garder une issue de secours pour les sauvegardes déjà incomplètes. Demander un arbitrage avant d’offrir une restauration partielle destructive. Ne jamais utiliser un volume réel.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-13 — PR #354. L’export compare les références du cliché SQLite aux photos principales archivées. L’import compare celles de la base extraite aux fichiers écrits avant la bascule. Le contrôle réutilise celui du démarrage et indique le nombre de fichiers manquants en français et en anglais. Les miniatures, les liens symboliques et les homonymes dans des sous-dossiers ne remplacent pas une photo principale.
- 2026-12-13 — Les 170 tests backend ciblés passent, dont le remplacement par un vrai téléversement pendant la suspension de l’export juste après le cliché. L’import incomplet conserve la base, les photos, les sessions et les jetons d’API. Les 26 contrôles Playwright passent sur une pile jetable. Le parcours retrouve A et sa photo à l’octet près, supprime B et la photo de remplacement et vérifie le refus de l’ancienne session.
- 2026-12-13 — Récupération hors ligne vérifiée sur des données synthétiques. Le ZIP incomplet passe `unzip -t` et échoue à l’import. La requête SQLite en lecture seule identifie le nom manquant. Une copie complétée avec le JPEG d’origine se restaure et retrouve ses trois variantes. Sans original, conserver le ZIP intact, consulter la copie de la base en lecture seule et récupérer séparément les fichiers disponibles. Aucune restauration partielle sur les volumes actifs.
- 2026-12-13 — Notes de version — Avant la mise à jour, suspendre le cron, conserver le dernier ZIP sain, copier à froid les deux volumes et épingler les deux images sur la version mineure visée. Après la mise à jour, vérifier la version du backend et restaurer un nouvel export sur une installation isolée avant de réactiver le cron. Relancer un export interrompu par une modification une fois les photos stabilisées. Si des photos manquent encore, suivre la [récupération hors ligne](../../operations.md#photos-principales-manquantes). En cas de retour à une version sans ces contrôles, laisser le cron suspendu.
- 2026-12-13 — Après relecture, la création exclusive des fichiers refuse une collision de noms sur le volume cible avant tout remplacement. Les tests couvrent les deux ordres d’extraction, le cas de deux originaux distincts à la source et les messages en français et en anglais, y compris le nombre de photos absentes. Pour récupérer ce type de ZIP, utiliser un volume qui distingue les deux noms. Extension à `e2e/support/photo.ts` pour produire deux PNG de dimensions et de teintes différentes. Le parcours vérifie les octets de la photo de remplacement avant la restauration et ceux de l’original après reconnexion.
- 2026-12-13 — Sous charge, le téléchargement préparatoire d’un test de concurrence pouvait encore retenir le verrou d’export au moment de la restauration. Les tests qui appellent directement le service préparent désormais leur ZIP avec `withBackupArchive`. Les vérifications du verrou HTTP pendant le téléchargement et lors de la déconnexion restent en place.
