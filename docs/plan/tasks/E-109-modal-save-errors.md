---
id: E-109
title: "Montrer le refus d’enregistrement dans le dialogue actif"
phase: E
lane: frontend
criticite: haute
effort: M
status: done
owner: agent
depends_on: []
touches: [frontend/src/queries/crud.ts, frontend/src/components/ui/ToastStore.ts, frontend/src/components/admin/useForcedDelete.tsx, frontend/src/components/admin/FormError.tsx, frontend/src/components/admin/bottles/BottleFormModal.tsx, frontend/src/components/admin/categories/CategoryFormModal.tsx, frontend/src/components/admin/categories/CategoryTypesManager.tsx, frontend/src/components/admin/categories/useCategoryTypeForm.ts, frontend/src/components/admin/menus/MenuSectionsManager.tsx, frontend/src/components/admin/menus/useMenuMutation.ts, frontend/src/components/admin/menus/useMenuSections.ts, frontend/src/pages/admin/BottlesPage.tsx, frontend/src/pages/admin/CategoriesPage.tsx, frontend/src/pages/admin/MenusPage.tsx, frontend/src/pages/admin/IngredientsPage.tsx, frontend/src/pages/admin/UnitsPage.tsx, frontend/src/i18n/locales/admin/, e2e/tests/modal-errors.spec.ts, e2e/support/labels.ts]
sources: ["14-audit.md §V2", "14-audit.md §S7"]
branch: feature/E-109-modal-save-errors
pr: 429
---

## Contexte

Les dialogues natifs rendent inerte le message global de `useEntityMutation` ou de `useMenuMutation`.

## Problème constaté

Après un 409 simulé sur une carte ou une bouteille, le message disparaît sous le dialogue sur petit écran et reste inaccessible au clavier. Cliquer sur sa croix visible peut fermer le formulaire et perdre la saisie.

## Ce qu'il faut faire

Afficher une alerte traduite dans le dialogue concerné en réutilisant le détail du refus. Examiner aussi catégories, types, sections, ingrédients et unités. Isoler la remontée d’erreur dans l’administration et éviter la double annonce.

## Critères d'acceptation

- [x] Après refus, saisie et focus restent dans la fenêtre. L’alerte est lisible, exposée à l’accessibilité et persiste assez pour corriger.
- [x] Acquitter le message ne ferme pas la fenêtre. La correction réussie ou la réouverture efface l’ancienne erreur.
- [x] Les mutations hors dialogue gardent leur retour et les invalidations sont conservées.

## Tests à ajouter ou adapter

Tester les autres formulaires par composant en français et anglais. Dans Playwright, provoquer un conflit de slug et un refus bouteille, tester clavier, clic et arbre accessible à 320 × 568, 375 × 667 et sur grand écran. Rejouer sur les trois moteurs disponibles.

## Points d'attention

Le double de `showModal` ne reproduit pas l’inertie. Ne pas jouer sur le z-index. Éviter tout ajout au chargement invité avant E-108.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V2, S7).
- 2026-12-25 — Phase 1 sur `c73488fc`. Extension de `touches` à `frontend/src/components/ui/ToastStore.ts` pour exporter le formateur existant, sans importer les détails d’administration dans le chargement invité, et à `e2e/support/labels.ts` pour les libellés attendus en français et anglais dans la matrice. Aucun changement de contrat HTTP. Le formulaire utilise sa propre mutation pour afficher le refus et détache son observateur à la fermeture. Une réponse tardive conserve les invalidations sans fermer la saisie suivante. Après confirmation, un refus de suppression de type apparaît dans le gestionnaire qui reste ouvert. Les suppressions de page, le renommage en ligne et le tri des sections conservent leurs notifications.

- 2026-12-25 — Mesures locales avec Node 26.15.0 avant et après correction. Le premier chargement invité passe de 137 766 à 137 807 octets gzip (niveau 9, 8 fichiers JS, marge de 2 193 octets sur 140 000). Le précache garde 22 entrées sans code d’administration. Les contrôles de budget et de syntaxe CSS passent. Le tableau donne le nombre de lignes et le score maximal par fonction selon la règle TypeScript de `scripts/quality/inspect.mjs`. Aucun nouveau score supérieur à 10. Les pages et gestionnaires longs gardent leurs tableaux, champs et actions. Seule la présentation commune du refus est extraite pour éviter sept variantes du traitement du focus et de la fermeture.

