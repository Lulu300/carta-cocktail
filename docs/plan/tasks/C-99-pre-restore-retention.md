---
id: C-99
title: "Garder les dix dernières copies valides avant restauration"
phase: C
lane: backend
criticite: basse
effort: M
status: todo
owner: agent
depends_on: [C-97]
touches: [backend/src/services/backupService.ts, backend/src/services/restoreCopies.ts, backend/src/routes/backup.test.ts, docs/operations.md]
sources: ["14-audit.md §BE-07", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

`replaceLiveData` conserve une copie SQLite `pre-restore` de la base remplacée. Ces copies ne contiennent pas les photos.

## Problème constaté

Aucune rotation n’est prévue. Le volume et la fréquence réels sont inconnus.

## Ce qu'il faut faire

Publier une copie complète sans écraser une précédente. Identifier et vérifier les copies valides, puis appliquer la rétention après reconnexion réussie. Documenter le tri et les diagnostics en cas de copie douteuse ou de purge impossible.

## Critères d'acceptation

- [ ] Après douze restaurations réussies sur des états distincts, les dix copies valides les plus récentes restent lisibles.
- [ ] Les fichiers incomplets ne prennent aucune place dans ce quota. Une restauration échouée ne déclenche pas de purge et conserve son recours.
- [ ] Aucun fichier étranger, lien, archive manuelle ou copie avant migration n’est supprimé. Une erreur de purge ne remet pas en cause une restauration validée.

## Tests à ajouter ou adapter

Vérifier noms et contenus après douze succès, dates voisines, présence de copies invalides et d’un fichier hors motif. Injecter échec de copie, de reconnexion et de suppression, puis contrôler la capacité de retour arrière.

## Points d'attention

Rotation distincte de C-95. Ne jamais supprimer la copie en cours d’utilisation. Ne pas exposer son contenu dans les journaux.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (BE-07, Accords).
