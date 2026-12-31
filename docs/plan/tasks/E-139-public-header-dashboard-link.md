---
id: E-139
title: "Garder le lien du tableau de bord dans l’en-tête public à 320 px et texte à 200 %"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: []
touches: [frontend/src/components/layout/PublicLayout.tsx, frontend/src/components/layout/PublicLayout.test.tsx, e2e/tests/public-layout.spec.ts, docs/plan/tasks/E-147-public-site-name-breakpoints.md, docs/plan/tasks/E-148-public-active-section.md, docs/plan/tasks/E-150-public-available-filter-focus.md, docs/plan/tasks/E-151-public-recipe-link-name-focus.md]
sources: []
branch: fix/E-139-public-header-dashboard-link
pr: 517
---

## Contexte

Sur une page publique, [PublicLayout](../../../frontend/src/components/layout/PublicLayout.tsx) ajoute un lien vers le tableau de bord à côté des commandes de thème et de langue si l’administrateur est connecté. Le défaut a été observé pendant [E-96](E-96-menu-names-cut.md), avant toute modification des cartes. Il concerne l’en-tête public, distinct de la navigation des pages d’administration.

## Problème constaté

Sur `c130e8be` puis `eb1d157d`, ouvrir une carte publiée avec une session administrateur, une fenêtre de 320 × 812 px et la taille de police de la racine à 200 % (32 px). Sans recherche, le bord droit du groupe de commandes et du lien vers `/admin` atteint 338 px. Le document dépasse de 18 px alors que le contenu principal tient sur 320 px. Sans session, le lien est absent et la page tient.

Le constat se répète en français et en anglais, dans les deux thèmes, sur les listes et grilles de cocktails et sur les bouteilles. Les témoins à 100 % et à 375 px ne montrent pas ce dépassement. Leur largeur seule ne garantit pas la lisibilité du nom du site.

## Ce qu'il faut faire

Reproduire avec et sans session en mesurant les liens et commandes de l’en-tête séparément du document et de `main`. Adapter l’en-tête aux petits écrans avec texte agrandi. Préserver la navigation au clavier, les libellés accessibles, le retour à l’accueil et la place de la barre de recherche sous l’en-tête fixe.

## Critères d'acceptation

- [x] À 320 px et 200 %, en français et en anglais, les commandes de thème, de langue et le lien du tableau de bord restent dans la fenêtre et utilisables sans chevauchement ni défilement horizontal.
- [x] La page invitée tient toujours sans lien administrateur. À 320 et 375 px à taille normale, les commandes et le nom du site gardent leur présentation.
- [x] Les cibles des boutons à icône mesurent au moins 44 × 44 px et le focus reste visible.

## Tests à ajouter ou adapter

Compléter les [tests de l’en-tête](../../../frontend/src/components/layout/PublicLayout.test.tsx) par un contrôle géométrique en navigateur avec session et témoin invité. Vérifier 320 et 375 px à 100 et 200 %, les deux thèmes, le nom du site, le focus et la position des commandes. Mesurer le coût avant toute navigation supplémentaire.

## Points d'attention

Mesures sur le build dans Chromium sans interface, réponses synthétiques, nom « Carta » avec icône et agrandissement par la racine. Ni réglage par défaut du navigateur, ni autre moteur, ni appareil physique testés. Ne pas masquer le dépassement sur le document. Distinguer le compteur de recherche suivi par [E-98](E-98-search-count-200-percent.md). Remesurer le chargement public avant tout ajout de JavaScript.

## Journal

