---
id: F-23
title: "Multiplier et imprimer les quantités pour une tournée"
phase: F
lane: frontend
criticite: moyenne
effort: M
status: in-progress
owner: agent
depends_on: [E-77, C-70, C-71]
touches: [frontend/src/pages/public/CocktailPublicPage.tsx, frontend/src/pages/public/GlassCountField.tsx, frontend/src/components/ui/UnitConverter.tsx, frontend/src/utils/unitConverter.ts, frontend/src/i18n/locales/public/, e2e/tests/units.public.spec.ts, e2e/tests/public-layout.spec.ts, e2e/tests/offline.public.spec.ts]
sources: ["13-produit.md §2 · Préparer"]
branch: feature/F-23-scale-recipe
pr:
---

## Contexte

Une personne souhaite préparer plusieurs verres de la même recette sans recopier les mesures.

## Problème constaté

Le calcul mental devient délicat avec les fractions et les conversions.

## Ce qu'il faut faire

Ajouter un sélecteur positif de nombre de verres, initialement à un. Multiplier avant de convertir et d’arrondir. Imprimer le nombre de verres et les mesures choisies.

## Critères d'acceptation

- [ ] Quatre fois 2 cl donnent 8 cl ou 80 ml. Un demi-citron devient deux citrons.
- [ ] Revenir à un verre restitue les quantités initiales. Une unité déjà choisie suit le multiplicateur.
- [ ] Les étapes libres restent inchangées avec un rappel. Stock, recette et export JSON restent intacts.

## Tests à ajouter ou adapter

Tester les fractions, les entrées invalides, une conversion avant et après le changement et l’impression. Vérifier les décimales françaises et le chargement hors ligne.

## Points d'attention

Ne pas déduire le stock. Préserver le budget de la carte publique en contrôlant le chargement du composant.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-22 — **Choix.** Un champ « Nombre de verres », de 1 à 999, suit le titre des ingrédients. Le nombre vit dans la page : il revient à un sur une autre recette et n’est ni envoyé ni enregistré. Une saisie vide, nulle, négative, décimale ou trop grande est signalée. Les quantités gardent alors le dernier nombre valide, qui revient dans le champ à sa sortie.
- 2026-12-22 — **Calcul.** La quantité de la recette est multipliée, puis convertie, puis arrondie. Un tiers est souvent enregistré 0,33 et affiché « ⅓ ». Pour une unité écrite par son nom ou une pièce, la fraction affichée est multipliée, sinon trois fois « ⅓ » donnerait 0,99. Les mesures abrégées et toutes les conversions partent de la valeur enregistrée : trois fois 0,33 tasse affiche « 1 tasse » mais 247,5 ml.
- 2026-12-22 — **Rappel.** Il apparaît dès deux verres si la recette a des étapes. Repérer les quantités dans un texte libre manquerait celles écrites en lettres, la phrase dit donc de multiplier celles qui y figurent.
- 2026-12-22 — **Extensions de `touches`.** `GlassCountField.tsx` isole la saisie de la page. Les parcours `public-layout` et `offline` sont complétés, plutôt qu’un nouveau parcours, pour vérifier la largeur à 375 px, l’impression et la conversion hors ligne sans entamer davantage le quota de l’API. Le parcours hors ligne passe au centilitre et ajoute la requête des unités.
- 2026-12-22 — **Phase légère.** 182 tests ciblés réussis. Arrondir avant de multiplier fait échouer les deux tests prévus. Poids estimé sans build à 0,56 ko gzip, à mesurer : la marge connue avant E-83 est de 0,78 ko. Restent le build et le budget, les parcours Playwright, le rendu des deux thèmes, l’impression A4 et la vérification complète.
