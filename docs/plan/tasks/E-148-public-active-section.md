---
id: E-148
title: "Indiquer la seule section lisible sous la barre de la carte publique"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [E-139]
touches: [frontend/src/pages/public/SectionNav.tsx, frontend/src/pages/public/SectionNav.test.tsx, e2e/tests/search.public.spec.ts]
sources: []
branch: fix/E-148-public-active-section
pr: 525
---

## Contexte

Sur la carte publique, [SectionNav](../../../frontend/src/pages/public/SectionNav.tsx) souligne la section courante et la signale par `aria-current="true"`. [E-11](E-11-public-menu-ux.md) prévoit que cet indicateur suit le défilement. Les contrôles de [E-139](E-139-public-header-dashboard-link.md) ont révélé un écart déjà présent sur sa base.

## Problème constaté

1. Ouvrir en invité une liste de cocktails en français, thème sombre, site « 🍸 Carta », sans recherche. Prévoir deux sections « Aperitif » et « Classics » de dix cocktails chacune. À 320 × 812 px, régler la racine à 200 % (32 px). Attendre les polices et la stabilisation en haut de page.
2. Cliquer sur « Classics » ou y aller avec Tab puis appuyer sur Entrée. Laisser le défilement se terminer sans autre action.
3. Le titre « Classics » et la première recette de cette section sont lisibles. Le bouton « Classics » garde le focus. Pourtant, le seul bouton souligné et marqué courant est « Aperitif », dont toute la section est cachée.

Sur `6888be57`, `baffe34e5` et `dbe74d93`, les 24 passages depuis le haut (huit par révision) donnent ce résultat au repos, en mouvement normal et réduit, avec et sans instrumentation. Les barres occupent les 364 premiers pixels. La première section finit à 272,23 px, la seconde commence à 368,23 px. La bande observée de 243 à 325 px rencontre la première derrière la barre. La page atteint 4 412 px sur un maximum de 8 158. Sur `dbe74d93`, quatre passages clavier prolongés montrent encore l’écart après 3,6 secondes.

## Ce qu'il faut faire

Rétablir la concordance entre l’indicateur visuel, l’état accessible et la seule section lisible à l’arrêt, hors butée. Préserver la position de l’ancre, le suivi du défilement manuel et le parcours clavier. La priorité entre plusieurs sections lisibles ou en butée reste hors périmètre.

## Critères d'acceptation

- [x] Dans le scénario décrit, après clic ou Entrée, avec et sans mouvement réduit, seul le bouton « Classics » est souligné et porte `aria-current="true"` au repos. Le titre de la section reste visible sous les barres et le bouton conserve le focus après Entrée.
- [x] À cette même position hors butée, le résultat concorde après un défilement seul, un aller-retour de 64 px à la molette et une activation depuis 500 px. Le suivi continue quand on remonte dans la première section.
- [x] À 320 × 812 px et 100 %, puis à 320 × 1 024 et 320 × 1 280 px et 200 % sur la carte longue, « Classics » reste courante après le saut.
- [x] Le centrage horizontal, le geste manuel et la visibilité du bouton atteint par Tab ou Maj+Tab pendant le mouvement sont préservés, y compris après chargement tardif de la police.

## Tests à ajouter ou adapter

- Dans [SectionNav.test.tsx](../../../frontend/src/pages/public/SectionNav.test.tsx), couvrir le changement après activation, le retour manuel et le maintien du focus. Conserver les cas de filtrage, de mouvement réduit et de navigation de [E-100](E-100-section-nav-centring.md) et [E-125](E-125-section-nav-focus-offscreen-after-enter-tab.md).
- Montrer l’échec puis la réussite en navigateur. Examiner les deux sections déjà créées dans [search.public.spec.ts](../../../e2e/tests/search.public.spec.ts) avant filtrage. Vérifier la géométrie et la marge de défilement disponible avant de réutiliser cette visite. Mesurer le quota avant toute visite supplémentaire.
- Sur API simulée, reprendre la carte longue et les témoins. Relever ensemble les deux blocs, le titre, le bas des barres, le défilement et son maximum, le focus et tous les boutons courants. Attendre des positions et un état stables sans attendre la valeur espérée. Contrôler aussi les hauteurs 910 et 930 px et comparer les moteurs pris en charge.

## Points d'attention

Les preuves au repos portent sur Chromium sans interface, à 320 px en liste invitée française sombre, avec agrandissement de la racine. Deux images ou une seconde peuvent précéder la fin du mouvement. Un bouton focalisé et une ancre bien placée ne prouvent pas que la bonne section est marquée.

Avec un seul cocktail dans « Classics » à 1 280 px de haut, la page s’arrête en butée et les deux sections restent lisibles. Conserver ce cas comme témoin sans imposer de priorité. Remesurer le chargement public avant tout ajout de JavaScript et respecter le plafond de 140 000 octets gzip.

## Journal

