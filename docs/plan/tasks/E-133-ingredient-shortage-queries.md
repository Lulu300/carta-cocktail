---
id: E-133
title: "Actualiser les recettes des pénuries après bascule d’un ingrédient"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: [E-117]
touches: [frontend/src/components/admin/ingredients/useIngredientAvailability.ts, frontend/src/pages/admin/IngredientsPage.test.tsx, frontend/src/pages/admin/ShortagesPage.test.tsx, e2e/tests/availability-warnings.spec.ts]
sources: []
branch: fix/E-133-ingredient-shortage-queries
pr: 492
---

## Contexte

La relecture de [E-117](E-117-admin-related-queries.md) a distingué le renommage d’un ingrédient de la modification de sa disponibilité. Ce second parcours reste à reproduire.

## Problème constaté

[useIngredientAvailability.ts](../../../frontend/src/components/admin/ingredients/useIngredientAvailability.ts) périme les ingrédients et les disponibilités lors d’une bascule individuelle, d’une opération collective ou de son annulation. La [route des pénuries](../../../backend/src/routes/shortages.ts) fournit aussi la disponibilité des recettes, calculée sur tous leurs composants. [ShortageCard.tsx](../../../frontend/src/components/admin/shortages/ShortageCard.tsx) lit cette copie pour afficher les recettes impossibles à réaliser.

## Ce qu'il faut faire

Préparer une recette réalisable avec un ingrédient disponible et une catégorie sous le seuil de réapprovisionnement mais encore utilisable. Ouvrir les pénuries puis couper l’ingrédient et y revenir sans attendre. Confirmer l’effet sur le badge et l’ordre des recettes. Si nécessaire, compléter les clés rafraîchies après les écritures concernées.

## Critères d'acceptation

- [x] La bascule individuelle dans chaque sens actualise le badge et l’ordre des recettes concernées dès la visite suivante.
- [x] L’action collective et son annulation montrent la disponibilité correcte. Annuler ne remet que les identifiants effectivement modifiés.
- [x] Un refus laisse le dernier état confirmé. Une panne de lecture ne renvoie aucune écriture.

## Tests à ajouter ou adapter

Utiliser MSW, un client au cache encore frais et une seconde recette témoin. Vérifier les valeurs avant et après action, les requêtes de confirmation, le retour immédiat et une première réponse tardive. Compter les GET lorsque la barre latérale observe les pénuries puis lorsque la clé est inactive. Contrôler l’absence de modification des clés invitées.

## Points d'attention

Garder l’aperçu, la confirmation, les notifications et l’annulation de [E-67](E-67-inventory-gaps.md). Préserver les calculs serveur et les seuils de stock. Ne pas étendre le travail aux imports ou aux changements de nom.

## Journal

