---
id: E-96
title: "Montrer en entier les noms et le badge dans les cartes du menu public"
phase: E
lane: frontend
criticite: basse
effort: S
status: review
owner: agent
depends_on: [E-108]
touches: [frontend/src/pages/public/PublicCocktailItem.tsx, frontend/src/pages/public/PublicCocktailItem.test.tsx, frontend/src/pages/public/BottleGroupRow.tsx, frontend/src/pages/public/MenuPublicPage.test.tsx, frontend/src/index.css, e2e/tests/public-layout.spec.ts, e2e/tests/personal-bottle-menu.spec.ts, docs/plan/tasks/E-139-public-header-dashboard-link.md, docs/plan/tasks/E-144-public-js-headroom-after-menu.md, docs/plan/tasks/E-145-public-location-text-and-dialog.md]
sources: ["14-audit.md §S1", "14-audit.md §Accords"]
branch: fix/E-96-menu-names-cut
pr:
---

## Contexte

Constat fait pendant [E-91](E-91-recipe-text-200-percent.md), au témoin de la fiche recette. Les cartes du menu masquent ce qui dépasse (`overflow-hidden`) : la page garde sa largeur, mais une partie du texte disparaît. E-91 ne modifie pas ces composants.

## Problème constaté

Trois observations séparées, mesurées sur `ee8df55c`. « Coupé » donne les pixels cachés à droite.

### A. Noms de cocktails (`PublicCocktailItem.tsx`)

En liste, à 375 px et texte à 200 %, il reste 69 px pour le nom à côté de la vignette. Des noms ordinaires sont coupés, avec ou sans photo, en anglais et en français :

| Nom | Coupé |
|---|---:|
| Negroni | 46 px |
| Pamplemousse Fizz | 151 px |
| Le Grand Voyageur du Bout du Monde | 63 px |
| Spritz (cocktail indisponible) | 11 px |

En grille, ces noms sont entiers, à 100 comme à 200 %.

Un mot de 63 lettres est coupé partout, dès la taille normale. À 375 px : 336 px en liste et 242 px en grille. À 1280 px : 174 px en liste et 389 px en grille.

### B. Badge « Indisponible pour le moment » (`PublicCocktailItem.tsx`)

En liste, à 375 px et 200 %, le badge à côté du nom est coupé, en anglais (« Currently unavailable ») et en français. En grille, il est sur la photo et reste entier. Le témoin n’a pas relevé combien de pixels manquent.

### C. Noms de bouteilles (`BottleGroupRow.tsx`)

Un nom de 63 lettres sans espace est coupé par la carte de sa catégorie, à 375 px (100 et 200 %) et à 320 px (100 %), en anglais et en français. À 1280 px, il est entier. Les noms ordinaires essayés (« Campari », « Diplomático ») sont entiers partout.

## Ce qu'il faut faire

- Donner assez de place au nom et au badge d’une ligne quand le texte est agrandi, par exemple en les laissant passer sous la vignette.
- Laisser un mot trop long se couper, dans les cartes de cocktails et les lignes de bouteilles.
- Ne pas masquer ni abréger : les points de suspension de la liste des ingrédients et de la description sont voulus et restent.

## Critères d'acceptation

- [ ] À 375 px et texte à 200 %, les noms ordinaires de cocktails sont entiers en liste, dans les deux langues.
- [ ] Dans les mêmes conditions, le badge d’indisponibilité est entier.
- [ ] Un nom de cocktail ou de bouteille sans espace est entier à 320 et 375 px, à taille normale et à 200 %.
- [ ] La présentation à taille normale ne change pas pour les noms ordinaires.

## Tests à ajouter ou adapter

- Étendre `public-layout.spec.ts` avec `expectWholeName` sur le nom du cocktail dans la liste à 200 %. Mesurer le coût en requêtes avant d’ajouter une page.
- Vérifier séparément les trois observations, avant et après.

## Points d'attention

- Le premier chargement public n’a plus que 14 octets de marge (139 986 octets sur 140 000, mesurés sur l’arbre frontend `2d6124f1`). Remesurer avant tout ajout de JavaScript aux pages publiques.
- Le badge de stock vu par l’administrateur (`ServingsBadge`) partage cette place. Il n’a pas été mesuré.
- Mesures faites dans Chromium seul, avec une API simulée et le texte agrandi par la racine.

## Journal

