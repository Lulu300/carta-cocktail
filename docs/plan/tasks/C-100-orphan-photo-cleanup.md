---
id: C-100
title: "Signaler les photos orphelines et permettre un nettoyage confirmé"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [C-97]
touches: [backend/src/services/uploadsCheck.ts, backend/src/services/backupService.ts, backend/src/services/cocktail/imageVariants.ts, backend/src/services/orphanPhotos.ts, backend/src/scripts/cleanup-photos.ts, scripts/quality/inspect.mjs, docs/agents/quality.md, backend/src/i18n/, backend/src/services/uploadsCheck.test.ts, docs/operations.md]
sources: ["14-audit.md §BE-03", "14-audit.md §Accords", "14-audit.md §Mesures"]
branch:
pr:
---

## Contexte

Une suppression partielle ou une génération tardive peut laisser des photos sans référence. Le contrôle existant signale les originaux manquants.

## Problème constaté

Les fichiers en trop peuvent alourdir une sauvegarde et compter dans ses limites. Leur fréquence et leur origine sont inconnues.

## Ce qu'il faut faire

Partager l’inventaire des originaux et variantes avec le contrôle des photos et le parcours d’export. Réduire les imbrications de `addUploads` si elles entravent cette vérification, à couverture constante. Déclarer la nouvelle commande dans les entrées indirectes de l’outil de qualité. Signaler les candidats et leur volume à l’administrateur. Proposer une commande manuelle documentée, en aperçu par défaut, avec sélection et confirmation explicites sur une installation au repos. Revérifier les références avant toute suppression.

## Critères d'acceptation

- [ ] Un original orphelin et ses variantes sont distingués des photos utilisées, des fichiers inconnus et des originaux manquants.
- [ ] Un démarrage, un export, un aperçu ou une annulation ne suppriment rien. L’export ne masque aucun fichier en silence.
- [ ] Seuls les candidats reconnus, confirmés et toujours orphelins sont retirés. Signaler toute impossibilité de contrôle ou suppression partielle.

## Tests à ajouter ou adapter

Dans un répertoire isolé, mêler original référencé, copies utiles, orphelin et ses trois variantes, fichier manuel, lien et dossier de restauration. Tester refus, confirmation, référence ajoutée entre les étapes, seconde exécution et limites d’export C-69/C-70.

## Points d'attention

Le nettoyage manuel proposé ne requiert aucun accès public ni nouveau droit MCP. Éviter les courses avec envoi de photos, régénération, export et bascule. Ne jamais déduire du seul nom qu’un fichier est jetable.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (BE-03, Accords).
