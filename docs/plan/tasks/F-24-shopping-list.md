---
id: F-24
title: "Emporter la liste des courses depuis les pénuries"
phase: F
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-74, C-70, C-71]
touches: [frontend/src/components/admin/shortages/, frontend/src/pages/admin/ShortagesPage.tsx, frontend/src/i18n/locales/admin/]
sources: ["13-produit.md §3 · Emporter"]
branch:
pr:
---

## Contexte

L’administrateur dispose déjà du stock souhaité par catégorie et des équivalents de bouteilles restants.

## Problème constaté

Il doit recopier les pénuries et convertir les écarts en achats avant de partir.

## Ce qu'il faut faire

Créer une liste sélectionnable par catégorie avec quantité entière suggérée pour atteindre la cible, ajustement manuel, copie et impression. Réutiliser le calcul corrigé.

## Critères d'acceptation

- [ ] Une catégorie apparaît une seule fois même si plusieurs cocktails en dépendent. Les alertes désactivées sont exclues.
- [ ] Aucun emplacement ni aucune note privée ne sont copiés. Le stock ne change pas.
- [ ] L’impression reste possible si le presse-papiers est indisponible.

## Tests à ajouter ou adapter

Tester l’arrondi au nombre entier supérieur, des capacités différentes, la désélection, le refus du presse-papiers et le contenu du document imprimé.

## Points d'attention

Expliquer les équivalents de bouteilles. L’achat effectif est enregistré séparément.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