- 2026-12-29 — Fiche issue des témoins de E-96, identifiant réservé par le coordinateur. Aucun changement de l’en-tête dans E-96.
- 2026-12-30 — Sur `6888be57`, 12 cas sur 12 avec session à 320 px et 200 % placent le bord du tableau de bord à 338 px. Le lien d’accueil dispose de 0 px à 320 et de 5 px à 375. Dans les deux rôles, le panneau des langues sort à gauche à 200 %. Les assertions géométriques isolées échouent sur la largeur avec session et sur la coupe de « Carta Cocktail » sans session.
- 2026-12-30 — Sur `906d6ce8`, les espacements de la navigation restent compacts pendant que le texte grandit. Hauteur commune et feuille partagée inchangées. Chromium sans interface, réponses locales synthétiques, français et anglais, clair et sombre, deux rôles, liste, grille et bouteilles, racine à 100 et 200 % à 320 et 375 px. Dans les 96 cas sans recherche, « 🍸 Carta » tient sur une ligne, sans débordement ni commande recouverte. À 320 px, cibles de 44 × 44, 46 × 44 et 44 × 44 px, bord droit à 304. Panneau, clavier, restitution du focus et ancres contrôlés. Le champ actif dépasse toujours à 200 % ([E-98](E-98-search-count-200-percent.md)). La limite de deux lignes demeure pour les noms longs.
- 2026-12-30 — Les contrôles réutilisent deux visites du parcours existant. La visite avec session ajoute deux requêtes sur la simulation, quota réel à contrôler sur pile. Deux constructions identiques par version sous Node 26. JS initial gzip niveau 9 de 139 972 à 140 068 octets, soit **68 octets au-dessus du plafond**. CSS de 13 930 à 14 102 octets, précache de 20 fichiers sans code administrateur. Remesurer après [E-144](E-144-public-js-headroom-after-menu.md) avant validation complète et relecture.
- 2026-12-30 — Relecture reproduite sur `baffe34e5` à 320 × 812 px et 100 %, dans les deux rôles, langues et thèmes. À 14 px par défaut, le contour clavier commence à −2 px. À 12 px, la cible commence à −1,5 px. Sur `6f569570`, la hauteur commune à l’en-tête, la barre, les ancres et le panneau réserve au moins 53 px. Les cibles à icône restent visibles sur au moins 44 × 44 px, contour compris dans le bandeau. Parcours depuis le lien d’évitement dans les deux thèmes, options et retour au clavier sans nouvelle visite. Neuf défauts réintroduits séparément font échouer le contrôle.
- 2026-12-30 — Les 96 configurations initiales passent à nouveau. Sur 116 contrôles complémentaires et 252 redimensionnements avec panneau ouvert, aucun dépassement de l’en-tête hors de la fenêtre ni contour de commande rogné, y compris de part et d’autre de `sm` et `lg`. À petite police, le haut de la boîte de section reste jusqu’à 1,46 px derrière la barre dans 24 cas comme avant la reprise. Le suivi de section reste inchangé. À 640 et 641 px en français avec session à 200 % (défaut 16 px), « Carta Cocktail » sans icône et « 🍹 Chez Lulu » atteignent toujours la limite de deux lignes.
- 2026-12-30 — Deux constructions concordantes sur la même base. JS initial gzip niveau 9 à 140 125 octets, soit **125 octets au-dessus du plafond**. CSS à 14 216 octets et précache de 20 fichiers. Recontrôler le budget inchangé sur la base de fusion après E-144, puis le quota réel, la validation complète et la relecture.
- 2026-12-30 — Extension de `touches` aux seules fiches [E-147](E-147-public-site-name-breakpoints.md) et [E-148](E-148-public-active-section.md) pour consigner deux défauts antérieurs observés pendant ces contrôles. Le nom reste tronqué au retour des libellés, notamment « 🍸 Carta » à 480 et 481 px avec un défaut de 12 px et une racine à 200 %. À 320 × 812 px et 200 %, l’indicateur de section peut rester sur la première section cachée alors que seule la deuxième est lisible au repos. Les corrections seront traitées séparément.
- 2026-12-30 — Ajout à `touches` des fiches [E-150](E-150-public-available-filter-focus.md) et [E-151](E-151-public-recipe-link-name-focus.md) pour consigner deux défauts distincts déjà présents sur la base de la PR 505 (`6888be57`), relevés pendant les mesures de l’en-tête et de la barre. À 200 % et 553 px de haut, le bas du filtre « Disponibles » ou de son contour sort de la fenêtre au clavier. La barre peut aussi masquer le nom de la recette dont le lien reçoit le focus, même au retour par Maj+Tab à 812 px de haut. Les deux corrections restent à faire.
- 2026-12-31 — Le dépassement de 125 octets sur `dbe74d93` est résorbé sans relever le plafond de 140 000 octets gzip. Après #508, JS initial à 138 749 octets sur `7744323d` contre `b7dc913b`. Son ciblé historique a réussi les 88 tests Playwright avec 466, 209, 346 et 347 départs, dont deux sans réponse. Après #509 à #512, sur `80e19560`, JS à 138 793 octets (1 207 de marge), CSS à 14 230 et précache de 20 fichiers à 305 214 octets gzip.
- 2026-12-31 — Sondes Chromium à réponses simulées, distinctes des parcours suivis. Les 32 passages français sur l’arbre assemblé `1be7b1e3` avec E-145 ont aussi contrôlé l’en-tête à 320 et 375 px, dans les deux rôles et thèmes à 100 et 200 %. Nom entier, cibles sans chevauchement, panneau sous le bandeau et focus restitué. Sur `80e19560`, 12 passages français sur l’accueil à 320 px et 200 %. Le panneau tient à 812 et 320 px de haut. À 260 px, rien ne signale le troisième choix à l’ouverture. Les flèches font défiler le panneau de 50 px et révèlent « English (UK) ».
- 2026-12-31 — Après #513 à #516, ciblé réussi sur `d606e45c` contre `9010c44a`, 3 664 tests frontend et 88 tests Playwright. Piles principale, menus, publique et mobile à 465, 209, 345 et 346 départs, connexions et un départ sans réponse inclus, aucun 429 ni départ hors fenêtre. Seul `chromium-menus` joue les trois parcours de mise en page (13, 11 et 15 départs, dont 2, 1 et 8 réponses 304). Les deux premiers contrôlent l’en-tête en anglais, le troisième la grille. Les comptes portent sur chaque parcours entier.
- 2026-12-31 — Critères cochés dans la PR #517 en réunissant ces preuves. Le panneau ouvert ne franchit les seuils à 640 et 1 024 px qu’à taille normale en sombre dans le parcours suivi. Contrôle du milieu de chaque côté du contour, sans mesure des angles, du contraste ou de la couleur finale. La racine à 200 % ne teste pas le zoom du navigateur. Appareils physiques, lecteurs d’écran et autres moteurs non vérifiés. Les quatre suivis restent en attente. Résultats de la validation complète et budget du commit final à consigner dans la PR.
