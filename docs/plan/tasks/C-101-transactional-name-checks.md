---
id: C-101
title: "Vérifier l’unicité des catégories et unités dans la transaction"
phase: C
lane: backend
criticite: basse
effort: M
status: done
owner: agent
depends_on: []
touches: [backend/src/routes/categories.ts, backend/src/routes/units.ts, backend/src/services/categoryTypeService.ts, backend/src/routes/categories.test.ts, backend/src/routes/units.test.ts, backend/src/test/gate.ts, backend/src/test/gate.test.ts, docs/plan/tasks/C-113-write-lock-waits.md]
sources: ["14-audit.md §BE-05", "14-audit.md §BE-10", "14-audit.md §BE-12"]
branch: feature/C-101-transactional-name-checks
pr: 448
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
- **Course reproduite, avec une barrière.** Sans barrière, aucun doublon : 0 sur 2 160 manches HTTP, et 0 sur 57 avec un import réel de 2 000 bouteilles lancé en même temps. `better-sqlite3` est synchrone et les transactions mesurées ne rendent pas la main, donc une requête finit avant la suivante. Avec une transaction de test gardée ouverte, les deux requêtes attendent ensemble et se croisent. Dans cet ordre provoqué, l’ancien code enregistrait `Crème` et `CRÈME`, 20 fois sur 20, en création comme en renommage. Un import réel et un `POST` retenus par la même barrière donnaient aussi un doublon. La correction garantit donc l’unicité sans dépendre de ce fonctionnement. Aucun doublon n’a été observé en usage.
- **Formes concernées.** L’index unique arrêtait déjà deux formes qui ne diffèrent que par la composition de l’accent, puisque le nom est composé avant l’écriture. Le type de la catégorie refusée restait pourtant en base. Pour les unités, aucun doublon n’a été observé entre création et modification, dans les deux ordres testés. La relecture du 27 décembre précise quelle requête réussit.
- **Type isolé reproduit sans course.** Une écriture de catégorie refusée par la base laissait le type créé juste avant, en création et en modification.
- **Correction.** Lecture, contrôle du nom, résolution du type et écriture passent par une seule transaction dans les quatre routes. Une requête attend la fin de l’autre, puis lit son résultat. L’ordre des refus (404, 409, 400), les clés normalisées et les messages ne changent pas. Seule l’abréviation d’une unité est unique (C-07). Deux unités peuvent toujours porter le même nom, et un test le vérifie.
- **Tests.** 23 ajoutés. `sendTogether`, dans `gate.ts`, réutilise la barrière `gate` : elle garde une transaction ouverte, attend que chaque requête ait demandé son utilisateur, puis la termine. Les tests vérifient les statuts, les noms enregistrés et les types créés. Sur l’ancien code, 18 échouent. Les tests simultanés ont réussi 10 fois sur 10.
- **Attente derrière une transaction du serveur (`P2028`, BE-12), rectifiée.** La première sonde simulait la lecture de l’utilisateur. Son « 500 après 2 s » isolait la route, pas un appel HTTP complet. Nouvelle mesure avec une vraie session et un vrai jeton API en écriture, mode WAL, transaction de 2,6 s :

  | Ordre | `8897327e` | Après |
  | --- | --- | --- |
  | Transaction ouverte avant la requête, session ou jeton | 200 ou 201 après 2,6 s | 200 ou 201 après 2,6 s |
  | Ouverte après l’authentification, tenue par un minuteur, session ou jeton déjà utilisé depuis moins d’une minute | 200 ou 201 après 2,6 s | 500 après 2 s, `P2028` |
  | Même ordre, première utilisation d’un jeton | 200 ou 201 après 2,6 s | 200 ou 201 après 2,6 s |
  | Même ordre, occupée par ses seules requêtes SQL, session seulement | 200 ou 201 après 2,6 s | 200 ou 201 après 2,6 s |

  L’authentification attend le même verrou, sans délai maximal. Pour provoquer le cas de la deuxième ligne, une barrière fait passer les authentifications, puis un minuteur ajouté dans la transaction d’une vraie route la garde ouverte. Une connexion séparée relit les données après la fin de toutes les requêtes, y compris celle qui tient le verrou, puis 1 s plus tard. Aucune des deux lectures ne retrouve les écritures refusées en 500. La même requête renvoyée à la main réussit. Rien ne la renvoie automatiquement. À sa première utilisation, un jeton écrit sa date d’usage, et cette écriture absorbe l’attente. D’après le code, un jeton inutilisé depuis plus d’une minute l’écrit aussi. Ce cas n’a pas été mesuré.