- 2026-12-28 — Signalement issu de la relecture de E-117. Déduction à confirmer sur une branche dédiée.
- 2026-12-29 — Sur `3b0ffb58` (tests seuls sur `5966eeb1`), 19 échecs sur 20. Dans les 18 scénarios MSW de bascule, d’action collective et d’annulation dans les deux sens, aucun GET de confirmation au retour après la mutation. La carte Vodka conserve l’ordre et les badges antérieurs. Après retrait du gingembre, le Moscow Mule reste derrière le Cosmopolitan sans badge. Une bouteille reste utilisable sous le seuil de 2,3 bouteilles. Le test de panne échoue faute de bouton « Réessayer ». Le premier test du refus réussit, mais son compteur est lu trop tôt pour exclure une relecture.
- 2026-12-29 — Sur `8819feee`, ajout de `qk.shortages` aux clés actualisées après succès par l’aide de E-117. Dans les scénarios MSW mesurés avec le hook de la barre latérale, un GET de confirmation par action étudiée, y compris si la première réponse est retenue. Après une visite terminée sans observateur restant, aucun GET avant le retour, puis un seul. Après relecture, le Moscow Mule indisponible précède le Cosmopolitan avec son badge. L’aperçu collectif propose 7 et 8, le serveur confirme le 7 seul et l’annulation ne renvoie que le 7. Après un 429, « Réessayer » relit les pénuries sans répéter le PUT.
- 2026-12-29 — Sur `8819feee`, 22 tests ciblés de Pénuries puis 11 d’Ingrédients réussis sous Node 26.15.0. Chaque lancement utilise `--maxWorkers=1`. Le premier crée deux processus Vitest isolés successifs, le filtre excluant alors les tests d’Ingrédients. Paquet formaté avant commit. ESLint et les diagnostics TypeScript ne relèvent aucune erreur sur les deux fichiers modifiés.
- 2026-12-29 — Après relecture de `f9bc593d`, `64d2728b` renforce uniquement les tests. MSW simule un refus générique du PUT par un 409. La route prévoit un 404 si l’ingrédient est absent. Une invalidation ajoutée temporairement après le refus fait échouer le contrôle de fraîcheur avant remontage. Après retrait exact, 21 tests MSW ciblés réussis avec `--maxWorkers=1`. L’entrée de pénuries reste inchangée après le refus, avec un PUT et aucun GET de pénuries après stabilisation.
- 2026-12-29 — Sur `64d2728b`, dans les 18 combinaisons, les quatre entrées invitées inactives conservent leurs données initiales, une seule mise à jour par clé et aucune invalidation finale. Dans les cas d’annulation, l’amorçage de ces entrées et le suivi des GET de pénuries commencent après le premier POST. Des cas distincts couvrent l’action collective initiale. Avec la barre latérale active, chaque action mesurée séparément entraîne un GET de confirmation. Deux GET pour l’enchaînement des deux actions restent une projection. Le trafic réel reste à mesurer.
- 2026-12-29 — Sur `64d2728b`, sans barre latérale, le démontage interrompt le premier GET retenu avant la bascule. Le PUT réussi invalide ensuite la clé inactive sans démarrer de GET. Au retour, un seul nouveau GET alimente la carte Vodka avant la libération de l’ancien gestionnaire MSW. Après cette libération, l’entrée contient toujours les nouvelles données et son compteur reste à une mise à jour. Le test attend la fin des lectures du client sans suivre la fin du gestionnaire abandonné.
- 2026-12-29 — Le retour suit la fin de la mutation. MSW fournit les réponses déjà triées. Le contrôle porte sur l’ordre des deux recettes dans le DOM et le badge de la carte Vodka après relecture. Il ne couvre ni les calculs serveur, ni la première image, ni la navigation pendant l’écriture. Restent la mesure du budget public, les vérifications effectives, la publication et une nouvelle relecture indépendante.
- 2026-12-29 — Sur `4ba701fd`, ajout de [availability-warnings.spec.ts](../../../e2e/tests/availability-warnings.spec.ts) au périmètre pour confronter le badge et l’ordre au calcul du serveur dans le profil `chromium-menus` à 375 px. Le nouveau parcours coupe puis rétablit sa seule menthe. À chaque retour, il contrôle la carte et le même document avant 30 s depuis la navigation initiale. La mesure visuelle attend ensuite la disparition du message ciblé au premier retour. L’action collective et son annulation restent sous MSW pour préserver les autres ingrédients.
- 2026-12-29 — Formatage et contrôle TypeScript du paquet E2E réussis avant le commit `4ba701fd`. Parcours non exécuté. La coordination a relevé 188 requêtes sur `chromium-menus` lors du ciblé de E-90 à `e7677603`. Les 18 à 20 requêtes supplémentaires restent une estimation. Après E-90 et E-132, mesurer le profil isolé avec et sans le parcours. La borne de fraîcheur ne permet pas d’attribuer les GET.
- 2026-12-29 — Fusion locale de la base `2716c807` après E-132. Sur la tête propre `794858eb`, les 23 commandes du ciblé ont réussi. Les 3 229 tests frontend et les deux contrôles Smoke ont réussi, ainsi que les 88 exécutions Playwright, dont quatre exécutions de préparation de session. À 375 px, Apple précède Breeze, puis la coupure de la menthe place Breeze en tête avec l’unique badge « Unavailable ». Une fois la menthe rétablie, Apple revient en tête et aucune recette ne porte de badge. Les deux retours suivent le changement du commutateur dans le même document avant 30 s depuis la navigation initiale. Au premier retour, le contrôle du rendu précède l’attente conditionnelle de disparition du message ciblé, puis la police, le défilement, axe, la largeur et le contraste.
- 2026-12-29 — Sur `794858eb`, le parcours individuel a pris 6,5 s et généré 19 requêtes, dont 5 de préparation et 14 du navigateur. Les journaux montrent un GET initial des pénuries puis un après chaque PUT précédé de son aperçu, tous en 200. La borne temporelle ne démontre ni la cause des GET ni le rendu dès la première image. Le profil `chromium-menus` totalise 207 départs contre 188 pour chacun des deux passages locaux d’E-132, le ciblé (`5b9d738e`) et le complet (`0d8bafd9`). Sur les quatre piles, au moins 135 requêtes de réserve et aucun 429. Le collectif et son annulation restent vérifiés sous MSW. Le ciblé ne mesure pas la couverture ni le budget du chargement public.
- 2026-12-29 — PR 492. Après intégration de `c52d5a8a`, les 23 commandes du ciblé ont réussi sur `b57c2e7c`, avec 3 241 tests frontend, deux contrôles Smoke et 88 exécutions Playwright dont quatre exécutions de préparation de session. Le parcours individuel à 375 px confirme les deux changements de badge et d’ordre dans le même document avant 30 s. Il totalise 19 requêtes, dont 5 de préparation et 14 du navigateur. Les trois GET de pénuries ont répondu 200. La durée seule ne permet pas d’en attribuer la cause. Sur 207 départs dans `chromium-menus`, deux sont restés sans réponse dans le parcours distinct de publication de menu. En comptant tous les départs, les quatre piles gardent au moins 134 requêtes de réserve et aucun 429. Le collectif et son annulation restent couverts sous MSW.