| Fichier | Lignes avant → après | Complexité maximale avant → après |
| --- | ---: | ---: |
| `crud.ts` | 139 → 161 | 3 → 4 |
| `ToastStore.ts` | 146 → 146 | 4 → 4 |
| `FormError.tsx` | 0 → 57 | — → 4 |
| `BottleFormModal.tsx` | 212 → 218 | 5 → 5 |
| `CategoryFormModal.tsx` | 149 → 151 | 5 → 5 |
| `CategoryTypesManager.tsx` | 148 → 150 | 4 → 4 |
| `useCategoryTypeForm.ts` | 96 → 103 | 3 → 4 |
| `MenuSectionsManager.tsx` | 203 → 205 | 4 → 4 |
| `useMenuMutation.ts` | 163 → 164 | 3 → 3 |
| `useMenuSections.ts` | 73 → 74 | 2 → 2 |
| `BottlesPage.tsx` | 212 → 213 | 5 → 5 |
| `CategoriesPage.tsx` | 218 → 219 | 3 → 3 |
| `IngredientsPage.tsx` | 320 → 323 | 7 → 7 |
| `MenusPage.tsx` | 299 → 301 | 4 → 4 |
| `UnitsPage.tsx` | 322 → 325 | 7 → 7 |
| `labels.ts` | 123 → 135 | 2 → 2 |
| `modal-errors.spec.ts` | 0 → 118 | — → 2 |

- 2026-12-25 — Hors Docker, 243 tests ciblés réussis dans 9 fichiers puis 2 403 tests frontend dans 162 fichiers. Couverture de 99,62 % des lignes, 96 % des branches, 98,64 % des fonctions et 99,16 % des instructions. Estimation locale de 30/30 lignes modifiées couvertes via `delta-coverage-lib.mjs` sur le diff de travail incluant le nouveau composant. Le contrôle officiel sur commit reste à faire. Les 126 tests Node sélectionnés (plan, guides, simulation des tickets, dépendances, budget, CSS et couverture différentielle), le typage et le formatage frontend et E2E, le lint, l’audit des dépendances de production et le build frontend passent. L’aperçu `verify.mjs E-109 --targeted --dry-run --frontend-workers 3` ne signale hors périmètre que les tests adjacents. Aucun moteur Docker ni navigateur sollicité. Restent la vérification ciblée effective, les parcours isolés et la vérification complète sur le commit final.
- 2026-12-25 — Sur la base `c73488fc`, le profil anglais `chromium-main` seul réussit 18/18. Avec les tests et libellés de `4c319b7d` et le même frontend, les six nouveaux parcours échouent tous à la recherche de l’alerte dans le dialogue natif, après les vrais refus 409 de carte et 400 de bouteille. Le texte est présent une fois dans la page mais absent des six arbres de dialogue. Les captures montrent le message masqué sur petit écran. Avec le même arbre E2E et le frontend de `cc567ee8`, le profil réussit 24/24. La matrice française isolée réussit 15/15 sur chacun des trois moteurs. Chaque pile corrigée exécute bien les deux scénarios à 320 × 568, 375 × 667 et 1 280 × 900. Une alerte traduite, son bouton visible, le brouillon, le focus, l’acquittement par Entrée ou clic, la correction (201), Échap et la réouverture côté bouteille, les dimensions et axe sont vérifiés. À 320 et 375 px, Firefox donne le focus à la croix et répond à Entrée mais le contour de focus de la croix n’apparaît pas sur les captures du conflit de carte. L’arbre ne prouve pas la restitution vocale et WebKit récent ne couvre pas Safari 16.
- 2026-12-25 — Six piles successives, aucune relance, aucun 429. Les totaux ci-dessous comptent les requêtes sans réponse. La réserve conservatrice suppose toutes les requêtes dans la même minute. Seul le témoin en échec s’étale sur deux fenêtres, avec 408 et 437 requêtes libres. Le coût par parcours suit l’ordre des trois largeurs. Aucun des six parcours n’a de requête sans réponse.

| Pile | Requêtes dont sans réponse | Réserve sur 600 | Carte | Bouteille | Six parcours |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium anglais initial | 299 dont 2 | 301 | — | — | — |
| Chromium anglais témoin | 355 dont 2 | 245 | 9 / 9 / 9 | 9 / 9 / 9 | 54 |
| Chromium anglais corrigé | 385 dont 0 | 215 | 13 / 13 / 13 | 15 / 15 / 15 | 84 |
| Chromium français | 194 dont 0 | 406 | 13 / 13 / 13 | 15 / 15 / 15 | 84 |
| Firefox français | 190 dont 0 | 410 | 12 / 12 / 13 | 15 / 15 / 15 | 82 |
| WebKit français | 192 dont 0 | 408 | 13 / 13 / 13 | 15 / 15 / 15 | 84 |

