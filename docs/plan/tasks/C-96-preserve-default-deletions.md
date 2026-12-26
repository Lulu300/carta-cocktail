---
id: C-96
title: "Respecter les suppressions d’unités et de types au redémarrage"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: []
touches: [backend/src/scripts/seed.ts, backend/src/bootstrap/defaultUnits.ts, backend/src/bootstrap/defaultUnits.test.ts, backend/src/bootstrap/ensureAdmin.ts, backend/src/bootstrap/ensureAdmin.test.ts, backend/src/bootstrap/seedDefaults.ts, backend/src/bootstrap/seedDefaults.test.ts, backend/vitest.config.ts, scripts/workflow/delta.mjs, docs/agents/quality.md, docs/operations.md]
sources: ["14-audit.md §BE-02", "14-audit.md §BE-10", "14-audit.md §Accords"]
branch: feature/C-96-preserve-default-deletions
pr: 430
---

## Contexte

Le démarrage appelle le seed sur les installations neuves et existantes. L’administrateur peut modifier ou retirer une valeur par défaut.

## Problème constaté

La lecture montre une recréation des types et unités manquants et la suppression de `dash` sans usage. La protection de C-19 porte sur la casse.

## Ce qu'il faut faire

Isoler l’initialisation dans un module testé. Reconnaître une installation neuve de manière fiable, y compris après un démarrage incomplet. Respecter les suppressions et renommages sur une base existante ou restaurée. Retirer le nettoyage destructif de `dash` et vérifier la cohérence des exclusions de couverture.

## Critères d'acceptation

- [x] Une nouvelle base reçoit ses valeurs une seule fois. Une seconde exécution ne rétablit aucun type ou unité supprimé, même si la liste a été vidée.
- [x] Les traductions, facteurs et valeurs renommées restent intacts. Les cartes système, réglages et règles du compte administrateur restent opérationnels.
- [x] La logique métier du seed entre dans la couverture globale et différentielle. Toute exclusion résiduelle est justifiée et synchronisée.

## Tests à ajouter ou adapter

Sur SQLite de test, lancer deux fois en intercalant suppression, renommage, variation de casse et ajout de `dash` inutilisé. Tester reprise après interruption, ancienne base, restauration et réinitialisation explicite du mot de passe.

## Points d'attention

Ne pas déduire une installation neuve d’une seule table vide. Ne pas décider de la distribution de futurs défauts aux instances existantes.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (BE-02, BE-10, Accords).
- 2026-12-25 — Reproduction sur SQLite après application des migrations de `684c9ac`. Avec pour seule unité `dash` et aucun type, le redémarrage supprime `dash` et rétablit 18 unités et 3 types. Même repeuplement après suppression des deux listes entières.
- 2026-12-25 — Extension à `ensureAdmin.ts` pour accepter le client de la transaction via sa seule propriété `user`. Ainsi le compte, les cartes, les réglages et les listes initiales sont validés ensemble. Adaptation de `defaultUnits.test.ts` aux données initiales, avec transfert des cas de redémarrage, de casse et de normalisation dans `seedDefaults.test.ts`.
- 2026-12-25 — Seule une base sans aucune donnée applicative reçoit les listes initiales. Par prudence, même un compte isolé laissé par une ancienne version suffit à conserver les listes en l’état. Avec le nouveau script compilé, interruption par `SIGTERM` pendant la transaction sur SQLite de test : aucune ligne persistée, puis 1 compte, 3 types, 18 unités, 2 cartes et 1 ligne de réglages à la reprise. Autre essai depuis `0_init` puis migrations : compte, réglages, carte personnalisée, `dash` et liste de types vide conservés.
- 2026-12-25 — Premier ciblé sur `6d2c402b` et base `684c9ac6` réussi. En conteneur, les dix migrations précèdent le seed, puis l’écoute de l’API. Trois redémarrages conservent les retouches de `CL` avec `dash`, puis `dash` seul, puis les deux listes vides. Les profils Chromium principal, Chromium public et mobile gardent 301, 398 et 401 requêtes libres, en comptant une requête sans réponse sur Chromium public, sans 429.
- 2026-12-25 — Relecture de `6d2c402b`. Une clé étrangère différée fait échouer le `COMMIT` après la mise à jour du compte. Le témoin retrouve l’ancien compte intact mais relève une fausse confirmation. Extension à `ensureAdmin.test.ts` pour vérifier le résultat transmis au seed. La confirmation est désormais vérifiée dans `seedDefaults.test.ts`, après validation de la transaction. Le calcul ou la comparaison du mot de passe entre dans le délai de la transaction Prisma (5 s par défaut). Sur une machine lente, un dépassement peut annuler le démarrage. Aucun délai modifié.
- 2026-12-25 — [PR #430](https://github.com/Lulu300/carta-cocktail/pull/430). Sur `62695283`, la contrainte différée provoque une sortie 1 du script compilé sans confirmation, avec conservation du compte. À la reprise, une seule confirmation avec la nouvelle adresse et aucun secret. Les 44 tests ciblés couvrent notamment la restauration ZIP, les écritures concurrentes, les listes vidées et les anciennes bases.
- 2026-12-25 — Contrôle ciblé sur `62695283`, base `684c9ac6` propre. Les 24 commandes passent, dont 496 tests Node sans omission, 2 622 tests backend, deux passages Smoke et 46 exécutions Playwright. Réserves sur 600 de 302, 401 et 399 requêtes pour Chromium principal, Chromium public et mobile, sans requête restée sans réponse ni 429.
- 2026-12-25 — Mesure backend séparée sur ce même code. Couverture de 99,70 % des lignes, 96,57 % des branches, 99,55 % des fonctions et 99,18 % des instructions. Les 18 lignes exécutables modifiées sont couvertes. Seul le point d’entrée du seed (11 lignes) reste exclu des deux mesures pour ce périmètre. Aucun nouveau constat de maintenabilité. Les 211 lignes du test d’intégration regroupent les scénarios partageant la préparation de SQLite et les contrôles de reprise.
- 2026-12-25 — Intégration de `develop` à `fc25bf3b` après E-109 et D-78. L’arbre Git du backend (`22f49553`), le fichier Compose et les notes embarquées sont identiques à ceux de `62695283`. Les preuves du démarrage, de l’annulation de la transaction et de la confirmation unique après reprise restent applicables. L’avis intermédiaire sur `6a13cc42` est caduc.
- 2026-12-25 — Le ciblé sur `31dd6ec1` et la nouvelle base passe les 24 commandes, dont 545 tests Node sans omission, 2 622 tests backend, les deux passages Smoke et les 53 exécutions Playwright (25/14/14). Les profils Chromium principal, Chromium public et mobile gardent 210, 399 et 398 requêtes libres sur 600, sans 429 ni requête sans réponse. Le bilan complet du dernier commit sera publié dans la PR.
