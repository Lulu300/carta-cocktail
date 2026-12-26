---
id: C-76
title: "Détecter une modification périmée de la composition d’une carte"
phase: C
lane: backend
criticite: haute
effort: L
status: done
owner: agent
depends_on: [C-70, C-71]
touches: [backend/src/routes/menus.ts, backend/src/validation/menus.ts, frontend/src/components/admin/menus/, frontend/src/services/api.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, backend/src/i18n/, frontend/src/i18n/locales/admin/, backend/prisma/schema.prisma, backend/prisma/migrations/, backend/src/routes/menuSections.ts, backend/src/routes/menuBottles.ts, backend/src/services/menuSyncService.ts, e2e/tests/menu-conflict.spec.ts, backend/src/services/menuComposition.ts, backend/src/routes/public.ts, backend/src/services/compositionVersion.ts, backend/src/validation/menuComposition.ts, backend/src/validation/menuSections.ts, backend/src/validation/menuBottles.ts, backend/src/services/deletionService.ts, backend/src/services/cocktail/cocktailService.ts, backend/src/openapi/jsonSchemas.ts, backend/src/mcp/catalog.ts, backend/src/mcp/__snapshots__/tools.json, frontend/src/pages/admin/MenuEditPage.tsx, frontend/src/pages/admin/MenuBottleEditPage.tsx, docs/operations.md, docs/agents/backend.md, scripts/smoke/smoke.sh, e2e/support/api.ts, e2e/support/labels.ts, e2e/tests/offline.public.spec.ts, e2e/playwright.config.ts, e2e/support/stack.test.mjs, scripts/test-stack/stack.mjs, scripts/test-stack/run.mjs, scripts/test-stack/README.md, scripts/test-stack/test/run.test.mjs]
sources: ["11-fiabilite.md §Q7", "14-audit.md §BE-06", "14-audit.md §BE-10", "14-audit.md §BE-13", "14-audit.md §S5"]
branch: feature/C-76-menu-composition-conflict
pr: 436
---

## Contexte

Le même administrateur peut ouvrir deux onglets ou utiliser l’éditeur en parallèle d’un script.

## Problème constaté

Après deux lectures de X, A ajoute Y et B masque X. Les deux écritures réussissent et Y disparaît de la carte.

## Décision du propriétaire du 23 décembre 2026

- Remplacer la composition d’une carte exige la version lue par le client. Cette règle vaut aussi pour les anciens clients API et MCP, qui devront être adaptés.
- Le tri complet des bouteilles (`reorderMenuBottles`) et celui des sections (`reorderMenuSections`) exigent aussi cette version. Les anciens clients qui trient devront la transmettre.
- Une écriture périmée est refusée en entier. Elle n’écrase aucune modification enregistrée.
- L’interface présente le dernier état et propose de rejouer le geste.
- La mise en œuvre prévoit la documentation de la rupture de contrat et les actions de mise à jour.

Le tri complet a fait l’objet d’une seconde réponse, le même jour. « Oui, protéger aussi le tri complet. Les anciens clients qui trient devront transmettre la version. »

La décision ne fixe ni le mécanisme technique, ni un en-tête, ni un code HTTP. L’auteur les choisit d’après les conventions du dépôt et consigne ce choix au Journal.

## Ce qu'il faut faire

1. Donner au client une version de la composition avec chaque lecture qui sert à la modifier.
2. Exiger cette version pour remplacer la liste des cocktails ou des bouteilles, et pour les deux tris complets, celui des bouteilles et celui des sections. La vérifier et enregistrer la nouvelle composition ou le nouvel ordre de façon atomique.
3. Refuser sans rien écrire une version absente ou périmée, avec un message traduit qui distingue les deux cas. Ce refus vaut même si le tri envoie exactement les identifiants enregistrés, que les contrôles actuels acceptent.
4. Changer la version à chaque modification de la composition, quelle que soit la route. Un tri réussi la change donc aussi. Couvrir les sections, l’ordre, la visibilité, les ajouts, les retraits et la synchronisation des cartes système.
5. En cas de conflit, présenter le dernier état et proposer de rejouer le seul geste concerné. Ne pas le rejouer sans l’accord de l’administrateur.
6. Documenter le nouveau contrat dans l’API et les outils MCP, avec l’adaptation attendue des clients qui remplacent une composition et de ceux qui trient.

Regrouper les écritures concernées dans un service de composition réutilisable par F-26. Pour les positions égales déjà possibles, départager de manière stable et identique les lectures publiques et administratives. Vérifier les contrats d’erreur sans dupliquer de règle côté client.