- **Portée de `P2028`.** Une transaction qui n’attend que SQLite ne rend pas la main : 109 084 requêtes en 2,6 s, aucun tour de boucle, donc le délai de 2 s ne se déclenche pas. Sur les 671 transactions interactives de 22 fichiers de tests de routes, seules les 26 de `sendTogether` rendent la main. Les tests publics, MCP, de sauvegarde et de restauration n’en font pas partie. L’import réel de 2 000 bouteilles dure 0,2 s, sans erreur pour les requêtes en attente. La limite existe dans le code, mais aucun chemin actuel mesuré ne l’atteint. Ces mesures ne donnent pas de fréquence en usage.
- **Verrou d’une autre connexion SQLite (`P1008`), régression limitée.** Un autre fil, avec sa propre connexion, garde le verrou d’écriture 1 s, puis le rend. Session réelle, mode WAL :

  | Écriture | `8897327e` | Après |
  | --- | --- | --- |
  | `POST` de catégorie, type existant | 201 après 1 s | 500 immédiat |
  | `PUT` de catégorie, sans type ou type existant | 200 après 1 s | 500 immédiat |
  | `POST` et `PUT` d’unité | 201 et 200 après 1 s | 500 immédiat |
  | `POST` et `PUT` de catégorie, type nouveau | 500 immédiat | 500 immédiat |
  | Témoin, `PUT` de section, déjà en transaction | 500 immédiat | 500 immédiat |

  « Immédiat » veut dire 38 ms au plus. Les écritures refusées sont absentes à la réponse et 200 ms après la libération du verrou. Le renvoi manuel réussit. Ce tableau ne vaut ni pour `SQLITE_WAL=false`, ni pour un jeton API. Entre deux processus, le même comportement est déduit du fonctionnement de SQLite. En exploitation, il faudrait un accès direct en écriture pendant que le serveur tourne, alors que le [guide](../../operations.md) demande un seul processus backend. Les deux limites sont suivies dans [C-113](C-113-write-lock-waits.md). Aucun délai, adaptateur ni gestionnaire global n’est modifié ici.

  Deux essais distincts ont gardé le verrou plus de 5 s. Avec une session, l’ancien `PUT` d’unité a répondu 500 après environ 5,3 s. L’intervalle maximal entre deux passages d’un minuteur de 10 ms a atteint 5 336 ms. Avec C-101 et un jeton neuf, le `PUT` d’unité a répondu 500 en 5 299 ms. Ce second essai ne mesurait pas la boucle d’événements.
- **Vérifications de phase 1.** 2 857 tests backend, 99,63 % de lignes, 96,48 % de branches, 99,50 % de fonctions, 99,11 % d’instructions, lignes modifiées couvertes à 100 %. Lint, format, types, compilation, `db:check`, plan et contrats régénérés sans différence. Rapport qualité sans nouveau constat. `verify --targeted --dry-run` lu. Suites Node du plan, du workflow, des guides et de `.github/scripts` réussies hors parité Compose, avec un faux `docker` jamais appelé. 48 tests y sont ignorés, faute de `yq`.
- **Reste à faire, sur signal.** Parité Compose, suites Node des piles, du banc et des performances, Smoke, parcours Playwright, `--full` et PR.
- **Tailles et complexité** maximale ESLint (lignes / score).

  | Fichier | Avant | Après |
  | --- | ---: | ---: |
  | `routes/categories.ts` | 178 / 5 | 188 / 5 |
  | `routes/units.ts` | 183 / 5 | 194 / 5 |
  | `services/categoryTypeService.ts` | 82 / 2 | 84 / 2 |
  | `test/gate.ts` | 24 / 1 | 67 / 2 |
- 2026-12-26 — Relecture intermédiaire de `32f611ab`, sans défaut bloquant dans le code de production, qui reste inchangé. Les mesures ci-dessus remplacent celles de la première version de ce Journal.
  - **`sendTogether`.** L’aide échoue tout de suite si la transaction ne démarre pas. Sur une erreur, elle libère la barrière, attend les requêtes déjà parties, retire l’espion et rend l’erreur d’origine. Son commentaire dit ce que l’espion voit : l’appel à Prisma, pas la place dans la file. `gate.test.ts`, ajouté à `touches`, couvre ces cas en 4 tests. Trois échouent avec l’ancienne aide, qui laisse aussi une attente sans fin et deux rejets non gérés.
  - **Type isolé.** Après le retrait du déclencheur, le test renvoie la même requête, attend 201 ou 200 et relit la catégorie et son type. Un refus de validation ne peut donc plus le faire réussir.
  - **Vérifications sur `e2e3afff`.** 2 861 tests backend, mêmes taux de couverture, lignes modifiées à 100 %. Lint, format, types, compilation et `db:check` réussis, aucun nouveau constat de qualité. Les nouveaux tests contre les routes de `8897327e` donnent toujours 18 échecs. `gate.ts` passe à 67 lignes, complexité 2.
- 2026-12-26 — Relecture du delta jusqu’à `e8890d80`, sans correction demandée dans le code. Six précisions de texte traitées, ici et dans C-113. Le coordinateur garde les délais actuels et l’absence de renvoi automatique pour `P2028`. C-101 ne reçoit aucune modification globale. Les tests des conditions mesurées iront dans C-113.
- 2026-12-26 — La fiche [C-113](C-113-write-lock-waits.md) entre dans `touches`. Elle isole l’arbitrage sur les verrous et ne modifie aucun comportement.

