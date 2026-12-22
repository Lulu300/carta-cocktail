---
id: F-22
title: "Filtrer les cocktails disponibles sans perdre la recherche"
phase: F
lane: frontend
criticite: moyenne
effort: M
status: in-progress
owner: agent
depends_on: [E-75, C-70, C-71]
touches: [frontend/src/pages/public/MenuPublicPage.tsx, frontend/src/pages/public/useMenuFilter.ts, frontend/src/pages/public/MenuSearchBar.tsx, frontend/src/pages/public/useScrollRestoration.ts, frontend/src/i18n/locales/public/, e2e/tests/search.public.spec.ts, e2e/tests/guest-french-phone.spec.ts, e2e/support/]
sources: ["13-produit.md §1 · Afficher"]
branch: feature/F-22-available-only-filter
pr: 380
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
- 2026-12-22 · Première phase, sans pile ni navigateur, sur la base `6403a6ec`. Un interrupteur « Disponibles » limite la carte de cocktails au champ public `available`. La carte complète reste le réglage initial. Le compteur s’affiche dès qu’un filtre ou une recherche est actif, zéro compris. L’état vide nomme le filtre à retirer et un bouton rétablit toute la carte, puis rend le focus à l’interrupteur. Cartes de bouteilles et requêtes de stock inchangées.
- 2026-12-22 · Emplacement. L’interrupteur se trouve juste sous la barre de recherche collante, pas dedans. Une seconde rangée collante à 375 px aurait masqué les titres atteints depuis la navigation des sections et désigné la mauvaise section active sur un petit écran.
- 2026-12-22 · Extensions de périmètre. `useScrollRestoration.ts` conserve déjà la recherche par entrée d’historique (E-75), le filtre s’enregistre au même endroit. `e2e/support/` reçoit les libellés, la création d’une recette indisponible et l’aide de navigation au clavier, sortie de `guest-french-phone.spec.ts` pour être réutilisée. Ce dernier vérifie aussi le nom de l’interrupteur.
- 2026-12-22 · Tests ciblés, types et lint réussis sous Node 26. Parcours Playwright `@matrix` écrit et typé, pas encore exécuté. Augmentation estimée du chargement initial à 0,65 ko gzip d’après les seuls modules modifiés, pour 138,53 ko mesurés par C-73.
- 2026-12-22 · Reste à faire sur le créneau : intégrer la dernière base, exécuter les deux profils et la matrice, relever la marge de quota, mesurer le budget sur un vrai build, regarder l’écran à 375 px dans les deux thèmes, puis lancer la vérification complète.