## Critères d'acceptation

- [x] Dans le scénario du problème constaté, la seconde écriture est refusée et Y reste sur la carte.
- [x] Un remplacement de composition sans version est refusé sans écriture, par l’API comme par MCP.
- [x] Un tri complet des bouteilles ou des sections sans version, ou avec une version périmée, est refusé sans écriture, même avec les mêmes identifiants. La règle vaut pour l’API, et pour MCP là où ces tris sont accessibles.
- [x] De deux tris concurrents fondés sur la même version, un seul réussit et son ordre reste enregistré.
- [x] Un tri réussi change la version. Un remplacement de composition fondé sur la version précédente est alors refusé, et un tri périmé l’est aussi après un remplacement.
- [x] Aucune ligne masquée ne redevient visible par écrasement. Une mise à jour de section invalide aussi la lecture périmée.
- [x] Deux remplacements simultanés fondés sur la même version ne réussissent pas tous les deux.
- [x] Après un conflit, l’éditeur montre le dernier état et propose de rejouer le geste, y compris un tri. Avec l’accord de l’administrateur, le geste rejoué part de ce dernier état. Il conserve les modifications enregistrées entre-temps.
- [x] La PR décrit la rupture de contrat et les actions avant et après la mise à jour. Le Journal contient la ligne « Notes de version » correspondante.
- [x] À positions égales, éditeur et carte publique gardent le même ordre relatif des éléments visibles, y compris après relecture.

## Tests à ajouter ou adapter

Réutiliser la barrière de concurrence des tests de sauvegarde, en l’extrayant si nécessaire. Introduire des positions identiques pour deux éléments et comparer leurs identifiants dans les deux lectures.

Deux clients API et deux onglets Playwright, avec ordre inversé. Ajouter un client API et un client MCP sans version, puis avec une version périmée. Pour chacun des deux tris complets, reprendre les cas sans version et avec une version périmée, avec des identifiants inchangés, puis relire l’ordre enregistré. Lancer deux tris concurrents sur les mêmes identifiants avec des ordres inversés. Vérifier que la version change après un succès et reste la même après un refus. Croiser les écritures avec un tri puis un remplacement périmé, et un remplacement puis un tri périmé. Rejouer un tri refusé sur le dernier état.

Vérifier la file de sauvegarde rapide, le tri, la suppression d’une section et le résultat public. Vérifier la migration si nécessaire.

## Points d'attention

