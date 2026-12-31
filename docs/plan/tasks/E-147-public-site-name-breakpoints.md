---
id: E-147
title: "Garder le nom du site lisible au retour des libellés de l’en-tête public"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [E-139]
touches: [frontend/src/components/layout/PublicLayout.tsx, frontend/src/components/layout/PublicLayout.test.tsx, e2e/tests/public-layout.spec.ts]
sources: ["14-audit.md §S1", "14-audit.md §Accords"]
branch: fix/E-147-public-site-name-breakpoints
pr: 526
---

## Contexte

[E-62, I10](E-62-public-menu-layout.md) prévoit jusqu’à deux lignes pour lire le nom du site sur mobile. [E-139](E-139-public-header-dashboard-link.md) traite les commandes à 320 et 375 px. Au seuil `sm` (40 rem), [l’en-tête](../../../frontend/src/components/layout/PublicLayout.tsx) agrandit le nom et affiche le libellé du tableau de bord en session. Le [sélecteur de langue](../../../frontend/src/components/ui/LanguageSelector.tsx) retrouve son code et son chevron. Le lien d’accueil partage la largeur avec ce groupe de commandes.

## Problème constaté

Mesures pendant E-139 sur `6f569570` puis `dbe74d93`, qui partagent le même arbre frontend. Carte publiée en liste, sans recherche, avec une session administrateur, en français sombre. Chromium sans interface, réponses synthétiques, polices chargées, taille de la racine à 200 %. Les dimensions indiquées sont celles du lien d’accueil en pixels CSS.

- **Coupe à 640 et 641 px.** Défaut navigateur de 16 px, racine de 32 px, fenêtre haute de 553 px, panneau des langues ouvert. À 639 px, « Carta Cocktail » sans icône et « 🍹 Chez Lulu » tiennent chacun sur une ligne. À 640 puis 641 px, le lien mesure 149 puis 150 px de large. Pour les deux noms, il affiche 122 px sur 182. Un fragment de texte va de 124,5 à 182,5 px alors que le lien finit à 124,5 px. La page tient dans la fenêtre. « 🍸 Carta » tient sur deux lignes. Sans session, les deux noms restent entiers. Avec session, « Chez Lulu » sans icône tient aussi dans le relevé complémentaire sur une copie de l’arbre frontend de `dbe74d93`. Sur `6888be57`, la largeur du lien était nulle à 640 et 641 px avec session.
- **Coupe à 480 et 481 px.** Défaut navigateur de 12 px, racine de 24 px, fenêtre haute de 812 px, panneau des langues fermé puis ouvert. À 479 px, « 🍸 Carta » tient sur une ligne. À 480 puis 481 px, le lien d’accueil mesure 68 puis 69 px de largeur cliente. Sa hauteur visible est de 92 px pour 137 px de contenu. L’icône reste entière sur la première ligne. Les captures montrent seulement « C… » sur la deuxième. Le fragment final « ta » va de 93,5 à 136,5 px alors que le lien finit à 93,5 px. Le nom accessible reste « Carta » et la page tient dans la fenêtre. Sur `6888be57`, le lien avait déjà une largeur nulle à ces deux largeurs et ni l’icône ni le nom n’étaient visibles.

## Ce qu'il faut faire

Reproduire les deux séries sur la base intégrant E-139. Mesurer séparément le texte et l’icône, panneau fermé puis ouvert. Rendre les noms ordinaires lisibles sur une ou deux lignes quand les libellés reviennent. Vérifier les largeurs voisines pour éviter de déplacer la coupe.

## Critères d'acceptation