- 2026-12-25 — Après intégration de `cdb71509` (#426), le témoin Firefox sur `2751b1e0` avec la sonde de test échoue dans les six cas sur le contour. Après stabilisation, les six croix ont `:focus` mais pas `:focus-visible`, même après Entrée. Le style calculé vaut `none`, sans animation en cours, avec au moins 34 px entre la croix et le bord du dialogue. Le contour commun dépend de `:focus-visible`. Le correctif `1f53393f` applique les mêmes dimensions et la même couleur sur `:focus` uniquement à la croix de `FormError`. Le test attend les transitions sans délai fixe et contrôle la place disponible, le style du contour et le retour du focus.
- 2026-12-25 — Sur `1f53393f`, anglais Chromium 24/24 et français Firefox, Chromium et WebKit 15/15 chacun. Les 24 refus initiaux des deux parcours aux trois tailles montrent un contour continu de 52 × 52 px autour de la cible de 44 px, trait de 2 px et décalage de 2 px, couleur `#d4a955` sur `#201a15` (contraste de 7,87 pour 1). Après Entrée, le contour est visible sur Enregistrer. Après clic, Enregistrer reprend le focus sans contour clavier. Les coûts des six parcours sur les quatre piles corrigées restent identiques au tableau précédent, sans requête sans réponse dans ces six cas. Le profil anglais totalise 386 requêtes dont 3 sans réponse, soit 214 libres. En français, Firefox utilise 190 requêtes (410 libres), Chromium 194 (406 libres) et WebKit 192 (408 libres). Le témoin Firefox a utilisé 193 requêtes (407 libres), dont 84 pour les six cas. Aucun 429.
- 2026-12-25 — Les 2 403 tests frontend passent encore, avec la même couverture globale et 100 % des quatre indicateurs pour `FormError`. Formatage, typage, lint frontend, build et contrôles CSS et JS passent. Le chargement invité passe de 137 807 à 137 794 octets gzip, marge de 2 206 octets. Le précache garde 22 entrées sans code d’administration. Les tailles de `FormError.tsx` et `modal-errors.spec.ts` passent respectivement de 57 à 59 et de 118 à 156 lignes. Les scores maximaux restent à 4 et 2.
- 2026-12-25 — Deux courses reproduites sur `1f53393f` avec MSW, réponses différées et vrais observateurs TanStack. Les huit mêmes tests échouent sur le témoin et passent sur `612cd6be`. Après confirmation de suppression, Modifier ou Annuler réactivait les actions et faisait perdre le 409. Désormais seul l’enregistrement du brouillon est détaché au changement de formulaire. Le gestionnaire suit son DELETE, annonce un seul refus et conserve le brouillon. Une suppression réussie réinitialise uniquement la saisie du type effectivement supprimé si elle est encore active. Fermer le gestionnaire détache ses retours.
- 2026-12-25 — Sur le témoin, les PUT d’une bouteille arrivaient dans l’ordre 60 %, 30 % mais écrivaient 30 % puis 60 %. Le correctif consulte les mutations en cours de la même ressource et du même identifiant lors de l’envoi et pour l’état occupé du bouton. La fermeture reste possible. À la réouverture, Enregistrer est désactivé avec indicateur de chargement tant que le premier PUT n’a pas répondu. Après 200 ou 409, le brouillon à 30 % reste intact et peut être enregistré. Une autre bouteille, une nouvelle carte et les actions indépendantes restent disponibles. Les sections conservent leur file par carte. Les tests couvrent les invalidations, les retours hors dialogue et les réponses tardives après fermeture. Aucune extension de `touches` nécessaire pour ces corrections et leurs tests adjacents.
- 2026-12-25 — Sur `612cd6be`, 256 tests ciblés dans 9 fichiers puis 2 416 tests frontend dans 162 fichiers passent. Couverture des lignes 99,62 %, branches 96,01 %, fonctions 98,64 %, instructions 99,16 %. Lignes modifiées couvertes 23/23 depuis `1f53393f` et 41/41 depuis `cdb71509`. Le lint frontend, les types et formats frontend et E2E, le build et les contrôles CSS et JS passent. Le chargement invité passe de 137 794 à 137 804 octets gzip, marge de 2 196 octets, huit fichiers JS et précache de 22 entrées sans code d’administration. Les tailles et complexités maximales suivantes comparent ce correctif à `1f53393f`.

| Fichier | Lignes avant → après | Complexité maximale avant → après |
| --- | ---: | ---: |
| `crud.ts` | 161 → 174 | 4 → 4 |
| `FormError.tsx` | 59 → 68 | 4 → 4 |
| `BottleFormModal.tsx` | 218 → 218 | 5 → 5 |
| `CategoryFormModal.tsx` | 151 → 151 | 5 → 5 |
| `CategoryTypesManager.tsx` | 150 → 151 | 4 → 4 |
| `useCategoryTypeForm.ts` | 103 → 119 | 4 → 5 |
| `MenuSectionsManager.tsx` | 205 → 205 | 4 → 4 |
| `BottlesPage.tsx` | 213 → 214 | 5 → 5 |
| `CategoriesPage.tsx` | 219 → 220 | 3 → 3 |
| `IngredientsPage.tsx` | 323 → 324 | 7 → 7 |
| `MenusPage.tsx` | 301 → 302 | 4 → 4 |
| `UnitsPage.tsx` | 325 → 326 | 7 → 7 |

- 2026-12-25 — Sur `612cd6be`, trois cas avec le client TanStack et MSW montrent que le focus retombe sur `body` après acquittement par Entrée. Le PUT de SPIRIT reste verrouillé par ressource et identifiant dans le client, même après fermeture et réouverture. Le DELETE de GARNISH est suivi uniquement dans l’instance du gestionnaire qui l’a lancé, y compris si l’on revient sur SPIRIT pendant l’attente. Son 409 peut donc être acquitté alors qu’Enregistrer est encore désactivé.
- 2026-12-25 — Sur `895b20d4`, le focus revient à Enregistrer si disponible. Sinon le gestionnaire vise la couleur sélectionnée, ou la première couleur si la valeur stockée est hors palette, sans activer le bouton. Les trois tests passent avec un premier PUT libéré en 200 ou 409. Ils vérifient le maintien du verrou, de la saisie et du focus, la correction envoyée avec la bonne couleur et la traduction, puis le focus sur le champ de nom du formulaire d’ajout. Aucun élargissement de `touches`.
- 2026-12-25 — 259 tests ciblés et 2 419 tests frontend passent. Couverture des lignes 99,62 %, branches 96,02 %, fonctions 98,64 %, instructions 99,16 %. Lignes modifiées couvertes 4/4 depuis `612cd6be` et 44/44 depuis `cdb71509`. Le lint frontend, les types et formats frontend et E2E, le build et les contrôles CSS et JS passent. Le chargement invité passe de 137 804 à 137 813 octets gzip, marge de 2 187 octets. Huit fichiers JS et précache de 22 entrées sans code d’administration. `FormError.tsx` passe de 68 à 73 lignes (score maximal 4 inchangé), `CategoryTypesManager.tsx` de 151 à 163 lignes (4 à 6), `CategoriesPage.test.tsx` de 1 358 à 1 439 lignes (5 inchangé).
- 2026-12-25 — Les mesures natives et le témoin Firefox ci-dessus restent des preuves historiques. Aucun navigateur ni moteur Docker utilisé pour ces corrections locales. Les parcours natifs, la vérification ciblée effective, la suite standard complète et la vérification finale restent à actualiser sur la nouvelle base après signal du coordinateur.

- 2026-12-25 — Après intégration de `684c9ac6` (#427), les arbres frontend et E2E de `1405f3d9` sont identiques à ceux de `895b20d4`. Quatre piles neuves, une par sélection. À 320 × 568, 375 × 667 et 1 280 × 900, les six parcours sélectionnés dans chacune obtiennent le conflit de carte (409) ou les trois refus bouteille (400) avec la vraie API, puis 201. Le dialogue natif expose une seule alerte et une croix nommée. La saisie persiste, Entrée ou le clic acquitte sans fermer, Enregistrer reprend le focus, Échap puis la réouverture effacent le refus bouteille. Les contrôles axe et de dimensions passent. Les 24 captures après stabilisation donnent un contour de 52 × 52 px sur les croix, trait et décalage de 2 px, sans rognage, avec au moins 34 px entre cible et bord du dialogue. Aucun 429 ni requête sans réponse. Réserves sur la totalité de chaque pile, coûts dans l’ordre des trois largeurs.

| Sélection | Tests | Requêtes | Libres sur 600 | Carte | Bouteille | Six parcours |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chromium anglais | 24/24 | 387 | 213 | 13 / 13 / 13 | 15 / 15 / 15 | 84 |
| Firefox français | 15/15 | 190 | 410 | 12 / 12 / 13 | 15 / 15 / 15 | 82 |
| Chromium français | 15/15 | 194 | 406 | 13 / 13 / 13 | 15 / 15 / 15 | 84 |
| WebKit français | 15/15 | 192 | 408 | 13 / 13 / 13 | 15 / 15 / 15 | 84 |

- 2026-12-25 — La sonde Chromium séparée à 320 × 568 utilise le vrai dialogue, avec des réponses de types contrôlées dans le navigateur. Sur `1405f3d9`, la première observation s’arrête sur une largeur de page de 331 px. Le diagnostic mesure le dépassement du bouton d’ajout dès avant ouverture et des lignes de types larges de 326 px dans un dialogue de 286 px. Après la demande de suppression, le défilement horizontal de 40 px coupe le début du formulaire et de l’alerte. Les actions de la page ouvrant les dialogues et les lignes du gestionnaire peuvent désormais revenir à la ligne. Test permanent à 320 px avec la vraie API et le conflit de création du type SPIRIT déjà fourni (409, saisie intacte et retour sur Créer). Aucune extension de `touches`.
- 2026-12-25 — Après correction, la page tient sur 320 px et le dialogue sur 286 px sans décalage. Dans la sonde, la pastille sélectionnée mesure 35,2 px. Chromium donne un ratio d’intersection de 0,99999982 malgré un contour entier. La sonde vérifie donc après stabilisation les quatre marges par rapport à la fenêtre et au dialogue, toutes supérieures à 109 px pour 4,4 px de contour et décalage cumulés. Aucun changement de seuil des parcours du projet. Après le 409 simulé du DELETE de GARNISH, Entrée ramène le focus sur Rouge sans activation. Le PUT antérieur de SPIRIT maintient Enregistrer indisponible malgré la réouverture. Son 409 libère le bouton sans erreur périmée ni perte de saisie. La correction envoie la couleur et la traduction attendues puis le champ de nom reprend le focus à l’ajout. La sonde, retirée avant validation, ne prouve pas l’ordre réel des écritures serveur.
- 2026-12-25 — Piles des sondes distinctes, dans l’ordre du diagnostic ci-dessus, 391 requêtes dont 2 sans réponse, 390 dont 0, 402 dont 2 et 401 dont 0. Réserves de 209, 210, 198 et 199, aucun 429. Les trois échecs concernent la sonde temporaire. Dernière pile 26/26, dont 8 requêtes pour la sonde et 8 pour le nouveau test du conflit de type. `modal-errors.spec.ts` passe de 156 à 171 lignes, score 2 inchangé. Tailles et scores de la page et du gestionnaire inchangés. Le chargement invité passe à 137 806 octets gzip, marge de 2 194 octets, huit fichiers JS et précache de 22 entrées sans code d’administration.

- 2026-12-25 — Sur `47968f78` après mise en page corrigée, quatre sélections isolées à nouveau, sans sonde temporaire. Profil anglais 25/25 et matrice française 15/15 par moteur. Les deux dialogues aux trois tailles passent dans chaque pile avec l’API réelle, la même alerte unique, les contours entiers après stabilisation, la saisie, le focus et la correction. Les mesures sur les captures tiennent compte de la résolution doublée de WebKit. Aucun 429 ni requête sans réponse. Nouveau test de type à 8 requêtes en anglais.

| Sélection finale | Requêtes | Libres sur 600 | Carte | Bouteille | Six parcours |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium anglais | 393 | 207 | 13 / 13 / 13 | 15 / 15 / 15 | 84 |
| Firefox français | 191 | 409 | 13 / 12 / 13 | 15 / 15 / 15 | 83 |
| Chromium français | 194 | 406 | 13 / 13 / 13 | 15 / 15 / 15 | 84 |
| WebKit français | 192 | 408 | 13 / 13 / 13 | 15 / 15 / 15 | 84 |

- 2026-12-25 — Vérification ciblée de `47968f78` sur `684c9ac6` réussie, 23 commandes, arbre propre, 2 419 tests frontend, Smoke avec contrôle de l’UID personnalisé et profils principal 25/25, public 14/14 et mobile 14/14. Totaux 391, 199 et 200, dont respectivement 4, 0 et 0 sans réponse. Réserves 209, 401 et 400, aucun 429. Les huit chemins signalés hors liste sont les tests associés des bouteilles, catégories, ingrédients, cartes, sections, unités et mutations. Aucun ajout hors de ce périmètre. PR #429 ouverte vers `develop`, label `fix`. Aucun changement de contrat, de migration ni d’action de mise à niveau. La vérification complète du dernier commit et la nouvelle relecture indépendante sont à reporter dans la PR.
