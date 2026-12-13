---
id: E-75
title: "Restaurer la recherche au retour sur la carte"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-73]
touches: [frontend/src/pages/public/MenuPublicPage.tsx, frontend/src/pages/public/useScrollRestoration.ts, frontend/src/pages/public/useMenuFilter.ts, frontend/src/pages/public/CocktailPublicPage.tsx, e2e/tests/search.public.spec.ts]
sources: ["13-produit.md §Une recherche se perd"]
branch:
pr:
---

## Contexte

La position verticale est déjà mémorisée par entrée d’historique.

## Problème constaté

Après avoir recherché pamplemousse, ouvert une recette puis utilisé le lien de retour, le champ est vide et les recettes écartées réapparaissent.

## Ce qu'il faut faire

Conserver le terme pour cette carte et cette entrée, rétablir les résultats avant la position verticale et respecter un effacement volontaire.

## Critères d'acceptation

- [ ] Le lien de la fiche et le retour du navigateur restituent la recherche, le compteur et la position.
- [ ] Un autre menu ou un lien direct démarre sans le filtre précédent.

## Tests à ajouter ou adapter

Prolonger le parcours avec « creme brulee », deux retours différents, changement de carte, effacement et navigation mobile. Couvrir le stockage indisponible.

## Points d'attention

Ne pas imposer de compte aux invités ni exposer leur recherche dans une URL partagée.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