- 2026-12-30 — Écart confirmé sur la base d’E-139 et ses deux révisions. Reprendre les mesures sur la base intégrant [E-139](E-139-public-header-dashboard-link.md). Le défaut se reproduit sans recherche. Cette fiche ne partage aucun chemin avec [E-98](E-98-search-count-200-percent.md) ni [E-147](E-147-public-site-name-breakpoints.md). Si l’une de ces corrections est intégrée, coordonner une nouvelle mesure de la hauteur de l’en-tête et de la barre sur la base commune. Aucune des deux ne conditionne le démarrage.
- 2026-12-31 — Reprise sur `6825c61f`, avec E-139 et E-98 intégrées. Remesure avant correction dans Chromium sans interface, à 320 × 812 px et 200 %. En-tête 112 px, bas des barres 364 px, fin de la première section 272,36 px, titre de la seconde 368,36 px, défilement 3 635 sur 6 604. Le défaut se reproduit après clic, Entrée, défilement seul et molette. Il existe aussi à 910 px de haut, selon le mouvement. À 930, 1 024 et 1 280 px, la seconde section est déjà courante.
- 2026-12-31 — Correction sur `94e0ee2f`. La bande observée garde son rôle. Si la section qu’elle retient finit au-dessus de la marge de défilement, donc derrière les barres, la première section qui dépasse cette marge prend sa place. Le choix entre sections lisibles et en butée ne change pas. Sur 1 220 positions comparées par moteur, dont plus de 550 avec plusieurs sections lisibles, seules changent les 138 ou 139 où la section marquée était cachée. Il n’en reste aucune.
- 2026-12-31 — Mêmes critères vérifiés dans Chromium, WebKit et Firefox sur le build réel et l’API simulée, y compris le centrage, le geste horizontal, Tab et Maj+Tab pendant le mouvement et la police tardive. JavaScript initial gzip niveau 9 de 138 887 à 138 996 octets, marge de 1 004. CSS public de 14 577 octets et précache de 20 fichiers inchangés.
- 2026-12-31 — Le parcours « keeps the available cocktails » de `search.public.spec.ts` a deux sections et assez de défilement à 200 % pour ne pas finir en butée. L’assertion y est ajoutée sans visite ni requête. Elle échoue sur le build de la base et passe après correction. Restent le parcours sur pile avec son coût réel en requêtes, le ciblé, le complet, la CI et la relecture. Les critères restent ouverts jusque-là.
- 2026-12-31 — Écart relevé en relecture et confirmé. Sur `94e0ee2f`, un clic ou Entrée vers une section plus haute laissait la marque sur la section de départ pendant les premières images, à 100 et 200 %, alors que la base marquait aussitôt la cible. Corrigé sur `e3f01640`. La cible est marquée dès le clic. Tant qu’elle est derrière les barres et que le défilement n’est pas fini, la bande décide seule et peut marquer les sections traversées, comme sur la base. Dans Chromium, WebKit et Firefox, les 20 cas relevés par moteur ont la même marque que la base au départ, et la bonne à l’arrêt, contre 16 sur 20 avec la base.
- 2026-12-31 — Contrôles repris sur `e3f01640` dans les trois moteurs. Aucun échec des critères, mêmes résultats sur les 1 220 positions et parcours simulé réussi. Ces positions sont un échantillon à 320 px au pas de 24 px, pas une preuve pour toutes les tailles. JavaScript initial gzip mesuré à 139,06 Ko pour 140, CSS et précache de 20 fichiers inchangés.
- 2026-12-31 — Limites connues. Une section qui dépasse de moins de 4 px sous les barres à 200 % compte comme cachée, cas jamais atteint par les relevés. Un coup de molette pendant un saut vers le haut à 200 % peut faire passer brièvement la marque par la section lisible du moment dans Chromium. Non mesurés, une fenêtre basse à 100 %, les cartes de bouteilles, la bascule grille ou liste et un changement de taille du texte sans défilement.
- 2026-12-31 — `cf09c220` (E-124) intégrée par un commit de fusion, sans conflit ni fichier commun. Entrée sur la remontée et commentaire de `SectionNav.tsx` corrigés, sans changement de comportement. Deux limites s’ajoutent. Dans Chromium, un saut vers le haut arrêté par un script laisse la cible marquée, comme sur la base. Dans un navigateur sans `scrollend`, une remontée arrêtée par la molette, le clavier ou un doigt immobile peut laisser revenir le défaut à 200 %, cas déduit du code et non reproduit. Les mesures en navigateur et le budget datent de `6825c61f` et restent à refaire sur la base de publication. Le ciblé et le complet réels sont à lancer.
- 2026-12-31 — `fda8e573` (E-116) intégrée par `bad50197`, sans conflit ni fichier commun. Ciblé réel réussi sur ce commit, 3 783 tests frontend et 89 exécutions Playwright sur 89. Le parcours étendu de `search.public.spec.ts` passe pour la première fois sur une vraie pile, en 3,0 s sur Chromium et 2,7 s sur Pixel 7 émulé, avec 19 requêtes chacun. Les quatre piles gardent au moins 122 places sur 600, sans 429.
- 2026-12-31 — Critères cochés et clôture pour la PR #525. Le détail des critères (molette, tailles d’écran, centrage, geste, Tab et Maj+Tab, police tardive) repose sur les relevés de `e3f01640` et `106a2187` dans Chromium, WebKit et Firefox, sur API simulée. Seul un commentaire a changé depuis dans `SectionNav.tsx`, et ces relevés n’ont pas été refaits. La pile ne vérifie que la section marquée au repos à 200 %, dans Chromium. Le complet sur le dernier commit, le budget remesuré et la CI sont dans la PR. Les limites notées plus haut restent. Safari 16, un appareil réel et un lecteur d’écran n’ont pas été essayés.
