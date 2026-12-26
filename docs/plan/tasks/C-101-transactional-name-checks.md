---
id: C-101
title: "Vérifier l’unicité des catégories et unités dans la transaction"
phase: C
lane: backend
criticite: basse
effort: M
status: in-progress
owner: agent
depends_on: []
touches: [backend/src/routes/categories.ts, backend/src/routes/units.ts, backend/src/services/categoryTypeService.ts, backend/src/routes/categories.test.ts, backend/src/routes/units.test.ts, backend/src/test/gate.ts]
sources: ["14-audit.md §BE-05", "14-audit.md §BE-10", "14-audit.md §BE-12"]
branch: feature/C-101-transactional-name-checks
pr:
---

## Contexte

C-07 impose une comparaison insensible à la casse. Les écritures peuvent venir de plusieurs onglets ou clients.

## Problème constaté

Le contrôle puis l’écriture sont séparés. Une course pourrait créer deux variantes ou laisser un type isolé. L’audit ne l’a pas reproduite.

## Ce qu'il faut faire

Reproduire avec deux appels synchronisés. Faire passer vérification, résolution du type et écriture par la même transaction, y compris en modification. Conserver les clés normalisées et les refus existants.

## Critères d'acceptation

- [x] Deux créations concurrentes incompatibles donnent un succès et un conflit, avec une seule ligne persistée.
- [x] Un échec après création du type annule aussi celle-ci. Une modification légitime de sa propre casse reste possible.

## Tests à ajouter ou adapter

Tester création contre création puis contre renommage, catégories et abréviations, accents composés et décomposés. Réutiliser la barrière des tests de sauvegarde. Sur la version Prisma verrouillée, relever à part le résultat d’une attente prolongée du verrou.

## Points d'attention

Ne pas modifier le traitement des fichiers de C-93. Une expiration rendue en 500 reste à confirmer avant d’envisager une modification du gestionnaire global.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (BE-05, BE-10, BE-12).
- 2026-12-26 — Phase 1, base `8897327e5d2b649af4ece06a15dca0533630068b`, Node 26.15.0, Prisma 7.10.1, SQLite et données synthétiques, sans Docker.
- **Course reproduite.** Deux requêtes seules ne se croisent pas : 0 doublon sur 2 160 manches HTTP, car `better-sqlite3` est synchrone. Elles se croisent dès qu’elles attendent ensemble la fin d’une transaction ouverte par une autre écriture. Dans ce cas, avant correction, `Crème` et `CRÈME` étaient enregistrées toutes les deux, 20 fois sur 20, en création comme en renommage. Un import réel de 2 000 bouteilles qui crée `CRÈME` donnait aussi un doublon avec un `POST` de `Crème`.
- **Formes concernées.** L’index unique arrêtait déjà deux formes qui ne diffèrent que par la composition de l’accent, puisque le nom est composé avant l’écriture. Le type de la catégorie refusée restait pourtant en base. Pour les unités, création contre modification ne donnait un doublon que si la modification arrivait la première. Les tests couvrent donc les deux ordres.
- **Type isolé reproduit sans course.** Une écriture de catégorie refusée par la base laissait le type créé juste avant, en création et en modification.
- **Correction.** Lecture, contrôle du nom, résolution du type et écriture passent par une seule transaction dans les quatre routes. Une requête attend la fin de l’autre, puis lit son résultat. L’ordre des refus (404, 409, 400), les clés normalisées et les messages ne changent pas. Seule l’abréviation d’une unité est unique (C-07). Deux unités peuvent toujours porter le même nom, et un test le vérifie.
- **Tests.** 23 ajoutés. `sendTogether`, dans `gate.ts`, réutilise la barrière `gate` : elle garde une transaction ouverte, attend que chaque requête soit arrivée, puis la termine. Les tests vérifient les statuts, les noms enregistrés et les types créés. Sur l’ancien code, 18 échouent. Les tests simultanés ont réussi 10 fois sur 10.
- **Attente prolongée, mesurée à part (BE-12).** Aucun délai ni gestionnaire global n’est modifié.

  | Verrou tenu par | Avant | Après |
  | --- | --- | --- |
  | Transaction du serveur, 1,5 s | 200 ou 201 | 200 ou 201 |
  | Transaction du serveur, 2,6 s | 200 ou 201 après 2,6 s | 500 après 2 s (`P2028`, transaction non démarrée) |
  | Autre connexion SQLite, `POST` de catégorie | 500 immédiat (`P1008`) | 500 immédiat (`P1008`) |
  | Autre connexion SQLite, `PUT` d’unité | 500 après 5,3 s (`P1008`) | 500 immédiat (`P1008`) |

  Après chaque 500, rien n’est enregistré, ni tout de suite ni 0,5 à 0,7 s après la libération du verrou. Après les 500 `P2028`, l’écriture suivante réussit.
- **Limite à connaître.** Les quatre écritures rejoignent celles qui abandonnent après 2 s derrière une longue transaction, comme décrit dans C-76. Avant, elles attendaient. L’import de 2 000 bouteilles, le maximum permis, répond en 0,36 s au plus, attente comprise.
- **Constat distinct, hors périmètre.** L’attente de 5 s de `better-sqlite3` ne s’applique pas à une transaction qui a déjà lu : SQLite refuse aussitôt l’écriture si une autre connexion tient le verrou. Le `POST` de catégorie le montrait déjà avant cette fiche. Il faut un second processus qui écrit dans la même base, ce que le serveur ne fait pas en marche normale. Signalé au coordinateur, sans fiche créée.
- **Vérifications de phase 1.** 2 857 tests backend, 99,63 % de lignes, 96,48 % de branches, 99,50 % de fonctions, 99,11 % d’instructions, lignes modifiées couvertes à 100 %. Lint, format, types, compilation, `db:check`, plan et contrats régénérés sans différence. Rapport qualité sans nouveau constat. `verify --targeted --dry-run` lu. Suites Node du plan, du workflow, des guides et de `.github/scripts` réussies hors parité Compose, avec un faux `docker` jamais appelé. 48 tests y sont ignorés, faute de `yq`.
- **Reste à faire, sur signal.** Parité Compose, suites Node des piles, du banc et des performances, Smoke, parcours Playwright, `--full` et PR.
- **Tailles et complexité** maximale ESLint (lignes / score).

  | Fichier | Avant | Après |
  | --- | ---: | ---: |
  | `routes/categories.ts` | 178 / 5 | 188 / 5 |
  | `routes/units.ts` | 183 / 5 | 194 / 5 |
  | `services/categoryTypeService.ts` | 82 / 2 | 84 / 2 |
  | `test/gate.ts` | 24 / 1 | 55 / 2 |
