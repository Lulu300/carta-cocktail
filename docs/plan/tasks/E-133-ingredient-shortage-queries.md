---
id: E-133
title: "Actualiser les recettes des pénuries après bascule d’un ingrédient"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: review
owner: agent
depends_on: [E-117]
touches: [frontend/src/components/admin/ingredients/useIngredientAvailability.ts, frontend/src/pages/admin/IngredientsPage.test.tsx, frontend/src/pages/admin/ShortagesPage.test.tsx]
sources: []
branch: fix/E-133-ingredient-shortage-queries
pr:
---

## Contexte

La relecture de [E-117](E-117-admin-related-queries.md) a distingué le renommage d’un ingrédient de la modification de sa disponibilité. Ce second parcours reste à reproduire.

## Problème constaté

[useIngredientAvailability.ts](../../../frontend/src/components/admin/ingredients/useIngredientAvailability.ts) périme les ingrédients et les disponibilités lors d’une bascule individuelle, d’une opération collective ou de son annulation. La [route des pénuries](../../../backend/src/routes/shortages.ts) fournit aussi la disponibilité des recettes, calculée sur tous leurs composants. [ShortageCard.tsx](../../../frontend/src/components/admin/shortages/ShortageCard.tsx) lit cette copie pour afficher les recettes impossibles à réaliser.

## Ce qu'il faut faire

Préparer une recette réalisable avec un ingrédient disponible et une catégorie sous le seuil de réapprovisionnement mais encore utilisable. Ouvrir les pénuries puis couper l’ingrédient et y revenir sans attendre. Confirmer l’effet sur le badge et l’ordre des recettes. Si nécessaire, compléter les clés rafraîchies après les écritures concernées.

## Critères d'acceptation

- [ ] La bascule individuelle dans chaque sens actualise le badge et l’ordre des recettes concernées dès la visite suivante.
- [ ] L’action collective et son annulation montrent la disponibilité correcte. Annuler ne remet que les identifiants effectivement modifiés.
- [ ] Un refus laisse le dernier état confirmé. Une panne de lecture ne renvoie aucune écriture.

## Tests à ajouter ou adapter

Utiliser MSW, un client au cache encore frais et une seconde recette témoin. Vérifier les valeurs avant et après action, les requêtes de confirmation, le retour immédiat et une première réponse tardive. Compter les GET lorsque la barre latérale observe les pénuries puis lorsque la clé est inactive. Contrôler l’absence de modification des clés invitées.

## Points d'attention

Garder l’aperçu, la confirmation, les notifications et l’annulation de [E-67](E-67-inventory-gaps.md). Préserver les calculs serveur et les seuils de stock. Ne pas étendre le travail aux imports ou aux changements de nom.

## Journal

- 2026-12-28 — Signalement issu de la relecture de E-117. Déduction à confirmer sur une branche dédiée.
- 2026-12-29 — Sur `3b0ffb58` (tests seuls sur `5966eeb1`), 19 échecs sur 20. Dans les 18 scénarios MSW de bascule, d’action collective et d’annulation dans les deux sens, aucun GET de confirmation au retour après la mutation. La carte Vodka conserve l’ordre et les badges antérieurs. Après retrait du gingembre, le Moscow Mule reste derrière le Cosmopolitan sans badge. Une bouteille reste utilisable sous le seuil de 2,3 bouteilles. Le test de panne échoue faute de bouton « Réessayer ». Le premier test du refus réussit, mais son compteur est lu trop tôt pour exclure une relecture.
- 2026-12-29 — Sur `8819feee`, ajout de `qk.shortages` aux clés actualisées après succès par l’aide de E-117. Dans les scénarios MSW mesurés avec le hook de la barre latérale, un GET de confirmation par action étudiée, y compris si la première réponse est retenue. Après une visite terminée sans observateur restant, aucun GET avant le retour, puis un seul. Après relecture, le Moscow Mule indisponible précède le Cosmopolitan avec son badge. L’aperçu collectif propose 7 et 8, le serveur confirme le 7 seul et l’annulation ne renvoie que le 7. Après un 429, « Réessayer » relit les pénuries sans répéter le PUT.
- 2026-12-29 — Sur `8819feee`, 22 tests ciblés de Pénuries puis 11 d’Ingrédients réussis sous Node 26.15.0. Chaque lancement utilise `--maxWorkers=1`. Le premier crée deux processus Vitest isolés successifs, le filtre excluant alors les tests d’Ingrédients. Paquet formaté avant commit. ESLint et les diagnostics TypeScript ne relèvent aucune erreur sur les deux fichiers modifiés.
- 2026-12-29 — Après relecture de `f9bc593d`, `64d2728b` renforce uniquement les tests. Un témoin local temporaire sur ce commit invalide les pénuries après le PUT refusé et fait échouer le contrôle de fraîcheur avant remontage. Après retrait exact, 21 tests MSW ciblés réussis avec `--maxWorkers=1`. Le refus laisse le cache inchangé, avec un PUT et aucun GET de pénuries après stabilisation. Dans les 18 scénarios, les quatre clés invitées conservent leurs données initiales, une seule mise à jour par clé et aucune invalidation finale.
- 2026-12-29 — Sur `64d2728b`, sans barre latérale, le démontage interrompt le premier GET retenu avant la bascule. Le PUT réussi invalide ensuite la clé inactive sans démarrer de GET. Un GET au retour, une seule mise à jour du cache après libération de l’ancienne réponse. Le contrôle porte sur l’ordre et le badge dans la carte Vodka après relecture, sans garantie sur la première image. Restent la mesure du budget public, les vérifications effectives, la publication et une nouvelle relecture indépendante.
