---
id: F-22
title: "Filtrer les cocktails disponibles sans perdre la recherche"
phase: F
lane: frontend
criticite: moyenne
effort: M
status: done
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

- [x] Sur six recettes dont deux indisponibles, le filtre en affiche quatre, dans le bon ordre et sans section vide.
- [x] La recherche se combine au filtre. On peut tout réinitialiser au clavier, y compris à 375 px.
- [x] Une recette indisponible reste consultable par lien.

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
- 2026-12-22 · CI de `d723c186`, sur la base `6403a6ec`. Chargement initial mesuré à 138,99 ko gzip pour 140, ce qui remplace l’estimation. 2033 tests frontend réussis et 100 % des lignes modifiées couvertes. Playwright en anglais, 28/28 sur ordinateur et 14/14 sur téléphone, dont le nouveau parcours sur les deux profils. Marges de 163 et 375 requêtes, aucun 429. La matrice française n’a pas été exécutée.
- 2026-12-22 · Relecture indépendante de `d723c186`, favorable sur le fond et caduque dès le commit suivant. Suite donnée dans `7a6f7b96` : le test de position couvre le filtre seul. Une version provisoire qui applique le filtre un effet trop tard échoue sur ce seul cas (liste complète et compteur absent au moment du défilement), le vrai code passe. Comportement inchangé. 210 tests ciblés réussis.
- 2026-12-22 · Réserve à lever à l’écran. Avec la navigation des sections sur ordinateur, la marge de défilement de l’interrupteur égale la hauteur de la barre collante, son contour de focus pourrait donc être rogné de 4 px au retour par Maj+Tab. Calcul d’après les classes.
- 2026-12-22 · Contrôles préparés pour le créneau, non exécutés : matrice française à 375 px et marge par moteur, deux thèmes et deux modes, interrupteur éteint et allumé, compteur à 4 et 120, Maj+Tab et contour de focus, réinitialisation quand le filtre a défilé, navigation des sections, retour sur une longue carte et bfcache, budget et quotas sur la tête intégrée.
- 2026-12-22 · Phase finale. `develop` intégré à `b8835143` par le commit de fusion `a8c94cb5`, sans conflit. Navigateurs installés depuis le CDN, sans dérogation.
- 2026-12-22 · Réserve sur le contour de focus confirmée puis levée dans `97893c19`. Avant, au retour par Maj+Tab sur ordinateur, la barre collante rognait le contour de 4,4 px sous Chromium et WebKit. Firefox ne fait pas défiler vers un élément déjà visible en partie : jusqu’à 27 px de l’interrupteur et de son contour restaient cachés, et 18 px sur téléphone. La marge de défilement passe de 12 à 15 rem. Après, 8 px dégagés sur 37 positions de défilement, sous les trois moteurs, sur ordinateur et téléphone.
- 2026-12-22 · Champ de recherche. Un compteur à trois chiffres mordait de 3,8 px sur la zone de saisie. Elle s’arrête désormais 4,2 px avant lui, et 22 px avant « 4 résultats ».
- 2026-12-22 · Extension de périmètre dans `e2e/support/`, déjà couvert par `touches`. `isFocusRingCovered` demande au navigateur ce qui est peint sur le contour, et `createPublicMenu` accepte plusieurs sections pour afficher la navigation. Le parcours vérifie le contour, pour une requête de plus par pile. Il échoue sur le code d’avant la correction sous Chromium.
- 2026-12-22 · Contrôles à l’écran par des sondes temporaires, supprimées ensuite : deux thèmes, deux modes, interrupteur éteint et allumé, compteur à 4 et 120, réinitialisation au clavier quand le filtre a défilé, navigation des sections jusqu’à 375 × 553 px, retour de recette sur une carte de 120 cocktails par le lien et par l’historique. Retour par le bfcache vérifié sur les deux profils Chromium, avec une carte de 11 recettes. Un premier écart de 254 px venait de Playwright, qui déplace la page avant un clic retenté. Position identique une fois lue au moment du clic.
- 2026-12-22 · Suites normales sur `97893c19`, sans les sondes. Matrice française à 375 px : 9/9 sous Chromium, Firefox et WebKit, marges de 471, 472 et 473 requêtes. Vérification ciblée réussie : 2046 tests frontend, Playwright 28/28 sur ordinateur et 14/14 sur téléphone, marges de 160 et 375. Aucun 429. Le bilan complet de la tête finale figure dans la PR.
- 2026-12-22 · Réserve restante. Chargement initial de 139,01 ko gzip pour 140 après intégration de `develop`, il reste donc environ 1 ko pour les prochaines fiches publiques.