### 2026-12-27 · Reprise locale après fusion de `develop`

Fusion de `4826d218` dans `2f29dc35` sans conflit, contrôles sur `6deecd65` avec Node 26.15.0 et des données synthétiques. Les deux relectures intermédiaires et leurs suites ont été vérifiées. Aucun changement de code nécessaire.

- **Témoin des quatre routes.** Avec les seules routes de `4826d218` et la barrière actuelle, 18 des 112 tests de catégories et d’unités échouent. Avec C-101, les 112 passent, ainsi que les 4 tests de la barrière. Les refus après création du type annulent celui-ci et la même requête réussit une fois le déclencheur retiré.
- **Précision sur les unités.** Le témoin du 26 décembre et la relecture des lignes après chaque paire le 27 rectifient la première interprétation. Sur les trois variantes de casse et d’accent, pour `PUT` puis `POST`, les statuts sont 409 et 201 avec les anciennes routes, 200 et 409 avec C-101. Pour `POST` puis `PUT`, ils restent 201 et 409. Une seule ligne porte l’abréviation visée dans chaque essai. Les statuts suivent l’ordre d’envoi sous barrière, sans garantie générale sur l’ordre de traitement HTTP. Avec les anciennes routes, deux créations ou deux modifications concurrentes peuvent bien créer un doublon de casse.
- **Imports.** Douze essais complémentaires avec la barrière, dans les deux ordres, croisent les catégories avec les imports de bouteilles et de recettes, et les unités avec celui de recettes. Les anciennes routes laissent trois doublons quand le `POST` direct part en premier. Dans les trois essais où le `PUT` direct part en premier, l’import le devance sans doublon. Avec C-101, l’import réutilise la ligne si l’écriture directe passe en premier. Dans l’autre ordre, l’écriture directe reçoit 409. Les références importées pointent vers la seule ligne de la clé, sans type superflu.
- **Maintenance.** Sur chacune des quatre routes, la préparation d’une restauration attend l’écriture admise et refuse la suivante en 503. Une sonde distincte confirme l’ordre des refus 404, 409 et 400 sur les catégories.
- **Contrôles locaux.** 811 tests backend ciblés dans 17 fichiers, 19 tests du plan et des guides, lint, format, types, compilation, `db:check` et validation du plan réussis. Les sondes complémentaires restent hors dépôt. L’aperçu `verify --targeted --dry-run` ne signale aucun chemin hors périmètre.
- **Suite sur signal.** Validation complète sur le moteur réservé, PR, CI et relecture indépendante du SHA final restent à faire. Les mesures de verrou du 26 décembre restent celles de leur base. Le 503 immédiat sous verrou externe décidé par le propriétaire relève de C-113 après fusion de C-101. Les délais et la réponse 500 à `P2028` sont conservés.

### 2026-12-27 · Suite de la relecture indépendante de `6f331b65`

- Le test de `sendTogether` provoque le rejet dans une assertion Supertest après un 401 local. Il vérifie l’erreur d’attente initiale, la fin des deux requêtes parties, le rejet exact, l’absence d’envoi de la troisième et le retrait de l’espion. Les quatre tests de la barrière passent cinq fois de suite. Deux essais isolés échouent comme prévu, l’un sans le rejet, l’autre sans sa prise en charge immédiate.
- Le commentaire de la barrière précise ce que l’espion observe. Le test des catégories trie les types par nom avant comparaison. Aucun changement de production.
- Les précisions ci-dessus sur les unités et les verrous reprennent les relevés des 26 et 27 décembre. Aucun nouveau chronométrage de verrou.

### 2026-12-27 · Intégration de C-111 et PR [#448](https://github.com/Lulu300/carta-cocktail/pull/448)

- Fusion de `b26bffa4` dans `7dfefec5` sans conflit. Sur `aaf26236`, les 202 tests et sondes ciblés passent. En remplaçant seulement les deux modules de routes par ceux de la base, 18 tests de routes et 6 essais d’import échouent comme prévu. Les trois inversions entre modification et création d’unité restent sans doublon.
- Les douze croisements avec import comparent les clés par `caseInsensitiveKey` et relisent les valeurs stockées, les types et les références. Les trois doublons des anciennes routes ne se reproduisent plus. Dans les quatre essais avec import de bouteilles, l’aperçu découpe une ligne de 60 en 50 et 10. Les 60 bouteilles enregistrées ont toutes la même catégorie. Une confirmation directe de 51 sur une seule ligne reçoit 400 sans créer de bouteille, catégorie ou type. Les contrôles de maintenance et de priorité des erreurs après validation passent toujours.
- Vérification ciblée de `aaf26236` réussie, 24 commandes, 3 077 tests backend, deux passages Smoke et 82 tests Playwright. Sur 600 requêtes, il en reste 240, 416, 255 et 252 pour les profils principal, menus, public et mobile. Le total inclut une requête publique sans réponse. Aucun 429.
- La PR consigne le bilan complet et la CI du dernier commit. C-113 reste distincte et attend la fusion de C-101. Aucun changement de délai ni de contrat.
