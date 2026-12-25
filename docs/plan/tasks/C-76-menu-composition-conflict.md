---
id: C-76
title: "Détecter une modification périmée de la composition d’une carte"
phase: C
lane: backend
criticite: haute
effort: L
status: todo
owner: agent
depends_on: [C-70, C-71]
touches: [backend/src/routes/menus.ts, backend/src/validation/menus.ts, frontend/src/components/admin/menus/, frontend/src/queries/menus.ts, frontend/src/services/api.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, backend/src/i18n/, frontend/src/i18n/locales/admin/, backend/prisma/schema.prisma, backend/prisma/migrations/, backend/src/routes/menuSections.ts, backend/src/routes/menuBottles.ts, backend/src/services/menuSyncService.ts, e2e/tests/menu-conflict.spec.ts, backend/src/services/menuComposition.ts, backend/src/routes/public.ts, backend/src/test/gate.ts, backend/src/services/compositionVersion.ts, backend/src/validation/menuComposition.ts, backend/src/validation/menuSections.ts, backend/src/validation/menuBottles.ts, backend/src/services/deletionService.ts, backend/src/services/cocktail/cocktailService.ts, backend/src/openapi/jsonSchemas.ts, backend/src/mcp/catalog.ts, backend/src/mcp/__snapshots__/tools.json, frontend/src/pages/admin/MenuEditPage.tsx, frontend/src/pages/admin/MenuBottleEditPage.tsx, docs/operations.md, docs/agents/backend.md, scripts/smoke/smoke.sh, e2e/support/api.ts, e2e/support/labels.ts]
sources: ["11-fiabilite.md §Q7", "14-audit.md §BE-06", "14-audit.md §BE-10", "14-audit.md §BE-13", "14-audit.md §S5"]
branch:
pr:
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

