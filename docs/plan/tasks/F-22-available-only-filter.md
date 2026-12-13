---
id: F-22
title: "Filtrer les cocktails disponibles sans perdre la recherche"
phase: F
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-75, C-70, C-71]
touches: [frontend/src/pages/public/MenuPublicPage.tsx, frontend/src/pages/public/useMenuFilter.ts, frontend/src/pages/public/MenuSearchBar.tsx, frontend/src/i18n/locales/public/, e2e/tests/search.public.spec.ts]
sources: ["13-produit.md §1 · Afficher"]
branch:
pr:
---

## Contexte

Un invité veut trouver rapidement les recettes que le bar peut proposer.

## Problème constaté

La recherche textuelle ne permet pas de limiter la liste aux cocktails disponibles.

## Ce qu'il faut faire

Ajouter près de la recherche un filtre facultatif fondé sur le champ public available. Réutiliser la conservation du filtre au retour d’une recette et l’état vide existant.

## Critères d'acceptation

- [ ] Sur six recettes dont deux indisponibles, le filtre en affiche quatre, dans le bon ordre et sans section vide.
- [ ] La recherche se combine au filtre. On peut tout réinitialiser au clavier, y compris à 375 px.
- [ ] Une recette indisponible reste consultable par lien.

## Tests à ajouter ou adapter

Tester les combinaisons par section, le compteur à zéro, les deux modes d’affichage, le retour arrière et la navigation mobile en français et anglais.

## Points d'attention

La carte complète reste le réglage initial. Aucune charge de données d’inventaire et aucune modification des cartes de bouteilles.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