- [x] À 639, 640 et 641 px dans les conditions ci-dessus, « Carta Cocktail » sans icône, « 🍹 Chez Lulu » et « 🍸 Carta » restent entiers, sans chevauchement ni défilement horizontal.
- [x] À 479, 480 et 481 px avec le défaut de 12 px et la racine à 200 %, « 🍸 Carta » reste entier sur une ou deux lignes, panneau fermé puis ouvert. Vérifier séparément les fragments du nom et de l’icône et confirmer sur les captures que toutes les lettres sont lisibles.
- [x] À 320 et 375 px et autour des seuils, le retour à l’accueil, le nom accessible, le focus visible, les cibles à icône d’au moins 44 × 44 px et le panneau des langues restent utilisables. Le tableau de bord reste réservé à la session. La barre collante et les ancres gardent leur position relative.
- [x] Le premier chargement public respecte le plafond inchangé de 140 000 octets de JavaScript gzip.

## Tests à ajouter ou adapter

Étendre le [parcours de mise en page](../../../e2e/tests/public-layout.spec.ts) avec un cas qui échoue avant correction. Réutiliser `expectWholeName` et les [aides de géométrie](../../../e2e/support/layout.ts). Après chargement des polices, comparer les rectangles de texte et d’icône au lien, aux ancêtres qui rognent et à la fenêtre. Relever aussi `clientWidth`, `scrollWidth`, `clientHeight` et `scrollHeight`. Conserver une capture avant et après. Vérifier séparément le nom accessible et l’icône décorative dans les [tests du composant](../../../frontend/src/components/layout/PublicLayout.test.tsx).

