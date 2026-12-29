---
id: E-133
title: "Actualiser les recettes des pénuries après bascule d’un ingrédient"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: [E-117]
touches: [frontend/src/components/admin/ingredients/useIngredientAvailability.ts, frontend/src/pages/admin/IngredientsPage.test.tsx, frontend/src/pages/admin/ShortagesPage.test.tsx]
sources: []
branch:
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
