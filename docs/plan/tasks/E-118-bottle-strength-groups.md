---
id: E-118
title: "Afficher les degrés nuls et grouper les bouteilles de façon cohérente"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-108]
touches: [frontend/src/components/admin/bottles/BottleRow.tsx, frontend/src/components/admin/bottles/BottleGroupRow.tsx, frontend/src/pages/public/BottleGroupRow.tsx, frontend/src/pages/public/useMenuFilter.ts, frontend/src/utils/bottleGrouping.ts]
sources: ["14-audit.md §V9", "14-audit.md §S8"]
branch:
pr:
---

## Contexte

Les listes du stock et de la carte regroupent les bouteilles par produit et degré.

## Problème constaté

Dans le stock, zéro est traité comme une valeur absente. La carte peut montrer un séparateur seul. Les deux calculs de clé pourraient diverger.

## Ce qu'il faut faire

Réutiliser `bottleGroupKey` pour les mêmes critères de produit tout en conservant la séparation propre aux sections. Tester explicitement l’absence du degré et construire les séparateurs à partir des informations présentes.

## Critères d'acceptation

- [ ] Zéro est visible sur les lignes et les groupes. Une valeur inconnue ne donne ni faux zéro ni puce isolée.
- [ ] Une même sélection donne les mêmes groupes de produits dans les deux vues, sans mélanger les sections.

## Tests à ajouter ou adapter

Comparer zéro, valeur absente, valeur positive, casse, capacité et catégorie différentes. Tester invité et aperçu administrateur, puis contrôler le poids public.

## Points d'attention

Ne pas changer l’identité métier ni divulguer davantage d’informations aux invités. Coordonner avec E-96.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V9, S8).