Contrôler avec et sans session, en français et anglais, dans les deux thèmes, à 100 et 200 %. Compléter par les témoins à 150 % avec défaut de 16 px et à 559, 560 et 561 px avec défaut de 14 px. Restaurer les réglages après chaque essai et mesurer le [coût des parcours](../../../scripts/test-stack/README.md#adding-a-journey) avant tout ajout.

## Points d'attention

- Une [requête média en rem](../../agents/frontend.md#tailwindcss-v4) suit le défaut du navigateur. Le changer réellement pour déplacer le seuil (`Page.setFontSizes` dans Chromium), puis régler la racine séparément. Préserver les [navigateurs pris en charge](../../agents/frontend.md#supported-browsers).
- Conserver les deux lignes prévues par E-62. Les noms arbitrairement longs servent de témoins de résistance. Ne pas imposer de limite de saisie ni promettre leur affichage intégral. Toute évolution de cette règle demande une décision produit.
- Ne pas masquer le dépassement sur la page. Les noms de cocktails et bouteilles relèvent d’[E-96](E-96-menu-names-cut.md), le compteur de recherche d’[E-98](E-98-search-count-200-percent.md).
- Planifier cette correction et [E-98](E-98-search-count-200-percent.md) l’une après l’autre. Les deux modifient `e2e/tests/public-layout.spec.ts`.
- Les sources d’audit portent sur le budget. [Remesurer le chargement](E-108-public-js-headroom.md) sur la base effective et après correction, sans présumer du gain d’[E-144](E-144-public-js-headroom-after-menu.md).

## Journal

- 2026-12-30 — Les pertes de lisibilité aux deux seuils existaient avant E-139. Sur `6888be57`, le lien avait une largeur nulle à 480 et 481 px avec le défaut de 12 px et à 640 et 641 px avec celui de 16 px. Sur `dbe74d93`, les commandes tiennent dans la fenêtre mais le nom reste tronqué. Les deux versions affichent « 🍸 Carta » en entier à 479 px.
- 2026-12-31 — Les deux séries se reproduisent à l’identique sur `cf09c220`, qui intègre E-139 et E-98. Build réel, API simulée, Chromium sans interface, défaut du navigateur changé par `Page.setFontSizes` puis racine réglée à 200 %. En anglais avec session, « Carta Cocktail » et « 🍹 Chez Lulu » sont aussi coupés à 480 et 481 px (lien de 118 puis 119 px).
- 2026-12-31 — Correction sur `6197ef85`, avec session et à partir de `sm` seulement. Le nom suit `min(1.5rem, 6vw)` et le libellé du tableau de bord, limité à 30 % de la fenêtre, passe sur deux lignes quand le texte est agrandi. À 640 px et 200 %, le nom mesure donc 38,4 px au lieu de 48, contre 36 px à 639 px. Il grandit moins que le reste du texte pour rester entier. Le séparer du libellé par un autre seuil déplacerait la coupe.
- 2026-12-31 — Sur les 144 cas des deux séries (trois noms, deux langues, avec et sans session, panneau fermé et ouvert), 28 échouent avant et aucun après. Texte et icône mesurés séparément, lettres vérifiées sur les captures. Sur 1 920 cas élargis avec des noms ordinaires, de 320 à 1 281 px, défauts de 10 à 32 px et racine à 100, 150 et 200 %, 104 échouent avant et 24 après, aucun nouveau. Sans session, à taille normale et sous `sm`, la géométrie ne change pas. En-tête, barre et ancres gardent leur position, en sombre et en clair.
- 2026-12-31 — Limite hors des critères. Les 24 cas restants sont tous à 400 et 401 px avec un défaut de 10 px et une racine à 200 %, avec session. Le lien n’y dispose que de 68 à 70 px et la coupe existait avant. Les noms longs restent limités à deux lignes, comme prévu par E-62.
- 2026-12-31 — Le contrôle s’ajoute à la visite avec session du parcours existant, en français, sans visite ni requête. Sur une première simulation incomplète, ce parcours compte 12 appels à l’API, dont trois réponses 500 (voir l’entrée suivante). Il échoue sur le build de la base et quand on retire l’un ou l’autre des deux réglages. JavaScript initial gzip niveau 9 de 138 888 à 138 911 octets, soit 23 de plus et 1 089 de marge. CSS de 14 577 à 14 609 octets, précache de 20 fichiers.
- 2026-12-31 — Décompte corrigé. La première simulation ne connaissait pas `/api/availability/cocktails` et répondait 500. Les 12 appels comptaient donc cette lecture et ses deux reprises, mais pas celle de `/api/units`, faite par le parcours précédent du même fichier. Une fois la disponibilité simulée d’après le contrat du code, ce parcours joué seul compte 11 requêtes, toutes en 200, sur le build de la base comme sur le build corrigé. L’ancien contrôle en compte aussi 11 sur le build de la base. Le nouveau échoue toujours à 640 px sur la base et passe après correction. Seul ce parcours a été rejoué. Les séries de 144 et 1 920 cas datent de la première simulation.
- 2026-12-31 — Restent le parcours sur pile avec son coût réel en requêtes, le ciblé, le complet, le budget remesuré avec E-148 et E-155, la CI et la relecture. Les critères restent ouverts jusque-là. WebKit, Firefox, appareils physiques et lecteurs d’écran non vérifiés.
- 2026-12-31 — `46de7917` (E-116 et E-148) intégrée par `d7a16128`, sans conflit ni fichier commun. Ciblé réel réussi sur ce commit, 3 784 tests frontend et 89 exécutions Playwright sur 89. Le parcours étendu de `public-layout.spec.ts` passe pour la première fois sur une vraie pile, en 4,5 s et 11 requêtes, comme avant l’ajout. Les quatre piles gardent au moins 123 places sur 600, sans 429.
- 2027-01-01 — Critères cochés et clôture pour la PR #526. Sur pile, le parcours vérifie les deux séries avec session, en français sombre, dans Chromium. L’anglais, le thème clair, les visites sans session, les autres largeurs et la position des ancres reposent sur les relevés de `6197ef85`, sur base `cf09c220` et API simulée. Ils n’ont pas été refaits. Le plafond de 140 000 octets est contrôlé par le complet sur ce dernier commit. Son résultat, le poids mesuré, la CI et la comparaison des sauts avec E-148 sont dans la PR.
- 2027-01-01 — Limites conservées. Le nom agrandi est plafonné, donc à 640 px et 200 % il atteint 160 % de sa taille normale. Le libellé du tableau de bord peut passer sur deux lignes même quand un nom court avait la place. À 400 et 401 px, avec un défaut de 10 px et une racine à 200 %, le nom reste coupé en session, comme avant. Au-delà de 200 %, rien n’a été mesuré. WebKit, Firefox, appareils physiques et lecteurs d’écran non vérifiés.