- [ ] Dans le scénario du problème constaté, la seconde écriture est refusée et Y reste sur la carte.
- [ ] Un remplacement de composition sans version est refusé sans écriture, par l’API comme par MCP.
- [ ] Un tri complet des bouteilles ou des sections sans version, ou avec une version périmée, est refusé sans écriture, même avec les mêmes identifiants. La règle vaut pour l’API, et pour MCP là où ces tris sont accessibles.
- [ ] De deux tris concurrents fondés sur la même version, un seul réussit et son ordre reste enregistré.
- [ ] Un tri réussi change la version. Un remplacement de composition fondé sur la version précédente est alors refusé, et un tri périmé l’est aussi après un remplacement.
- [ ] Aucune ligne masquée ne redevient visible par écrasement. Une mise à jour de section invalide aussi la lecture périmée.
- [ ] Deux remplacements simultanés fondés sur la même version ne réussissent pas tous les deux.
- [ ] Après un conflit, l’éditeur montre le dernier état et propose de rejouer le geste, y compris un tri. Avec l’accord de l’administrateur, le geste rejoué part de ce dernier état. Il conserve les modifications enregistrées entre-temps.
- [ ] La PR décrit la rupture de contrat et les actions avant et après la mise à jour. Le Journal contient la ligne « Notes de version » correspondante.
- [ ] À positions égales, éditeur et carte publique gardent le même ordre relatif des éléments visibles, y compris après relecture.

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
- **Lecteurs.** La version n’apparaît que dans la carte lue, créée ou modifiée par l’admin, jamais dans la liste ni en public. La lecture de la carte tient dans une transaction, pour que la version soit celle des lignes envoyées. `MENU_ORDER` (position puis identifiant) sert à toutes les lectures, admin, publiques et aperçu de partage.
- **Opérations ciblées.** Elles n’exigent rien et répondent `composition: { previousVersion, version }`. L’éditeur n’avance sa version que si `previousVersion` est la sienne. Une page périmée garde donc son ancienne version et son prochain tri est refusé, au lieu d’être accepté par erreur après une opération ciblée.
- **Éditeur.** La file garde chaque clic comme un geste, jamais comme une liste. Un déplacement signifie « passer devant ce voisin » et garde son sens sur une carte modifiée. Après un refus, la page relit la carte, nomme les gestes non enregistrés et propose de les refaire ou de garder l’état actuel. Rien n’est renvoyé sans clic. Un second conflit remet dans l’ordre les seuls gestes restants. Un geste déjà fait ou devenu impossible est signalé et n’est pas proposé. Le bouton attend que l’état actuel soit lu. La saisie et les alertes d’E-110 sont conservées, ses tests ne changent que pour la version envoyée.
- **Extensions de `touches`.** Version dans un module propre, que les suppressions et la synchronisation appellent sans cycle. Suppressions en cascade (`deletionService.ts`, `cocktailService.ts`). Schémas des sections et des bouteilles, contrats OpenAPI, catalogue et instantané MCP, documentation des clients et des agents. Les deux pages de l’éditeur, qui déclenchent les gestes. Smoke et les parcours, anciens clients eux aussi. Tests associés adaptés à ces contrats. Aucun fichier de C-106, E-115 ou D-74.
- **Découpage.** Inutile. Le serveur et l’éditeur sont livrés dans la même PR, aucune étape ne demande la version avant que l’éditeur l’envoie.
- **Tests ajoutés.** 70 côté backend : le scénario constaté, concurrence HTTP, second auteur sur sa propre connexion SQLite et son propre fil, versions absentes et périmées, tri identique, croisements, 22 écritures et leur effet sur la version, MCP et Code Mode, français, positions égales, migration. 22 côté frontend : conflit, rejeu, second conflit total ou partiel, file rapide, geste devenu inutile, relecture impossible, page quittée, français, axe. La barrière `gate.ts` ne convenait pas entre deux connexions, car `better-sqlite3` attend le verrou de façon synchrone. Elle n’est pas modifiée.
- **Vérifications de phase 1.** Backend, 2 729 tests, 99,63 % de lignes, 96,40 % de branches, 99,49 % de fonctions, 99,08 % d’instructions, delta de 132 lignes sur 132. Frontend, 2 488 tests, 99,67 %, 96 %, 98,71 % et 99,16 %, delta complet. Lint, format, types, compilation, `db:check`, contrats régénérés sans différence, audits au seuil de la CI, budget (138,06 ko sur 140) et CSS réussis. Tests Node hors Docker réussis (plan, workflow, guides, issues, dépendances, couverture, budget, CSS, notes, support Playwright), avec un faux `docker` en tête de `PATH` et sans aucun appel reçu. `verify --targeted --dry-run` lu. Rapport qualité : 90 constats de production et 21 de tests, avant comme après, aucun nouveau.
- **Restent pour la phase 2.** Smoke et Playwright n’ont pas été exécutés, dont le nouveau parcours à deux onglets, l’affichage à 375 px et les couleurs. Suites Node qui appellent Compose, `verify --targeted` puis `--full`, PR.
- **Coût du parcours à deux onglets.** Estimé à 20 requêtes en lisant le code : 4 de préparation, 6 pour ouvrir deux éditeurs, 10 pour cinq clics et leurs relectures. Pénuries, disponibilités et avis de mise à jour y sont simulés, car il ne les vérifie pas. `chromium-main` laissait 122 requêtes à C-100 : il en resterait environ 102. Mesurer en phase 2. Sous 100, scinder le profil, comme le prévoit le lanceur. Le parcours est aussi marqué `@matrix`, en français à 375 px.
- **Tailles et complexité** maximale ESLint (lignes / score, avant → après). Aucun score au-dessus de 10. Les fichiers au-delà de 200 lignes l’étaient déjà. `menus.ts` perd 55 lignes au profit du service. `menuSyncService.ts` gagne la version de chaque écriture. `menuComposition.test.ts` (736 lignes) garde ensemble le tableau des écritures et leurs préparations. `MenuConflictAlert.test.tsx` (481) garde le faux serveur versionné avec ses scénarios.

  | Fichier | Avant | Après |
  | --- | ---: | ---: |
  | `routes/menuBottles.ts` | 394 / 5 | 404 / 5 |
  | `routes/menuSections.ts` | 140 / 1 | 153 / 1 |
  | `routes/menus.ts` | 290 / 8 | 235 / 7 |
  | `routes/public.ts` | 350 / 4 | 353 / 4 |
  | `services/cocktail/cocktailService.ts` | 263 / 7 | 261 / 7 |
  | `services/compositionVersion.ts` | — | 102 / 5 |
  | `services/deletionService.ts` | 186 / 4 | 207 / 4 |
  | `services/menuComposition.ts` | — | 116 / 5 |
  | `services/menuSyncService.ts` | 273 / 5 | 312 / 5 |
  | `validation/menuBottles.ts` | 64 / 0 | 67 / 0 |
  | `validation/menuComposition.ts` | — | 33 / 0 |
  | `validation/menuSections.ts` | 18 / 0 | 25 / 0 |
  | `validation/menus.ts` | 95 / 0 | 110 / 0 |
  | `menus/MenuComposition.tsx` | 57 / 7 | 63 / 7 |
  | `menus/MenuConflictAlert.tsx` | — | 90 / 6 |
  | `menus/MenuEditorLayout.tsx` | 129 / 8 | 135 / 8 |
  | `menus/MenuSectionsManager.tsx` | 205 / 4 | 213 / 4 |
  | `menus/compositionConflicts.ts` | — | 65 / 5 |
  | `menus/compositionGestures.ts` | — | 149 / 2 |
  | `menus/groupBySection.ts` | 45 / 2 | 72 / 6 |
  | `menus/moveItem.ts` | 25 / 3 | 15 / 3 |
  | `menus/useCompositionGesture.ts` | — | 30 / 2 |
  | `menus/useMenuBottles.ts` | 188 / 3 | 145 / 2 |
  | `menus/useMenuSections.ts` | 74 / 2 | 66 / 2 |
  | `menus/useSaveMenuCocktails.ts` | 71 / 3 | — |
  | `pages/admin/MenuBottleEditPage.tsx` | 234 / 4 | 246 / 4 |
  | `pages/admin/MenuEditPage.tsx` | 128 / 3 | 129 / 3 |
  | `services/api.ts` | 421 / 9 | 428 / 9 |
  | `menus/useMenuMutation.ts` | 164 / 3 | 174 / 7 |
  | `menus/compositionVersion.ts` | — | 26 / 5 |

