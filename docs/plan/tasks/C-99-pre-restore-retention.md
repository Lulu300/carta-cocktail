---
id: C-99
title: "Garder les dix dernières copies valides avant restauration"
phase: C
lane: backend
criticite: basse
effort: M
status: review
owner: agent
depends_on: [C-97]
touches: [backend/src/services/backupService.ts, backend/src/services/restoreCopies.ts, backend/src/routes/backup.test.ts, docs/operations.md]
sources: ["14-audit.md §BE-07", "14-audit.md §Accords"]
branch: feature/C-99-pre-restore-retention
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
- 2026-12-29 — Phase locale sur `31359821`, Node 26.15.0. Sept des neuf premiers cas échouent avant correction. Deux restaurations dans la même milliseconde réutilisent le même nom. Une erreur de copie simulée laisse un fichier partiel sous le nom définitif.
- Accord 8. Publication par lien physique depuis un dossier privé du même volume, avec numéro en cas de collision. Après reconnexion, les accès ordinaires reprennent avant le contrôle des copies. Les autres restaurations et exports de sauvegarde restent bloqués pendant ce contrôle. La rotation porte uniquement sur les bases autonomes reconnues et validées. La copie de recours reste protégée. Aucune modification du démarrage ni de la rotation `pre-migrate` de C-95.
- Sur une base synthétique violant une contrainte `CHECK`, `node:sqlite` avec `readOnly: true` a renvoyé `ok` à `integrity_check`, même avec `immutable=1`. Une première version a donc supprimé la copie douteuse et une copie saine de trop. Le contrôle porte désormais sur un duplicata privé à la fois avec `query_only`. Il retrouve la violation sans ouvrir les originaux dans SQLite. Prévoir l’espace temporaire d’une base et de ses annexes.
- Le guide précise les noms réservés, les droits et liens physiques nécessaires, les limites du contrôle et la reprise. Une archive manuelle placée sous un nom réservé et identique à une base Carta est indiscernable d’une copie automatique. Garder les archives indépendantes hors du dossier. Les essais synthétiques ne couvrent ni la perte d’alimentation ni les écritures concurrentes d’un autre programme.
- Après formatage, les 25 cas ciblés de `backup.test.ts` passent sur SQLite synthétique avec un seul processus de test. Douze restaurations à la même milliseconde laissent les dix états attendus, lisibles et d’empreintes inchangées. Les essais couvrent aussi les dates voisines, les annexes, les liens, le retour arrière, les échecs de contrôle et de suppression puis la reprise. Vérifications complètes, couverture, relecture indépendante et publication différées au créneau prévu par la coordination.
