---
id: E-118
title: "Afficher les degrés nuls et grouper les bouteilles de façon cohérente"
phase: E
lane: frontend
criticite: basse
effort: S
status: review
owner: agent
depends_on: [E-108]
touches: [frontend/src/components/admin/bottles/BottleRow.tsx, frontend/src/components/admin/bottles/BottleGroupRow.tsx, frontend/src/pages/public/BottleGroupRow.tsx, frontend/src/pages/public/useMenuFilter.ts, frontend/src/utils/bottleGrouping.ts, frontend/src/utils/bottleGroupKey.ts, docs/plan/tasks/E-127-location-button-accessible-name.md]
sources: ["14-audit.md §V9", "14-audit.md §S8"]
branch: feature/E-118-bottle-strength-groups
pr:
---

## Contexte

Les listes du stock et de la carte regroupent les bouteilles par produit et degré.

## Problème constaté

Dans le stock, zéro est traité comme une valeur absente. La carte peut montrer un séparateur seul. Les deux calculs de clé pourraient diverger.

## Ce qu'il faut faire

Réutiliser `bottleGroupKey` pour les mêmes critères de produit tout en conservant la séparation propre aux sections. Tester explicitement l’absence du degré et construire les séparateurs à partir des informations présentes.

## Critères d'acceptation

- [x] Zéro est visible sur les lignes et les groupes. Une valeur inconnue ne donne ni faux zéro ni puce isolée.
- [x] Une même sélection donne les mêmes groupes de produits dans les deux vues, sans mélanger les sections.

## Tests à ajouter ou adapter

Comparer zéro, valeur absente, valeur positive, casse, capacité et catégorie différentes. Tester invité et aperçu administrateur, puis contrôler le poids public.

## Points d'attention

Ne pas changer l’identité métier ni divulguer davantage d’informations aux invités. Coordonner avec E-96.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V9, S8).
- 2026-12-27 — Sur la base `2e79fb27`, Chromium avec API simulée et deux tests de régression ont reproduit le tiret pour 0 % dans le stock et « • 700 ml » en aperçu sans degré. Le stock distingue désormais zéro de `null`. La puce sépare uniquement deux valeurs visibles. La carte applique la clé du stock après filtrage, dans chaque bloc. Les tests couvrent aussi la casse, la capacité, la catégorie, l’ordre, les emplacements et les limites de visibilité des invités. La mise en page reste à E-96.
- 2026-12-27 — Extension autorisée à `frontend/src/utils/bottleGroupKey.ts`. Importer la clé depuis `bottleGrouping.ts` chargeait aussi le regroupement du stock dès l’ouverture de la carte (140 075 octets JS gzip niveau 9, contre 139 976 sur la base et un budget de 140 000). La clé et son type sont isolés, avec réexportation pour les appels existants. Mesure locale avec sourcemaps cachées après extraction, 139 974 octets JS, 13 670 octets CSS gzip inchangés et 20 fichiers en précache. Les sourcemaps placent `bottleGrouping.ts` dans le module différé de la page du stock.
- 2026-12-27 — Ajout de la fiche [E-127](E-127-location-button-accessible-name.md) au périmètre documentaire pour suivre séparément l’alerte axe préexistante sur le nom accessible du bouton des emplacements. Sa correction et ses tests restent à E-127.