- **Notes de version** : `breaking: true`. Remplacer les cocktails ou les bouteilles d’une carte, trier toutes ses bouteilles ou toutes ses sections exige `compositionVersion`, lue avec la carte. Les scripts et clients MCP qui le font doivent être adaptés, et les onglets de l’admin rechargés. Migration automatique qui ajoute une colonne, sans perte. Une modification faite ailleurs n’est plus écrasée : l’éditeur montre l’état actuel et propose de refaire le geste.
- **Brouillon pour la section « Required actions » de la PR.**

  > `breaking: true`. Pin the image to the minor version you run (`:<major>.<minor>`) until your clients are ready.
  >
  > **Before upgrading**
  >
  > 1. Back up the instance.
  > 2. List the scripts, API clients and MCP agents that send `cocktails` or `bottles` to `PUT /api/menus/{id}` (`update_menu`), or call `POST /api/menu-bottles/menu/{menuId}/reorder` or `POST /api/menu-sections/menu/{menuId}/sections/reorder`, including through Code Mode.
  > 3. Prepare them to read `GET /api/menus/{id}` (`get_menu`), change the list it returns, and send `compositionVersion` from that same answer in the body. On a 409 with `details.reason` set to `compositionVersionStale`, they must read the menu again and redo their change on the new list. They must never send the old list with a newer version.
  >
  > Clients that only change other menu fields, one section or specific bottles need no change.
  >
  > **After upgrading**
  >
  > 1. Reload every open admin tab. An older tab gets a 400 that asks for it when it saves cocktails or an order.
  > 2. Reconnect MCP clients so they read the new tool schemas.
  > 3. Deploy the adapted clients. Until then their requests get a 400 with `details.reason` set to `compositionVersionMissing`, and nothing is saved.
  >
  > The migration adds one column and runs at startup. To go back, follow the usual rollback with the copy made before the migration.