- `Menu.updatedAt` seul ne couvre pas les sections.
- La version est exigée pour remplacer la composition et pour les deux tris complets, qui ne sont pas des opérations ciblées. La décision ne l’exige ni pour modifier seulement les informations de la carte, ni pour les opérations ciblées sur une section ou une bouteille. Ne pas l’étendre à d’autres opérations.
- Les clients MCP doivent pouvoir transmettre la version. Aujourd’hui, un outil MCP et Code Mode n’envoient que des paramètres de chemin, des paramètres de requête et un corps. Ils ne rendent aucun en-tête de réponse. Les deux tris n’ont pas d’outil MCP dédié, mais Code Mode peut les appeler. Vérifier ce transport avant de retenir un mécanisme et le documenter.
- Les actions de mise à jour doivent citer les anciens clients qui trient les bouteilles ou les sections, avec la lecture qui leur donne la version.
- Recenser toutes les écritures qui changent une composition, y compris les suppressions en cascade d’un cocktail, d’une bouteille ou d’une section.
- Un onglet ouvert avant la mise à jour est aussi un ancien client. Son refus doit rester compréhensible.
- Appliquer les règles des changements cassants du [guide du plan](../README.md#auteur), avec `breaking: true`, la section « Required actions » de la PR et l’épinglage recommandé. Ne modifier ni `docs/releases/`, ni `UPGRADING.md`, réservés aux tâches de release.
- L’instantané des outils MCP et la documentation des clients ne figurent pas dans `touches`. Les y ajouter avec la raison au Journal s’ils changent.
- Découper la migration et l’interface si la solution dépasse deux jours. Aucune étape fusionnée ne doit exiger la version avant que l’éditeur sache l’envoyer.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
- 2026-12-23 — Le propriétaire a tranché le comportement des anciens clients. Le remplacement d’une composition exige une version, y compris de la part des anciens clients API et MCP, qui devront être adaptés. Une écriture périmée est refusée sans écraser les modifications enregistrées. Le dernier état est présenté et le geste peut être rejoué. La documentation de la rupture et les actions de mise à jour accompagneront la mise en œuvre. Aucun mécanisme, en-tête ou code HTTP n’est imposé. L’attente est levée et les prérequis C-70 et C-71 sont terminés. La fiche passe à `todo` et `agent`. Aucun code n’est modifié.
- 2026-12-23 — Complément du propriétaire sur le tri complet des bouteilles et des sections. « Oui, protéger aussi le tri complet. Les anciens clients qui trient devront transmettre la version. » `reorderMenuBottles` et `reorderMenuSections` suivent donc la même règle que le remplacement de la composition. Un tri sans version ou périmé est refusé sans écriture, même avec les mêmes identifiants, et le premier ordre enregistré est conservé. Le geste peut être rejoué sur le dernier état après accord. Les opérations ciblées restent hors de cette exigence. Aucun mécanisme ni code HTTP n’est imposé. La fiche reste en `todo` et `agent`. Aucun code n’est modifié.
- 2026-12-25 — Audit du 24 décembre. Le service de composition, la lecture publique et la barrière de test entrent dans `touches` pour centraliser la version, départager les positions et tester les écritures simultanées. La protection des recettes relève de C-102.
- 2026-12-25 — Phase 1, base `b1ebdf6d08884449759d23b7e43732db0b1d9629`, Node 26.15.0, sans Docker. Témoin avant correction, sur l’API réelle et une base SQLite dédiée : les deux remplacements répondent 200 et Y disparaît, les deux tris simultanés répondent 200. Après correction, une seule des requêtes fondées sur la même version réussit, l’autre répond 409 et Y reste.
- **Mécanisme retenu.** `Menu.compositionVersion`, texte aléatoire et opaque, lu dans le corps de `GET /api/menus/{id}` et renvoyé dans le corps de la requête. Un outil MCP et Code Mode ne transmettent que chemin, paramètres et corps, sans en-tête de réponse : `ETag` et `If-Match` sont donc exclus. `claimComposition` vérifie et remplace la version dans un seul `UPDATE … WHERE`, première instruction de la transaction. Version périmée : 409, `details.reason` vaut `compositionVersionStale`. Version absente : 400, `compositionVersionMissing`, avec un message qui demande à un ancien onglet de recharger la page. Le refus ne donne pas la version courante, pour qu’un client ne renvoie pas l’ancienne liste avec elle.
- **Options écartées.** `updatedAt` ne couvre pas les sections et ordonne la liste publique. Une empreinte du contenu ne change pas après un tri identique et revient à une valeur passée. Un compteur peut se répéter après la restauration d’une sauvegarde. Des déclencheurs SQL disparaissent quand Prisma recrée une table et manquent dans la base de test.
- **Écritures recensées.** Remplacement des cocktails ou des bouteilles ; section créée, renommée, déplacée, supprimée ou triée ; bouteille ajoutée, modifiée, retirée ou triée, seule ou en groupe ; synchronisation, exclusion et remise ; création, modification et import de bouteilles qui rejoignent ou quittent une carte ; suppressions en cascade d’un cocktail, d’une bouteille ou d’une catégorie. Chacune change la version des seules cartes touchées, dans sa transaction. Le niveau d’une bouteille, une recette modifiée ou une synchronisation sans effet la laissent. La restauration remplace la base entière et n’est pas modifiée (C-106).
- **Lecteurs.** La version n’apparaît que dans la carte lue ou créée par l’admin, jamais dans la liste ni en public. Lecture et réponse du `PUT` revues en phase 2, points 2 et 6. `MENU_ORDER` (position puis identifiant) sert à toutes les lectures, admin, publiques et aperçu de partage.
- **Opérations ciblées.** Elles n’exigent rien et répondent `composition: { previousVersion, version }`. L’éditeur n’avance sa version que si `previousVersion` est la sienne. Une page périmée garde donc son ancienne version et son prochain tri est refusé, au lieu d’être accepté par erreur après une opération ciblée.
- **Éditeur.** La file garde chaque clic comme un geste, jamais comme une liste. Un déplacement signifie « passer devant ce voisin » et garde son sens sur une carte modifiée. Après un refus, la page relit la carte, nomme les gestes non enregistrés et propose de les refaire ou de garder l’état actuel. Rien n’est renvoyé sans clic. Un second conflit remet dans l’ordre les seuls gestes restants. Un geste déjà fait ou devenu impossible est signalé et n’est pas proposé. Le bouton attend que l’état actuel soit lu. La saisie et les alertes d’E-110 sont conservées, ses tests ne changent que pour la version envoyée.
- **Extensions de `touches`.** Version dans un module propre, que les suppressions et la synchronisation appellent sans cycle. Suppressions en cascade (`deletionService.ts`, `cocktailService.ts`). Schémas des sections et des bouteilles, contrats OpenAPI, catalogue et instantané MCP, documentation des clients et des agents. Les deux pages de l’éditeur, qui déclenchent les gestes. Smoke et les parcours, anciens clients eux aussi. Tests associés adaptés à ces contrats. Aucun fichier de C-106, E-115 ou D-74.
- **Découpage.** Inutile. Le serveur et l’éditeur sont livrés dans la même PR, aucune étape ne demande la version avant que l’éditeur l’envoie.
- **Tests ajoutés.** 70 côté backend : le scénario constaté, concurrence HTTP, second auteur sur sa propre connexion SQLite et son propre fil, versions absentes et périmées, tri identique, croisements, 22 écritures et leur effet sur la version, MCP et Code Mode, français, positions égales, migration. 22 côté frontend : conflit, rejeu, second conflit total ou partiel, file rapide, geste devenu inutile, relecture impossible, page quittée, français, axe. La barrière `gate.ts` ne convenait pas entre deux connexions, car `better-sqlite3` attend le verrou de façon synchrone. Elle n’est pas modifiée.
- **Vérifications de phase 1.** Backend, 2 729 tests, 99,63 % de lignes, 96,40 % de branches, 99,49 % de fonctions, 99,08 % d’instructions, delta de 132 lignes sur 132. Frontend, 2 488 tests, 99,67 %, 96 %, 98,71 % et 99,16 %, delta complet. Lint, format, types, compilation, `db:check`, contrats régénérés sans différence, audits au seuil de la CI, budget (138,06 ko sur 140) et CSS réussis. Tests Node hors Docker réussis (plan, workflow, guides, issues, dépendances, couverture, budget, CSS, notes, support Playwright), avec un faux `docker` en tête de `PATH` et sans aucun appel reçu. `verify --targeted --dry-run` lu. Rapport qualité : 90 constats de production et 21 de tests, avant comme après, aucun nouveau.
- 2026-12-26 — Phase 2, sur `origin/develop` `7bf5f788` (#434) fusionné sans réécriture. Relecture technique de `293eee6c` traitée point par point.
  1. **Rejeu perdu.** Reproduit : un tri refait après l’ajout ou la remise d’une bouteille partait sans la nouvelle ligne, recevait 400 et disparaissait de l’alerte. L’alerte attend maintenant que la page montre l’état lu après la dernière écriture. Les gestes acceptés partent un par un. Au premier échec les suivants ne partent pas, et tous restent dans l’alerte. Un refus (4xx) se lit « n’a pas été enregistrée », un résultat inconnu (5xx, réseau) « le serveur n’a pas confirmé ». Rien n’est renvoyé sans clic, et un double clic n’envoie qu’une fois.
  2. **Version donnée par une publication.** Reproduit : lecture en V0, masquage ailleurs, `PUT {isPublic}` qui rend V1, puis l’ancienne liste acceptée avec V1. Sans liste, `PUT /api/menus/{id}` ne rend plus de version. Avec une liste il rend `composition`, comme les autres écritures. La publication seule n’en demande toujours aucune. Un client qui mélange de lui-même deux lectures reste possible : le guide, OpenAPI et l’outil MCP décrivent la seule suite sûre.
  3. **Accord éclairé.** L’alerte nomme les gestes d’après l’état affiché : section renommée, voisin d’un déplacement, geste déjà fait, geste impossible (section supprimée). Un geste refait à la main remplace celui de l’alerte.
  4. **Refus tardif.** Reçu sur une autre page, il nomme sa carte et son geste. L’alerte reste sur la bonne carte. Ses changements sont annoncés (`aria-live`), les garanties d’E-110 tiennent.
  5. **Écritures neutres.** Remise d’une bouteille absente de la carte, même nom de section, mêmes champs : la version reste. Un tri accepté la change toujours, comme décidé.
  6. **Robustesse.** Une réponse sans version (backend plus ancien que la page) ne fait plus passer une écriture réussie pour un échec. La lecture en transaction échouait bien en 500 au bout de 2 s derrière une longue écriture (Prisma 7.10.1, mesuré). Elle n’est plus dans une transaction, et aucun délai ne change. Prisma lit la ligne de la carte avant ses relations : une écriture survenue entre les deux donne au pire une version plus ancienne que les lignes, donc un refus de trop, jamais un écrasement. Un test force ce cas.
- **Restauration.** Testée sur des données synthétiques : sauvegarde sans la colonne, restauration, migration, puis refus d’une liste lue avant la restauration et succès après relecture. Aucun banc de mise à niveau ni installation réelle.
- **Scission des parcours, commit distinct.** Avec le parcours à deux onglets, `chromium-main` prenait 507 requêtes sur 600, et 93 restaient libres. La règle du lanceur en demande 100. Trois appels de préparation inutiles ont d’abord été retirés de `createPublicMenu` (un `PUT` sans cocktail, trois fois). Les six fichiers des pages de carte passent dans `chromium-menus`, nommés un par un sans être renommés. Tout nouveau fichier reste par défaut dans `chromium-main`. Les listes de Playwright avant et après contiennent les mêmes fichiers et titres : 51 parcours sur ordinateur et 17 sur téléphone, sans compter la connexion (52 et 18 entrées avec elle), chacun une fois par appareil. Coût : une connexion et environ 20 s de démarrage et de retrait, images en cache.

  | Lancement entier | Tests | Requêtes, sans réponse comprises | Libres |
  | --- | ---: | ---: | ---: |
  | `chromium-main` avant la scission | 35 | 507 | 93 |
  | `chromium-main` | 26 | 320 | 280 |
  | `chromium-menus` | 10 | 188 | 412 |
  | `chromium-public` | 18 | 240 | 360 |
  | `mobile` | 18 | 240 | 360 |
  | Matrice Chromium | 20 | 258 | 342 |
  | Matrice Firefox | 20 | 258 | 342 |
  | Matrice WebKit | 20 | 262 | 338 |

  Aucun 429, aucune relance pour gagner de la marge, aucun seuil modifié.
- **Réel ou simulé.** Le parcours à deux onglets n’intercepte plus rien : 27 requêtes, toutes vers la vraie API. Il vérifie en trois moteurs, en français à 375 px, l’alerte entière à l’écran, les contrastes par axe et le retour du focus. Une capture à 375 px a aussi été relue sur une carte de 12 cocktails. L’admin n’a que le thème sombre. Les pannes (429, 500, relecture en échec, ancien backend) sont simulées dans les tests de composants.
- **Vérifications de phase 2.** Avant la fusion de la base : backend, 2 740 tests, 99,63 % de lignes, 96,41 % de branches, 99,49 % de fonctions, 99,09 % d’instructions. Frontend, 2 509 tests, 99,68 %, 95,95 %, 98,73 % et 99,15 %. Lignes modifiées couvertes en entier, hors outils de test et types générés. Lint, format, types, compilation, `db:check` et contrats régénérés sans différence. Premier chargement invité, 138,05 ko sur 140. Suites Node du lanceur (68) et de Playwright (12) réussies sous la garde du moteur dédié.
- **Contrôle ciblé sous garde.** `verify --targeted --json` réussi sur `9c4bda58`, base `7bf5f788` : 2 754 tests backend, 2 509 frontend, toutes les suites Node, Smoke et les quatre profils. Requêtes de ce lancement, sans réponse comprises : 320, 186, 241 et 243, soit au moins 280 libres partout. Le commit de clôture ne change que cette fiche. `--full` et la relecture finale restent à faire sur la base du lot. PR #436.
- **Limites.** Les écritures en transaction interactive abandonnent toujours après 2 s derrière une longue écriture et répondent 500 sans rien enregistrer. Le défaut existait (BE-12, fiche C-101). Trois écritures y sont nouvellement exposées, car elles changent la version dans la même transaction : la modification d’une section (`PUT /api/menu-sections/{id}`, dont le renommage), la suppression d’une section et la suppression d’un cocktail. Les écritures de bouteilles étaient déjà dans de telles transactions. L’annonce vocale n’a pas été écoutée avec un lecteur d’écran.
- 2026-12-26 — Relecture indépendante intermédiaire de `ef16c702`, sans défaut bloquant. Trois remarques traitées, hors Docker, avant l’intégration de #435. La fiche repasse en `review` jusqu’à la validation complète.
  1. **Ancien geste reproposé.** Reproduit : pendant le rejeu, un clic décide autrement d’un geste en attente. Le rejeu s’arrête avant ce geste, qui revenait dans l’alerte et y restait après le succès du clic. Un geste enregistré retire maintenant celui que l’alerte garde sur le même sujet et la même carte. Les requêtes d’une carte partent une par une, dans l’ordre des clics : ce qui est gardé à ce moment est donc plus ancien. Un clic refusé ou sans réponse ne retire rien, puisque rien ne prouve qu’il est enregistré. Un clic encore plus récent, les autres gestes et ceux d’une autre carte restent. Rien n’est renvoyé sans accord.
  2. **Geste toujours refusé, limite acceptée.** Si l’alerte commence par l’ajout d’un cocktail supprimé ailleurs, chaque nouvel essai reçoit 400 et s’arrête avant les suivants. L’arrêt au premier échec est conservé, pour ne pas refaire les gestes dans un autre ordre. Le 400 ne dit pas quelle ligne est refusée, et l’éditeur n’en déduit donc pas qu’il faut oublier le geste. **Pour en sortir, choisir « Garder l’état actuel », puis refaire à la main les gestes encore utiles.** Les tests vérifient que chaque essai demande un clic, que la carte et sa version ne changent pas après le refus, que ce choix n’envoie rien et que les gestes refaits sont enregistrés.
  3. **Limite des 2 s.** La note ci-dessus nomme maintenant les bonnes écritures. Le titre d’un test de l’alerte décrit désormais ce qu’il vérifie, un geste devenu impossible.
- 2026-12-26 — Intégration de `03bae79c` (#435, E-115) par fusion, sans conflit de texte ni fichier commun.
  - **Un ancien client trouvé dans le dépôt.** Les nouveaux parcours réseau lent d’E-115 remplaçaient les cocktails d’une carte sans version, ce que ce contrat refuse par un 400. Leur préparation lit maintenant la carte avant d’envoyer la liste. Leurs vérifications ne changent pas. `e2e/tests/offline.public.spec.ts` entre donc dans `touches`.
  - **Inventaire des parcours.** Les trois parcours ajoutés par E-115 vont dans `chromium-public` et `mobile`. Les trois profils d’ordinateur réunis donnent la même liste que `chromium`, sans oubli ni doublon. Sans compter la connexion, on passe de 51 à 54 parcours sur ordinateur et de 17 à 20 sur téléphone. Avec elle, la liste `chromium` a 55 entrées et celle de `mobile` 21. Un lancement complet compte 78 tests (26, 10, 21 et 21), car chaque pile a sa connexion.
  - **Requêtes par lancement entier, sans réponse comprises, aucun 429.** `chromium-main` 321, `chromium-menus` 186, `chromium-public` 331, `mobile` 330, soit au moins 269 libres sur 600. Matrice : Chromium 258, Firefox 258, WebKit 261, avec 20 tests réussis par moteur.
  - **Budget.** Premier chargement invité : 139 868 octets sur 140 000, donc 132 libres. C-76 n’y ajoute aucun module, tout son code d’interface est dans l’admin. La marge vient d’E-115 et reste étroite pour les tâches suivantes.
  - **Contrôle ciblé sous garde.** `verify --targeted --json` réussi sur `b5efa48c`, base `03bae79c`, arbre propre, 29 commandes sur 29 : 2 755 tests backend, 2 571 frontend, toutes les suites Node, Smoke et les quatre profils (320, 184, 331 et 329 requêtes, aucun 429). Le commit de clôture ne change que cette fiche. Le rapport `--full` de ce dernier commit figure dans la PR, avant la relecture finale.
- 2026-12-26 — Validation de `28b0450f` sur la base `03bae79c`, puis deuxième relecture indépendante intermédiaire, sans défaut bloquant ni changement de code demandé. Ce n’est pas une approbation.
  - **`verify --full --json`** : `passed`, `complete: true`, `dirty: false`, 40 commandes sur 40, aucune exclusion. Backend, 2 755 tests, 99,63 % de lignes, 96,41 % de branches, 99,49 % de fonctions, 99,09 % d’instructions. Frontend, 2 571 tests, 99,56 %, 95,48 %, 98,66 % et 98,97 %. Lignes modifiées couvertes à 100 %. Requêtes, sans réponse comprises : 320, 186, 330 et 331, soit au moins 269 libres, aucun 429.
  - **CI rouge sur ce commit.** Le contrôle E2E échoue, les autres contrôles exécutés sont verts. Un test sur 78 est en cause, sur `mobile` : la reconnexion après une coupure, venue d’E-115 (`offline.public.spec.ts`). D’après la trace, la page redemande la carte 2 ms après le retour du réseau, alors que son service worker est encore coupé. Elle reçoit la copie en cache et rien ne redemande ensuite. C-76 ne change ni les pages publiques, ni leurs requêtes, ni le service worker. Le même test avait réussi dans les trois lancements locaux complets. La CI n’a pas été relancée.
  - **Suite.** E-120 traite cet échec séparément. La fiche repasse en `review`. Après E-120, il faudra intégrer la nouvelle base en gardant la lecture de `compositionVersion` dans `replaceMenuCocktails`, surveiller les 132 octets libres du budget, refaire le contrôle ciblé et `--full`, obtenir une CI verte, puis la relecture finale. Les résultats ci-dessus ne valent que pour `28b0450f`.
- 2026-12-26 — Intégration de `c86806ad` (#439, E-120) par fusion, sans conflit de texte. Les deux relectures précédentes et les résultats sur `28b0450f` sont caducs.
  - **Échec mobile de la CI, traité par E-120.** Le service worker relit lui-même la carte quand il retrouve le réseau après la page. Ce code n’est pas modifié ici. Le parcours en échec sur `28b0450f` et le nouveau parcours de reconnexion décalée, carte modifiée puis retirée, réussissent sur `chromium-public` et `mobile`.
  - **Fichier commun.** `offline.public.spec.ts` garde les deux changements. Les cinq remplacements de cocktails de ce fichier, celui d’E-120 compris, passent par `replaceMenuCocktails`, qui lit la version avant d’envoyer la liste. Aucune vérification n’est retirée.
  - **Inventaire.** Un parcours de plus par appareil : 55 sur ordinateur et 21 sur téléphone, sans compter la connexion. Avec elle, les listes ont 56 et 22 entrées, et un lancement complet compte 80 tests (26, 10, 22 et 22). Les trois profils d’ordinateur réunis donnent toujours la liste `chromium`, sans oubli ni doublon.
  - **Requêtes par lancement entier, sans réponse comprises, aucun 429.** `chromium-main` 320, `chromium-menus` 186, `chromium-public` 344, `mobile` 346, soit au moins 254 libres sur 600. Matrice : Chromium 258, Firefox 256, WebKit 260, avec 20 tests réussis par moteur.
  - **Budget et précache.** Premier chargement invité : 139 868 octets sur 140 000, inchangé. Précache de 22 fichiers, sans code d’administration.
  - **Maintenabilité.** Aucun nouveau constat : 92 en production et 24 dans les tests, comme la base. Le rapport signalait l’`export` de `isSavedEntry` (`menuBottleGroups.ts`), devenu inutile avec ce lot, qui est retiré.
  - **Chemins hors `touches`.** 18, tous des tests ou leurs outils : contrats, MCP et Code Mode, migration et restauration côté backend, fabriques, serveur simulé et scénarios de conflit côté frontend, un parcours de publication. Ils suivent les fichiers modifiés et n’ajoutent aucun comportement.
  - **Contrôle ciblé sous garde.** `verify --targeted --json` réussi sur `5b8e6411`, base `c86806ad`, arbre propre, 29 commandes sur 29 : 2 755 tests backend, 2 603 frontend, toutes les suites Node, Smoke et les quatre profils (320, 188, 345 et 348 requêtes, soit au moins 252 libres, aucun 429). Le commit de clôture ne change que cette fiche. Le rapport `--full` de ce commit figure dans la PR, avant la relecture finale.
- **Tailles et complexité** maximale ESLint (lignes / score, avant → après). Aucun score au-dessus de 10. Les fichiers au-delà de 200 lignes l’étaient déjà, sauf `deletionService.ts`, qui gagne la version des suppressions en cascade, et `compositionGestures.ts`, qui garde ensemble le nom, l’effet et l’envoi de chaque geste. Les longs fichiers de tests gardent leurs préparations avec leurs scénarios, et le faux serveur versionné des deux suites de l’alerte est partagé dans `test/menuConflict.tsx`.

  | Fichier | Avant | Après |
  | --- | ---: | ---: |
  | `routes/menuBottles.ts` | 394 / 5 | 411 / 5 |
  | `routes/menuSections.ts` | 140 / 1 | 160 / 1 |
  | `routes/menus.ts` | 290 / 8 | 212 / 7 |
  | `routes/public.ts` | 350 / 4 | 353 / 4 |
  | `services/cocktail/cocktailService.ts` | 263 / 7 | 261 / 7 |
  | `services/compositionVersion.ts` | — | 117 / 5 |
  | `services/deletionService.ts` | 186 / 4 | 207 / 4 |
  | `services/menuComposition.ts` | — | 150 / 5 |
  | `services/menuSyncService.ts` | 273 / 5 | 311 / 5 |
  | `validation/menus.ts` | 95 / 0 | 115 / 0 |
  | `menus/MenuComposition.tsx` | 57 / 7 | 63 / 7 |
  | `menus/MenuConflictAlert.tsx` | — | 105 / 6 |
  | `menus/MenuEditorLayout.tsx` | 129 / 8 | 135 / 8 |
  | `menus/MenuSectionsManager.tsx` | 205 / 4 | 213 / 4 |
  | `menus/compositionConflicts.ts` | — | 71 / 4 |
  | `menus/compositionGestures.ts` | — | 206 / 4 |
  | `menus/compositionVersion.ts` | — | 30 / 5 |
  | `menus/groupBySection.ts` | 45 / 2 | 75 / 6 |
  | `menus/useCompositionGesture.ts` | — | 89 / 10 |
  | `menus/useIsMenuCurrent.ts` | — | 18 / 2 |
  | `menus/useMenuBottles.ts` | 188 / 3 | 145 / 2 |
  | `menus/useMenuMutation.ts` | 164 / 3 | 172 / 4 |
  | `menus/useMenuSections.ts` | 74 / 2 | 66 / 2 |
  | `pages/admin/MenuBottleEditPage.tsx` | 234 / 4 | 248 / 4 |
  | `pages/admin/MenuEditPage.tsx` | 128 / 3 | 129 / 3 |
  | `services/api.ts` | 421 / 9 | 428 / 9 |

- **Notes de version** : `breaking: true`. Remplacer les cocktails ou les bouteilles d’une carte, trier toutes ses bouteilles ou toutes ses sections exige `compositionVersion`, lue avec la carte. `PUT /api/menus/{id}` rend `composition` après un remplacement, et aucune version sans liste. Les scripts et clients MCP qui le font doivent être adaptés, et les onglets de l’admin rechargés. Migration automatique qui ajoute une colonne, sans perte. Une modification faite ailleurs n’est plus écrasée : l’éditeur montre l’état actuel et propose de refaire le geste. Épingler l’image à sa version mineure tant que les clients ne sont pas prêts. Pour revenir en arrière, restaurer la copie faite avant la migration, puis l’ancienne image, qui ignore `compositionVersion`, et reconnecter les clients MCP pour qu’ils relisent les anciens schémas.
- **Brouillon pour la section « Required actions » de la PR.**

  > `breaking: true`. Pin the image to the minor version you run (`:<major>.<minor>`) until your clients are ready.
  >
  > **Before upgrading**
  >
  > 1. Back up the instance.
  > 2. List the scripts, API clients and MCP agents that send `cocktails` or `bottles` to `PUT /api/menus/{id}` (`update_menu`), or call `POST /api/menu-bottles/menu/{menuId}/reorder` or `POST /api/menu-sections/menu/{menuId}/sections/reorder`, including through Code Mode.
  > 3. Prepare them to read `GET /api/menus/{id}` (`get_menu`), change the list it returns, and send `compositionVersion` from that same answer in the body. On a 409 with `details.reason` set to `compositionVersionStale`, they must read the menu again and redo their change on the new list. They must never send the old list with a newer version. A `PUT` without a list, such as a publication, returns no version: read the menu again before sending a list or an order.
  >
  > Clients that only change other menu fields, one section or specific bottles need no change.
  >
  > **After upgrading**
  >
  > 1. Reload every open admin tab. An older tab gets a 400 that asks for it when it saves cocktails or an order.
  > 2. Reconnect MCP clients so they read the new tool schemas.
  > 3. Deploy the adapted clients. Until then their requests get a 400 with `details.reason` set to `compositionVersionMissing`, and nothing is saved.
  >
  > The migration adds one column and runs at startup.
  >
  > **Rolling back** — follow [the rollback guide](https://github.com/Lulu300/carta-cocktail/blob/develop/docs/operations.md#retour-arrière): with the new image still in place, restore the copy made before the migration, then pin both images to the previous version. Everything entered since the upgrade is lost. Then reconnect MCP clients so they read the previous tool schemas again. The previous version ignores `compositionVersion` and returns none, so an adapted API or MCP client must accept a menu without it. Adapted MCP clients must also stop sending it: the previous `update_menu` schema allows no unknown field, and a client that checks its calls against that schema may refuse them. Outdated lists are then saved again, as before.
