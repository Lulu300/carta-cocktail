---
id: E-109
title: "Montrer le refus d’enregistrement dans le dialogue actif"
phase: E
lane: frontend
criticite: haute
effort: M
status: todo
owner: agent
depends_on: []
touches: [frontend/src/queries/crud.ts, frontend/src/components/ui/ToastStore.ts, frontend/src/components/admin/useForcedDelete.tsx, frontend/src/components/admin/FormError.tsx, frontend/src/components/admin/bottles/BottleFormModal.tsx, frontend/src/components/admin/categories/CategoryFormModal.tsx, frontend/src/components/admin/categories/CategoryTypesManager.tsx, frontend/src/components/admin/categories/useCategoryTypeForm.ts, frontend/src/components/admin/menus/MenuSectionsManager.tsx, frontend/src/components/admin/menus/useMenuMutation.ts, frontend/src/components/admin/menus/useMenuSections.ts, frontend/src/pages/admin/BottlesPage.tsx, frontend/src/pages/admin/CategoriesPage.tsx, frontend/src/pages/admin/MenusPage.tsx, frontend/src/pages/admin/IngredientsPage.tsx, frontend/src/pages/admin/UnitsPage.tsx, frontend/src/i18n/locales/admin/, e2e/tests/modal-errors.spec.ts, e2e/support/labels.ts]
sources: ["14-audit.md §V2", "14-audit.md §S7"]
branch:
pr:
---

## Contexte

Les dialogues natifs rendent inerte le message global de `useEntityMutation` ou de `useMenuMutation`.

## Problème constaté

Après un 409 simulé sur une carte ou une bouteille, le message disparaît sous le dialogue sur petit écran et reste inaccessible au clavier. Cliquer sur sa croix visible peut fermer le formulaire et perdre la saisie.

## Ce qu'il faut faire

Afficher une alerte traduite dans le dialogue concerné en réutilisant le détail du refus. Examiner aussi catégories, types, sections, ingrédients et unités. Isoler la remontée d’erreur dans l’administration et éviter la double annonce.

## Critères d'acceptation

- [ ] Après refus, saisie et focus restent dans la fenêtre. L’alerte est lisible, exposée à l’accessibilité et persiste assez pour corriger.
- [ ] Acquitter le message ne ferme pas la fenêtre. La correction réussie ou la réouverture efface l’ancienne erreur.
- [ ] Les mutations hors dialogue gardent leur retour et les invalidations sont conservées.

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

- 2026-12-25 — La vérification ciblée effective, la suite standard complète et la vérification finale sur la base actualisée restent à faire après signal du coordinateur.
