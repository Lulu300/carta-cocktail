---
id: C-96
title: "Respecter les suppressions d’unités et de types au redémarrage"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: []
touches: [backend/src/scripts/seed.ts, backend/src/bootstrap/defaultUnits.ts, backend/src/bootstrap/seedDefaults.ts, backend/src/bootstrap/seedDefaults.test.ts, backend/vitest.config.ts, scripts/workflow/delta.mjs, docs/agents/quality.md, docs/operations.md]
sources: ["14-audit.md §BE-02", "14-audit.md §BE-10", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Le démarrage appelle le seed sur les installations neuves et existantes. L’administrateur peut modifier ou retirer une valeur par défaut.

## Problème constaté

La lecture montre une recréation des types et unités manquants et la suppression de `dash` sans usage. La protection de C-19 porte sur la casse.

## Ce qu'il faut faire

Isoler l’initialisation dans un module testé. Reconnaître une installation neuve de manière fiable, y compris après un démarrage incomplet. Respecter les suppressions et renommages sur une base existante ou restaurée. Retirer le nettoyage destructif de `dash` et vérifier la cohérence des exclusions de couverture.

## Critères d'acceptation

- [ ] Une nouvelle base reçoit ses valeurs une seule fois. Une seconde exécution ne rétablit aucun type ou unité supprimé, même si la liste a été vidée.
- [ ] Les traductions, facteurs et valeurs renommées restent intacts. Les cartes système, réglages et règles du compte administrateur restent opérationnels.
- [ ] La logique métier du seed entre dans la couverture globale et différentielle. Toute exclusion résiduelle est justifiée et synchronisée.

## Tests à ajouter ou adapter

Sur SQLite de test, lancer deux fois en intercalant suppression, renommage, variation de casse et ajout de `dash` inutilisé. Tester reprise après interruption, ancienne base, restauration et réinitialisation explicite du mot de passe.

## Points d'attention

Ne pas déduire une installation neuve d’une seule table vide. Ne pas décider de la distribution de futurs défauts aux instances existantes.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (BE-02, BE-10, Accords).
