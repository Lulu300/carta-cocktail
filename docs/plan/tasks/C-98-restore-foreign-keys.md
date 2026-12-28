---
id: C-98
title: "Refuser les relations cassées avant de remplacer la base"
phase: C
lane: backend
criticite: moyenne
effort: S
status: review
owner: agent
depends_on: []
touches: [backend/src/services/backupService.ts, backend/src/services/integrityService.ts, backend/src/routes/backup.ts, backend/src/routes/backup.test.ts, backend/src/i18n/, docs/operations.md, frontend/src/pages/admin/SettingsPage.test.tsx, docs/plan/tasks/E-131-settings-drafts-act-warning.md, docs/plan/tasks/C-123-restore-migration-read-denied.md]
sources: ["14-audit.md §BE-09", "14-audit.md §Accords"]
branch: feature/C-98-restore-foreign-keys
pr:
---

## Contexte

La restauration valide la base temporaire avant de toucher aux fichiers en service.

## Problème constaté

`integrity_check` ne suffit pas à valider les clés étrangères. Le diagnostic manuel interroge déjà `foreign_key_check`.

## Ce qu'il faut faire

Contrôler les relations sur la base extraite, avec les contraintes de son schéma. Réutiliser la vérification d’intégrité compatible. Refuser toute violation avant remplacement et fournir un diagnostic exploitable en français et anglais. Documenter le refus et la vérification sur copie.

Réutiliser le retour d’erreur de la page Paramètres et vérifier sa restitution sans révéler le contenu des lignes.

## Critères d'acceptation

- [ ] Une archive physiquement valide dont une clé étrangère est cassée est refusée avant la bascule. Base, sessions et photos en service restent inchangées.
- [ ] La réponse indique la nature et le nombre des incohérences sans contenu sensible. Le nettoyage libère les fichiers temporaires et le verrou.
- [ ] Les archives cohérentes, y compris anciennes et compatibles, restent utilisables.

## Tests à ajouter ou adapter

Fabriquer une archive SQLite synthétique avec plusieurs références absentes malgré un contrôle physique réussi. Vérifier le refus par la route, le message dans les deux langues puis une restauration saine. Couvrir un ancien schéma et une relation optionnelle légitimement nulle.

## Points d'attention

Une valeur métier atypique ou un champ facultatif vide ne suffit pas à prouver une rupture de relation. Ne jamais réparer silencieusement l’archive.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (BE-09, Accords).
- 2026-12-28 — Sur une archive synthétique, SQLite renvoyait `ok` au contrôle physique et signalait trois violations sur deux lignes. La route répondait 200 en français et en anglais. Elle répond désormais 400 avant la préparation des photos et des sessions. Seul le nombre de violations accompagne le message traduit.
- 2026-12-28 — Les tests locaux vérifient le maintien des données, des accès et des photos, le nettoyage et la réussite d’un nouvel import sain. Une archive sans table `ApiToken` conserve une relation facultative nulle et deux noms qui ne diffèrent que par la casse. Le guide décrit le contrôle sur copie. Relecture indépendante et validation complète à venir.
- 2026-12-28 — Extension de `touches` à la fiche [E-131](E-131-settings-drafts-act-warning.md) pour documenter séparément l’avertissement React `act` observé dans le test de conservation des brouillons de Paramètres. C-98 laisse ce test inchangé. Le diagnostic attend la fin de C-98 pour éviter le chevauchement sur le même fichier.
- 2026-12-28 — Extension de `touches` à la fiche [C-123](C-123-restore-migration-read-denied.md) pour consigner le suivi approuvé par le propriétaire après le diagnostic C-122. Le refus d’accès aux migrations concerne la même validation de restauration. C-98 laisse son traitement inchangé. Un autre auteur livrera le correctif dans une PR distincte après C-98.
