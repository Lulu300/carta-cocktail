---
id: E-90
title: "Imprimer les titres des cartes de pénurie"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: []
touches: [frontend/src/index.css, frontend/src/components/admin/shortages/ShortageCard.tsx, e2e/tests/]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [E-84](E-84-shortage-section-landmarks.md) (PR #395), au contrôle d'impression de `/admin/shortages`. Chaque carte de pénurie place le nom de sa catégorie et le badge de son type dans un élément `header`.

E-84 ne modifie aucun CSS. Le défaut est donc traité à part.

## Problème constaté

Quand le panneau « Liste des courses » est fermé, la page imprimée ne montre ni les noms des catégories ni leurs types. Les quantités, les bouteilles et les cocktails restent imprimés, sans qu'on sache à quelle catégorie ils appartiennent.

### Observé dans le navigateur

- Sur `develop` au commit `cf3b8b46` et sur la branche E-84 au commit `217b8ad7`, avec les mêmes résultats.
- Deux builds de production, API simulée, quatre cartes, Chromium de Playwright sans interface, à 375 et 1024 px, en anglais et en français.
- En média `print`, aucun des quatre titres de carte n'est visible et le texte du PDF ne les contient pas.
- Panneau ouvert, seule la liste des courses (ou le message d'attente) est imprimée : ce cas n'est pas touché.

### Déduit de la lecture du code

La règle d'impression de `frontend/src/index.css` (lignes 212 à 215) masque tout `header` et tout `nav`. Elle vise l'habillage de l'application lors de l'impression d'une fiche recette et date du premier commit (`ee14d7c3`). Elle atteint aussi le `header` de `ShortageCard`.

Les PDF du contrôle, produits avec les fonds imprimés, gardent le thème sombre de l'administration et le format 15 × 10 cm de la fiche recette. Ce rendu n'a pas été évalué.

## Ce qu'il faut faire

- Garder le nom et le type de chaque catégorie à l'impression de la page des pénuries.
- Limiter la règle à l'habillage de l'application, ou ne plus utiliser `header` dans la carte. Vérifier que l'impression d'une fiche recette ne change pas.

## Critères d'acceptation

- [ ] Panneau fermé, le PDF de `/admin/shortages` contient le nom et le type de chaque catégorie.
- [ ] L'habillage de l'application reste absent de l'impression d'une fiche recette.
- [ ] L'impression de la liste des courses reste inchangée, valide ou non.

## Tests à ajouter ou adapter

Parcours Playwright en média `print` sur la page des pénuries et sur une fiche recette. jsdom n'applique pas les règles d'impression.

## Points d'attention

Seul Chromium a été observé. Aucune impression sur papier n'a été faite.

## Journal

- 2026-12-23 — Créée pendant E-84 (PR #395), identifiant réservé par le coordinateur.