- 2026-12-23 — Créée pendant E-91, identifiant réservé par le coordinateur.
- 2026-12-25 — La marge de 14 octets est une mesure historique. Attendre E-108 avant tout ajout au JavaScript public et remesurer le premier chargement sous le plafond de 140 000 octets.
- 2026-12-29 — Sur `c130e8be`, en liste à 375 px et 200 %, la carte coupe « Negroni » de 46 px, « Pamplemousse Fizz » de 151 px et le badge de 66 px en anglais et 76 px en français. À 375 px et 100 %, un mot de 63 lettres perd 330 px en liste, 236 px en grille et 320 px en bouteille. À 320 px et 200 %, la liste coupe « 0 dose » de 68 px. En grille le cadre de la photo coupe le bas de la pastille française d’indisponibilité sous « 0 dose » de 5,5 px, sans couper son texte.
- 2026-12-29 — Sur `08ae8df4`, le texte passe sous la vignette si moins de 10 rem restent à côté. Les noms acceptent une coupure dans un mot, les emplacements peuvent passer sous la bouteille et la marge des pastilles sur photo est plafonnée. Les ellipses des descriptions et ingrédients restent en place. Les 924 mesures ordinaires identiques à 100 % ne couvraient qu’un emplacement par groupe au plus. Sur `eb1d157d`, la première relecture demande de vérifier le quatrième critère avec plusieurs emplacements.
- 2026-12-29 — Défaut reproduit à 320 px et 100 % dans les deux langues. Pour quatre « Suze » à 20 % réparties entre « B57 » et « B57 bis », la hauteur de la ligne invitée passe de 84 à 116 px. Sur `e18fed30`, la largeur minimale du contenu remplace la réserve fixe de 8 rem. La ligne retrouve ses 84 px. Sur les 432 groupes supplémentaires, les 136 cas ordinaires à 100 % dont les éléments tenaient chacun sur une ligne côte à côte gardent leur géométrie. Avec « Cave », « Bar », « Salon » et le compteur, les emplacements passent dessous à 320 px pour éviter le chevauchement avec la contenance.
- 2026-12-29 — Chromium isolé, données synthétiques, français et anglais, clair et sombre, invité et administrateur, cocktails avec et sans photo, liste, grille et bouteilles à 320, 375 et 1 280 px, racine à 100 et 200 %. Sur `e18fed30`, aucune coupure détectée sur les 2 496 éléments du premier jeu. Le stock nul accompagne l’indisponibilité, les 1 166 doses et le stock illimité sont testés séparément. Ni cumul de réponses de stock et de menu désynchronisées, ni emplacement formé d’un mot très long, ni autre moteur vérifiés. Ajout à `touches` de [E-139](E-139-public-header-dashboard-link.md) pour le lien administrateur qui dépasse déjà de 18 px dans l’en-tête public à 320 px et 200 %. Le contenu principal tient.
- 2026-12-29 — Ajout à `touches` de `personal-bottle-menu.spec.ts` pour contrôler les positions et le degré en complétant la réponse invitée existante. Les assertions géométriques isolées échouent sur `eb1d157d` et passent sur `e18fed30`. Avec le contrôle du titre à 375 px dans `public-layout.spec.ts`, aucune navigation ni requête API supplémentaire prévue. Repère E-90 du profil menus, 190/600 en local et 184/600 sur Linux. JavaScript gzip de 139 867 à 139 890 puis 139 905 octets, marge de 95 octets, précaches de 20 fichiers conformes. Validation sur pile, vérification complète et nouvelle relecture à venir.
- 2026-12-29 — `PublicCocktailItem.tsx` passe de 149 à 155 lignes pour expliquer la disposition et formater le JSX, sans branche de production supplémentaire. `BottleGroupRow.tsx` passe de 70 à 71. Les deux suites Vitest passent de 396 à 409 et de 824 à 841 lignes, les parcours de 453 à 458 et de 71 à 110. Les tests restent avec leurs montages et leurs parcours pour éviter de les dupliquer.
- 2026-12-29 — Deuxième relecture reproduite sur `7d918fd0`. Sur les 168 groupes ordinaires à taille normale, le contrôle limité à une ligne écartait 20 dispositions lisibles et 12 chevauchements de la base. Pour « Diplomático » à 375 px en session administrateur dans les deux langues et les deux thèmes, le degré et la contenance tenaient chacun sur deux lignes. La rangée passait pourtant de 104 à 116 px.
- 2026-12-29 — Sur `590875c6`, le compteur peut occuper l’espace au-dessus des emplacements quand les détails sont plus hauts que le titre et les pastilles. Le test de page simule le redimensionnement. La comparaison géométrique inclut désormais les retours à la ligne. Les 156 groupes lisibles retrouvent leurs dimensions et positions, dont les quatre « Diplomático » à 104 px et les quatre « Suze » invitées à 84 px. Seuls changent les 12 groupes avec chevauchement initial à 320 px, pour « Diplomático » côté invité et pour « Suze » et « Diplomático » avec inventaire. Aucune coupure sur les 2 496 éléments du premier jeu ni collision ou coupure sur les 432 groupes du second.
- 2026-12-29 — Ajout à `touches` de `frontend/src/index.css` (671 à 711 lignes) pour y placer les styles de la rangée et respecter le budget. Un essai à 140 020 octets dépassait le plafond. Sur `590875c6`, 139 975 octets gzip, marge de 25, précache conforme de 20 fichiers. `BottleGroupRow.tsx` atteint 87 lignes et `MenuPublicPage.test.tsx` 888 avec le test utilisant le montage existant. Le parcours de bouteilles atteint 115 lignes pour attribuer des identifiants positifs distincts au-delà des maxima de la même réponse. Nouvelle relecture avant validation sur pile.
- 2026-12-29 — Troisième relecture vérifiée sur les builds `c130e8be` et `9a10b785`. À 518 px, le compteur ×3 de « Diplomático » chevauche de 19,17 × 6 px une pastille sur deux lignes dans les deux versions. À 375 et 376 px, la hauteur de « Vieille Réserve spéciale » passe de 160 à 188 px. À 320 px, « Rhum des îles » garde ses 112 px mais son compteur passe dessous. Le jeu supplémentaire comparé cette fois à la base révèle 32 changements sur 292 groupes ordinaires initialement lisibles, retours aux mêmes largeurs compris.
- 2026-12-29 — Sur `3bca66eb`, les mots se répartissent à côté du compteur comme sur la base. La rangée essaie cette disposition et déplace les emplacements dessous si un libellé dépasse la limite droite ou chevauche une pastille. Le test de page couvre les hauteurs de 28, 40, 36 et 20 px et le retour à une disposition compacte. Les 156 groupes ordinaires lisibles du jeu historique, les 292 du jeu supplémentaire et les 241 du nouveau jeu gardent leur géométrie à 100 %. Aucune coupure ni collision mesurée dans les trois jeux, y compris à 200 %. Le premier jeu de 2 496 éléments reste sans coupure.
- 2026-12-29 — `BottleGroupRow.tsx` atteint 92 lignes, `index.css` 721 avec le style du titre et `MenuPublicPage.test.tsx` 920 avec les changements de dimensions sur le même montage. La complexité de la rangée revient de 11 à 10. Les deux fonctions de mesure sont à 6 et 7. Le JavaScript de `3bca66eb` pèse 139 997 octets gzip, précache conforme de 20 fichiers. Marge de 3 octets à recontrôler après intégration de la nouvelle base. Relecture indépendante avant validation sur pile.
- 2026-12-29 — Après intégration de `75ecfa17`, le build `e1fa4afd` dépasse le plafond d’un octet. Sur quatre variantes de présentation des cartes, la disposition de liste et de grille dans `@utility cocktail-card` avec un seul conteneur de badges conserve 89 octets de marge et réduit le total initial. Sur l’arbre frontend `a90dc0b9`, le JavaScript passe de 140 001 à 139 911 octets gzip et le CSS initial de 13 839 à 13 916. Ensemble ils passent de 153 840 à 153 827. Précache conforme de 20 fichiers.
- 2026-12-29 — `9e377b58` reprend ces sources de production avec les assertions de style et le test de changement de vue et de retrait du stock. Les 80 relevés de styles et les cinq jeux de géométrie et de redimensionnement sont identiques à ceux de l’archive vérifiée de `e1fa4afd` sous Chromium isolé. `PublicCocktailItem.tsx` revient à 140 lignes et sa complexité de 25 à 22. `index.css` atteint 758 lignes avec les règles locales, le test de carte 447 pour garder le montage existant. Mesure individuelle des pastilles de bouteilles inchangée. Relecture indépendante et validation sur pile à venir.
- 2026-12-29 — Comparé à l’intégration `e1fa4afd`, le build local de l’arbre frontend `a90dc0b9` réduit le JavaScript initial de 90 octets gzip et ajoute 77 octets de CSS. Ensemble, ils passent de 153 840 à 153 827 octets, soit 13 de moins, ou 12 de moins avec le HTML et le démarrage du thème. Le précache de 20 fichiers gagne 11 octets. L’ensemble des fichiers JavaScript et CSS de `assets` augmente de 39 octets gzip et la distribution hors cartes de sources de 37 octets gzip et 226 bruts. Ces sommes théoriques par fichier au niveau 9 couvrent des ensembles qui se recoupent. L’arbre frontend `960c5ad2` testé sur `9e377b58` diffère de l’arbre compilé par le seul test de carte, exclu du build.
- 2026-12-29 — Face au témoin `c130e8be`, seuls 12 des 168 groupes ordinaires à 100 % du premier jeu de bouteilles changent de géométrie pour corriger des chevauchements à 320 px. Les 156 autres restent identiques. Les deux séries supplémentaires préservent respectivement 292 et 241 dispositions ordinaires lisibles. Ces séries se recouvrent. Les cinq jeux de géométrie et de redimensionnement et les 80 relevés de styles échantillonnés à 375 px concordent avec `e1fa4afd`. Le premier jeu de cartes associe indisponibilité et stock nul. La cascade couvre aussi une offre désactivée sans badge de stock.
- 2026-12-29 — Comparaison de pixels limitée au contenu avant le premier mot artificiel en français sombre administrateur à 100 %. Contre `c130e8be`, un pixel diffère en grille à 320 px pour le candidat et à 375 px pour l’archive intégrée, sans changement géométrique associé ni cause établie.
- 2026-12-29 — Premier ciblé sur `270a0435` contre `75ecfa17`, 22 commandes sur 23, Playwright 84/87. Sur le profil public, deux délais dépassés pendant la navigation de l’historique et la préparation du contexte hors ligne, puis nouveau titre absent à la reconnexion. La collecte nginx a ensuite échoué sur cette pile. Les causes et le coût public initial restent inconnus. Avec une sonde temporaire dans `offline.public.spec.ts` sur `270a0435`, le diagnostic du seul profil public réussit 22/22 avec 344 requêtes. Retrait vérifié à l’octet près.
- 2026-12-29 — Fusion locale de `c52d5a8a` après E-135, limitée à sa fiche et à son test, sans changement du diff E-96. Sur `d8c567ea` propre, arbre frontend `a1e6ae87`, ciblé standard sans sonde avec quatre workers frontend, 23/23 commandes, 3 225 tests frontend, deux passages Smoke et 87/87 Playwright. Les trois parcours publics passent et les quatre collectes nginx aboutissent. Les profils principal, menus, public et mobile consomment 465, 189, 343 et 347 requêtes sur 600, sans 429, réserve minimale de 135. Ce ciblé ne remesure ni le budget ni la couverture.
- 2026-12-29 — Bouteilles personnelles à 320 px côté invité et disposition publique à 375 px, respectivement 28 et 13 appels au premier ciblé sur `270a0435`, puis 28 et 15 sur `d8c567ea`. Les deux appels supplémentaires sont des revalidations GET en 304 des réglages et du détail du menu, sans nouvelle navigation explicite.
- 2026-12-29 — Après D-85, les deux audits du verrou frontend sur `4a4b6b98` (toutes dépendances puis production seule) ne signalent aucune alerte. Les verrous frontend et E2E restent identiques après C-99 et E-119. C-99 modifie le backend de la base, notamment la rétention des copies de restauration. Le diff E-96 contre `eb6ac799` ne touche pas au backend. L’alerte modérée de son verrou relève de D-86. Les installations frontend et E2E du ciblé ne valent pas audit backend.
- 2026-12-29 — Entre les constructions locales de `4a4b6b98` (arbre frontend `934c0c21`) et `0f4c7a00` (arbre `0308474a`), après les deux apports C-99 et E-119, le JS initial passe de 139 914 à 139 902 octets gzip. CSS initial inchangé à 13 916, ensemble de 153 830 à 153 818. Le précache de 20 fichiers baisse de 12 octets, la distribution hors cartes de sources augmente de 68 octets gzip et 235 bruts. Budget, précache et deux feuilles CSS conformes. La marge de 98 octets concerne uniquement la construction locale de `0f4c7a00`. La pile produit une autre entrée.
- 2026-12-29 — Sur `0f4c7a00` propre contre `eb6ac799`, ciblé standard sans sonde avec deux workers frontend, 23/23 commandes, 3 276 tests frontend dans 193 fichiers, deux passages Smoke et 88/88 résultats Playwright sous Chromium 1255, quatre préparations comprises. Les quatre collectes nginx donnent 465, 206, 344 et 344 appels sur 600 (principal, menus, public et mobile), dont 84, 40, 72 et 72 réponses 304. Les cinq appels sans réponse du principal et les deux des menus sont inclus. Aucun 429 ni appel hors fenêtre, réserve minimale de 135.
- 2026-12-29 — Sur ce ciblé, les deux parcours E-96 gardent leurs 28 et 15 appels. À 320 px, la réponse invitée conserve la bouteille publiée et ajoute quatre entrées de test sans écriture pour contrôler le degré et les deux emplacements. À 375 px, le titre du cocktail est vérifié à 100 % et 200 %. Dans le profil principal, seul le premier parcours d’export (16 appels) utilise la nouvelle saisie sans accent d’E-119 et vérifie l’ordre et la graphie accentuée dans les fichiers JSON et CSV. Le second (24 appels) vérifie le refus après déplacement dans un autre onglet.
- 2026-12-29 — Historique, revisite hors ligne et reconnexion passent avec respectivement 20, 11 et 17 appels sur chacun des profils public et mobile. Les 344 appels du profil public standard ne reconstituent ni la connectivité ni le coût du premier échec. La matrice géométrique de `a90dc0b9` reste historique. Le ciblé ne comprend ni audits dédiés ni couverture. Vérification complète du dernier commit propre, relecture et CI à venir.
- 2026-12-29 — Ajout à `touches` de [E-144](E-144-public-js-headroom-after-menu.md) pour étudier séparément la faible marge du chargement invité après E-96. Sur la seule construction locale de `5bd8b9f349ea44138b9a46d95c08ecaefc743ca6` contre `70f932683119772d68df6378ab96bcdbed842022`, les six scripts initiaux totalisent 139 920 octets gzip au niveau 9, calculés fichier par fichier, soit 80 octets de marge. Le comptage des références de préchargement dans le fichier d’entrée ne mesure ni les requêtes ni un gain fonctionnel. Aucune optimisation engagée.
- 2026-12-29 — Sur le build de `5bd8b9f3`, les 998 images échantillonnées ne montrent pas de saut de libellé à la recherche ou au changement de dialogue. Le retrait de la classe compacte change pourtant la hauteur avant peinture et Chromium signale des notifications ResizeObserver non livrées dans 21 des 24 scénarios et les quatre témoins sans observateurs de mesure. Le même build sert de témoin sur `c25f51ad`, qui ne change que le plan.
- 2026-12-29 — Sur `f84588e4`, la rangée se place avant l’observation. Si la classe compacte change pendant une notification, même à hauteur égale, l’observation reprend à l’image suivante. Sur 68 relevés avec montage, recherche, session, dialogue, largeur et taille de texte, les alertes passent de 32 à zéro à géométrie stabilisée identique. Aucune alerte ni déplacement de libellé constaté dans la nouvelle série de 24 scénarios et quatre témoins, 985 images échantillonnées. Le contrôle de recherche ajouté au parcours invité détecte le défaut cinq fois sur cinq avant et passe cinq fois après sur API simulée, sans appel supplémentaire observé. Coût sur pile à remesurer.
- 2026-12-29 — Les 2 496 éléments du jeu des cartes et les 32 256 observations des rangées gardent leur géométrie. Hors lieu extrême, aucune coupe ni intersection détectée sur 30 464 rangées. Les boîtes peuvent se frôler à 0,016 px à 351 px. Ajout à `touches` de [E-145](E-145-public-location-text-and-dialog.md) pour les textes d’emplacements coupés et le défilement horizontal du dialogue, distincts des noms sur les cartes et du badge d’indisponibilité. Les classes de la base ont été réappliquées à une copie de rangée dans le build de `5bd8b9f3`. L’antériorité reste à vérifier sur un build de référence.
- 2026-12-29 — Arbre frontend compilé `0bb66442` sous Node 26, 139 966 octets JS gzip niveau 9 par fichier pour les six scripts initiaux, 34 octets sous le plafond sur cette construction. CSS initial inchangé à 13 930 octets. Précache de 20 fichiers et deux feuilles conformes. L’arbre frontend testé `7132c68b` de `f84588e4` diffère uniquement par le test de la page, exclu de la construction. Vitest 3 329/3 329, couverture des lignes modifiées 33/33 contre `70f93268`. Ciblé réel et complet à venir sur les révisions autorisées.
- 2026-12-29 — L’ancienne assertion de recherche relevait 13 alertes contre 15 dans un témoin prolongé sur le build de `5bd8b9f3`. Les fenêtres différaient et le moment précis des deux écarts reste inconnu. La nouvelle aide attend deux rappels d’animation imbriqués après filtrage puis après effacement, avec le même écouteur. Sur cinq essais à 320 px sous Chromium 1255, elle relève trois alertes par essai sur cette archive et zéro sur celle du correctif `f84588e4`. Une série séparée aux bornes synchronisées confirme une alerte après filtrage puis deux de plus après effacement avant correctif, aucune après. Aucun événement supplémentaire pendant les dix rappels suivants, ni appel ajouté pendant la recherche sur doubles. Le parcours sur pile reste à vérifier.
