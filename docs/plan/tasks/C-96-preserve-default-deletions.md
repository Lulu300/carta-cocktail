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
touches: [backend/src/scripts/seed.ts, backend/src/bootstrap/defaultUnits.ts, backend/src/bootstrap/defaultUnits.test.ts, backend/src/bootstrap/ensureAdmin.ts, backend/src/bootstrap/seedDefaults.ts, backend/src/bootstrap/seedDefaults.test.ts, backend/vitest.config.ts, scripts/workflow/delta.mjs, docs/agents/quality.md, docs/operations.md]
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
- 2026-12-25 — Reproduction sur SQLite après application des migrations de `684c9ac`. Avec pour seule unité `dash` et aucun type, le redémarrage supprime `dash` et rétablit 18 unités et 3 types. Même repeuplement après suppression des deux listes entières.
- 2026-12-25 — Extension à `ensureAdmin.ts` pour accepter le client de la transaction via sa seule propriété `user`. Ainsi le compte, les cartes, les réglages et les listes initiales sont validés ensemble. Adaptation de `defaultUnits.test.ts` aux données initiales, avec transfert des cas de redémarrage, de casse et de normalisation dans `seedDefaults.test.ts`.
- 2026-12-25 — Seule une base sans aucune donnée applicative reçoit les listes initiales. Par prudence, même un compte isolé laissé par une ancienne version suffit à conserver les listes en l’état. Avec le nouveau script compilé, interruption par `SIGTERM` pendant la transaction sur SQLite de test : aucune ligne persistée, puis 1 compte, 3 types, 18 unités, 2 cartes et 1 ligne de réglages à la reprise. Autre essai depuis `0_init` puis migrations : compte, réglages, carte personnalisée, `dash` et liste de types vide conservés.
