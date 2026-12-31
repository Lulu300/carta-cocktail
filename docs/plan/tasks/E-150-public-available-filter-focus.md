---
id: E-150
title: "Garder le filtre « Disponibles » et son contour de focus entiers dans une fenêtre basse"
phase: E
lane: frontend
criticite: basse
effort: M
status: todo
owner: agent
depends_on: []
touches: [frontend/src/pages/public/MenuPublicPage.tsx, e2e/tests/search.public.spec.ts]
sources: []
branch:
pr:
---

## Contexte

[F-22](F-22-available-only-filter.md) place le filtre sous la barre collante de la carte de cocktails. Son contrôle au clavier vérifie que le haut du contour ressort de sous la barre au retour par Maj+Tab.

## Problème constaté

Sur `6888be57`, Chromium 159, invité, français sombre, mouvement réduit, API simulée, police standard à 32 px. Depuis le haut de la carte « Été » du site « 🍸 Carta » en liste, aller au champ par Tab et saisir « Lime ». Garder dix résultats dans chacune des deux sections et le filtre éteint.

À 320 et 375 × 553 px, texte à 200 %, le bouton mesure 88 px de haut. Le contour s’étend 4 px au-delà.

- Au premier passage par Tab sur « Disponibles », le bouton finit à 560,59 px. Il manque 7,59 px de cible et tout le trait inférieur.
- Passer à la première recette. En gardant le focus sur ce lien, faire défiler pour couvrir partiellement le filtre (haut à 339,59 px, bas de barre à 364 px), puis revenir par Maj+Tab seul. Le bouton tient de 464,59 à 552,59 px. Le bord extérieur du contour dépasse de 3,59 px en bas.

## Ce qu'il faut faire

Corriger localement la visibilité du [filtre](../../../frontend/src/pages/public/MenuPublicPage.tsx) aux deux arrivées. Préserver la protection haute de F-22 et laisser la cible grandir avec son contenu.

## Critères d'acceptation

- [ ] À 320 et 375 × 553 px et 200 %, après Tab puis au retour par Maj+Tab dans le cas décrit, la cible entière, la glissière, le libellé et les quatre côtés du contour sont visibles entre la barre et les bords de la fenêtre.
- [ ] La cible offre au moins 44 × 44 px. La glissière et le texte conservent leurs dimensions. Les deux arrivées restent entièrement visibles à 100 % (553 et 812 px de haut) et à 200 % (812 px de haut).
- [ ] L’ordre de tabulation, la recherche, le compte, l’état du filtre et la réinitialisation au clavier sont préservés, sans requête supplémentaire.

## Tests à ajouter ou adapter

Réutiliser le [parcours de recherche](../../../e2e/tests/search.public.spec.ts) avant activation du filtre, avec une recherche qui conserve deux sections. Montrer l’échec avant correction. Après stabilisation, sans recentrage du test, contrôler le focus clavier et mesurer séparément cible et contour contre la fenêtre et le bas réel de la barre. Garder après réinitialisation le [contrôle du haut](../../../e2e/support/layout.ts), vrai avant Maj+Tab puis faux après.

## Points d'attention

Vérifier en français et anglais, notamment dans Firefox quand le bouton est déjà en partie visible. Comparer agrandissement par la racine et réglage du navigateur. Relever à nouveau les positions si [E-98](E-98-search-count-200-percent.md) modifie la barre. Coordonner le parcours partagé avec [E-148](E-148-public-active-section.md). Conserver le plafond public de 140 000 octets JS gzip.

## Journal

- 2026-12-30 — Essai par injection de styles dans Chromium seul sur `6888be57`. Une marge de défilement basse de 5 px seule laisse 4,59 px de cible hors fenêtre à Tab. En y ajoutant un minimum de 44 px et en conservant 15 rem de marge haute, le contour tient aux 16 arrivées à 320 et 375 px, hauteurs 553 et 812, texte à 100 et 200 %. Le bouton atteint 48 px à 200 %. Ce plancher reste une piste sans hauteur imposée. Firefox, WebKit et la barre d’E-98 restent à vérifier.
