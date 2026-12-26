---
id: E-121
title: "Vérifier l’affichage d’un nom sans espace dans les avis et champs de l’import de recettes"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: []
touches: [frontend/src/components/import/MatchStatus.tsx, frontend/src/components/import/ImportEntityRow.tsx, frontend/src/components/import/ImportCreateFields.tsx, frontend/src/components/import/ImportEntityRow.test.tsx]
sources: []
branch:
pr:
---

## Contexte

Hypothèse relevée à la lecture du code pendant la relecture intermédiaire d’[E-101](E-101-bottle-import-long-names.md). E-101 limite ses changements à l’import de bouteilles et ne modifie ni `MatchStatus.tsx` ni l’import de recettes.

## Problème constaté

**Hypothèse lue dans le code, non mesurée ni reproduite dans un navigateur.**

- Dans `ImportEntityRow.tsx` (ligne 82), la carte d’une dépendance porte `overflow-hidden`.
- Son en-tête replie déjà le nom (`min-w-0 wrap-anywhere`, ligne 90), mais deux textes dépliés affichent des noms d’entités sans règle de repli : `<AmbiguousMatches>` (`MatchStatus.tsx`, `<p className="text-xs text-danger">`) et les messages `hint` / `error` de `Field` dans `ImportCreateFields.tsx` (« Existe déjà sous… », « Correspond à… »).
- À cause d’`overflow-hidden` sur la carte, un nom de 80 caractères sans espace dans ces messages risque d’être coupé horizontalement sans élargir la zone défilante. Le bouton de réutilisation d’une bouteille créée (`reuseBottle` dans `ImportEntityRow.tsx`) affiche aussi le nom et reste à contrôler.

## Ce qu'il faut faire

1. Reproduire et mesurer dans un navigateur (375 × 812 et 1280 × 720, français et anglais) une carte dépliée d’`ImportEntityRow` avec un nom de 80 caractères sans espace dans les états ambigu, création avec doublon/collision et réutilisation de bouteille.
2. Si une coupure ou un dépassement est mesuré, autoriser le repli complet du nom sans troncature ni masquage ; si `MatchStatus.tsx` reçoit la règle partagée, vérifier l’impact sur l’import de bouteilles.
3. Laisser inchangés les cas non reproduits et les cartes aux noms courts.

## Critères d'acceptation

- [ ] À 375 et 1280 px, en français et en anglais, les avis d’ambiguïté, les indices et erreurs de création et les boutons de choix de l’import de recettes affichent en entier un nom de 80 caractères sans espace, sans coupure ni dépassement horizontal.
- [ ] Les cartes aux noms courts gardent leur mise en page.

## Tests à ajouter ou adapter

Mesurer avant et après dans un navigateur. Ajouter un cas de nom long sans espace aux tests adjacents (`ImportEntityRow.test.tsx`) si le défaut est confirmé.

## Points d'attention

- Ne pas modifier le code sur simple hypothèse : commencer par une mesure navigateur sur la base.
- [E-103](E-103-recipe-match-narrow-width.md) touche aussi `ImportEntityRow.tsx` (en-tête et préférence) et `ImportEntityRow.test.tsx`, et [E-104](E-104-settled-row-red-status.md) touche `MatchStatus.tsx`, `ImportEntityRow.tsx` et `ImportEntityRow.test.tsx`. Coordonner l’ordre de ces fiches.
- [E-87](E-87-wizard-step-focus.md) touche l’assistant d’import de recettes.

## Journal

- 2026-12-26 — Créée comme fiche de diagnostic distincte pendant la suite locale d’E-101. Hypothèse fondée uniquement sur la lecture de `MatchStatus.tsx`, `ImportEntityRow.tsx` et `ImportCreateFields.tsx` sur `3481248b` ; aucune sonde navigateur ni mesure effectuée.
