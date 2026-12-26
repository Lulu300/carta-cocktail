---
id: E-100
title: "Centrer la bande des catégories avec ses tailles finales"
phase: E
lane: frontend
criticite: basse
effort: S
status: review
owner: agent
depends_on: [E-108]
touches: [frontend/src/pages/public/SectionNav.tsx, frontend/src/pages/public/SectionNav.test.tsx, frontend/src/index.css, frontend/src/pages/public/MenuPublicPage.tsx, frontend/src/pages/public/MenuPublicPage.test.tsx, docs/plan/tasks/E-125-section-nav-focus-offscreen-after-enter-tab.md]
sources: ["14-audit.md §S1", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Constat fait pendant [E-91](E-91-recipe-text-200-percent.md), qui ne modifie pas `SectionNav.tsx`. Le décalage existe aussi sans E-91.

## Problème constaté

À l'ouverture d'un menu, le lien actif de la bande des catégories peut rester 2 px à côté de son centre. Mesuré avec une catégorie sans espaces de 63 lettres, en français, à 320 px, texte à 100 %, vue en grille, Chromium 159.0.8154.6.

### Observé dans la matrice d'E-91

Dans un passage de `048f8366`, tous les liens de la bande sont 2 px plus à droite que dans les autres : le premier commence à -76 px au lieu de -78, à tailles égales. Rien d'autre ne change. `scrollLeft` n'était pas relevé : les valeurs de 92 et 94 px étaient calculées depuis la place du lien. Les deux passages suivants ne montrent pas le décalage.

### Relevé par le diagnostic

160 visites de cette page, nombre fixé d'avance, `scrollLeft` lu directement :

| | `scrollLeft` 94 | `scrollLeft` 92 |
|---|---|---|
| Base `cf84aac3` | 77 | 3 |
| Tête d'E-91 `048f8366` | 78 | 2 |

Les tailles finales sont les mêmes partout (bande de 320 px, lien de 476, placé à 16) et donnent 94. Les cinq décalages font partie des 25 premières visites lancées.

La moitié des visites enregistrait aussi l'état des polices, par simple écoute :

| Inter à l'insertion de la bande | Visites | Décalées |
|---|---|---|
| chargée | 78 | 0 |
| en chargement | 2 | 2 |

Dans ces deux visites, Inter était chargée quand le défilement a été vu, 5 à 7 ms plus tard.

### Autres relevés, sans l’avoir provoqué

| Moteur | Page | Version | Décalage |
|---|---|---|---|
| Firefox sur Linux | menu `unbroken` (catégorie sans espaces), français, 375 px, 200 % | têtes d’E-91 `6d474114` et `2b14a6ae`, un passage chacune | 19 px entre la base et la tête, toutes deux dans Firefox |
| Chromium | bouteilles, français, 375 px, 100 % | base `953adf7d`, sans E-91, un passage sur deux | 2 px (-56 au lieu de -58) |
| Chromium | grille, anglais, 320 px, 100 % | tête d’E-91 `84384ac3`, un passage sur deux | 2 px (-76 au lieu de -78) |

- **Firefox contre Chromium**, même page et même tête : 19,5 et 19,64 px selon le lien. C’est une autre comparaison que les 19 px du tableau.
- Dans Firefox, la base en français n’a jamais montré ce décalage dans les passages mesurés, et la page en anglais non plus.
- Dans ces trois relevés, l’état d’Inter n’était pas noté. Rien ne prouve donc que la police y arrivait en retard.

## Cause mesurée, sous conditions

48 visites de la même page (menu avec une catégorie de 63 lettres, 375 px, texte à 100 %, vue en liste), sur la base `953adf7d` et la tête d’E-91 `84384ac3`, en français et en anglais. L’arrivée d’Inter était **provoquée**, après ou avant le montage de la bande. Chaque ligne vaut pour 12 visites, toutes identiques, sans différence entre les deux versions.

| Moteur | Inter | Largeur du lien, au montage puis à la fin | `scrollLeft` final | Centre attendu à la fin |
|---|---|---|---|---|
| Chromium | après | 472, puis 476 px | 65 | 66,5 |
| Chromium | avant | 476, puis 476 px | 67 | 66,5 |
| Firefox | après | 438, puis 476 px | 47,5 | 66,5 |
| Firefox | avant | 476, puis 476 px | 66,5 | 66,5 |

- `SectionNav.tsx` centre le lien au montage, puis quand la section active change. Dans ces visites, il écrit `scrollLeft` une seule fois, au montage, avec la largeur du moment.
- Inter est déclarée avec `font-display: swap` : avant son arrivée, le texte se mesure dans une police de secours. Quand elle arrive, le lien s’élargit et rien ne recentre la bande.
- L’écart entre les deux conditions est de 2 px dans Chromium et de 19 px dans Firefox. Chromium arrondit au pixel : 66,5 se lit 67.
- Cette mesure est à 100 %, celle de Firefox plus haut à 200 %. Les tailles se ressemblent, ce qui rend la même cause plausible, sans la prouver pour ces visites.

**Pas connu** : la fréquence de ce retard chez un visiteur. Pas essayés sous conditions : 320 px, la vue des bouteilles, le texte à 200 % et WebKit.

## Ce qu'il faut faire

Recentrer le lien actif quand sa taille ou celle de la bande change après le montage, sans déplacer une bande que l'utilisateur a fait défiler. La cause est mesurée ci-dessus : partir d’une police volontairement lente pour voir le défaut, puis sa correction.

## Critères d'acceptation

- [ ] Avec une police qui arrive après le montage, le lien actif finit centré selon ses tailles finales.
- [ ] Une bande déplacée à la main n'est pas recentrée par un changement de taille.
- [ ] Le suivi de la section active pendant le défilement ne change pas.

## Tests à ajouter ou adapter

`SectionNav.test.tsx` : changer la largeur du lien après le montage et contrôler `scrollLeft`, avec et sans défilement par l'utilisateur.

## Points d'attention

- Le premier chargement public n’a plus que 14 octets de marge (139 986 octets sur 140 000, mesurés sur l’arbre frontend `2d6124f1`). Remesurer avant tout ajout de JavaScript aux pages publiques.
- Effet mesuré sur un nom de 63 lettres : 2 px dans Chromium, 19 px dans Firefox. L'effet sur des noms ordinaires n'est pas mesuré.
- Les 160 visites sont dans Chromium seul. Les 48 visites sous conditions couvrent Chromium et Firefox sur Linux, pas WebKit.
- La comparaison complète d’E-91 dans Chromium charge Inter avant le menu, des deux côtés, pour que ce hasard ne la fausse pas. Elle ne montre donc pas ce défaut et ne dit rien de sa correction.

## Journal

- 2026-12-23 — Constat pendant la mesure d'E-91, puis diagnostic de 160 visites sur les deux builds. Identifiant réservé par le coordinateur.
- 2026-12-24 — Relevé unique de 19 px dans Firefox ajouté, pendant E-91. Cause et lien non prouvés, à revoir au début de cette tâche.
- 2026-12-24 — **Observations complétées pendant E-91, sans code.** Le décalage de 19 px dans Firefox a été vu une seconde fois, et 2 px aussi sur la base dans Chromium. La cause est mesurée sous conditions sur 48 visites. La correction reste à faire et la tâche reste ouverte.
- 2026-12-24 — **Relevé de Firefox précisé.** Page `unbroken` en français à 200 % : 19 px entre la base et la tête, 19,5 et 19,64 px par rapport à Chromium. La cause n’est mesurée qu’à 100 %, sous conditions. L’état de la police n’est pas connu pour les visites antérieures du tableau.
- 2026-12-25 — La marge de 14 octets est une mesure historique. Attendre E-108 avant tout ajout au JavaScript public et remesurer le premier chargement sous le plafond de 140 000 octets.
- 2026-12-26 — **Phase 1 locale (base `4b39bec9`, données synthétiques, sans Docker ni pile partagée).**
  - **Budget mesuré avant/après.** Premier chargement gzip sur 140 000 octets : `139 868` octets sur la base (marge `132`), `139 985` octets après correction (`+117` octets, marge `15`, précache `sw.js` inchangé à 22 entrées), en ne touchant que `SectionNav.tsx` et `SectionNav.test.tsx`.
  - **Reproduction et correction.** `SectionNav.tsx` recentre le lien actif sur `ResizeObserver` appliqué à la liste et à ses enfants `<li>` (nécessaire quand un lien précédent s’élargit sans changer la largeur du lien actif, observé sur Firefox), borne la cible à `[0, scrollWidth - clientWidth]` et cesse de recentrer dès qu’un défilement manuel s’écarte de la cible programmée une fois celle-ci atteinte (tolérance de 1 px pour l’arrondi navigateur, sans temporisation arbitraire). Un changement de section active ou le démontage déconnecte l’observateur et retire l’écouteur `scroll`.
  - **Mesures navigateur avant/après (`4b39bec9` vs `e0ec6814`).** 60 cellules par build (20 par moteur : nom de 63 lettres et noms ordinaires, FR/EN, 320 et 375 px, texte à 100 % et 200 % sur `<html>`, Inter préchargée ou retardée par porte serveur, service workers bloqués) + 3 comportements par moteur dans Chromium 159.0.8154.6, Firefox 159.0 et WebKit 27.2 sur macOS. Avant : décalages avec Inter retardée de -1 à -2 px à 100 % (63 lettres), -26 px à 200 % (63 lettres, trois moteurs), -4 à -5 px sur une section intermédiaire ordinaire à 100 %, -6,5 px sur un nom ordinaire français à 200 %, et -27 à -28 px sur redimensionnement 375 → 320 px. Après : toutes les cellules Inter retardée rejoignent exactement leur témoin Inter préchargée dans les trois moteurs (0 px dans Firefox, 0 ou ±0,5 px d’arrondi entier dans Chromium et WebKit), redimensionnement 375 → 320 px à 0 px, défilement manuel à la molette (`246`) conservé après arrivée tardive d’Inter et redimensionnement à 320 px, suivi vertical des sections inchangé et 0 événement `scroll` résiduel après 250 ms.
  - **Limites.** Essais locaux sur macOS avec données synthétiques, service workers bloqués et agrandissement de texte posé sur `<html>` (pas de réglage système mobile, pas de Safari 16 ni de vrai téléphone, pas de pile Docker ni de `verify --full` en phase 1). Si un visiteur interrompt à la main le défilement fluide initial pendant les ~150 à 300 ms avant que la cible soit atteinte sans jamais y parvenir, un redimensionnement ultérieur peut encore recentrer la bande ; hypothèse d’usage rare, non mesurée en production. Marge restante de 15 octets sous 140 000 octets gzip. Critères laissés ouverts jusqu’à la phase 2.
- 2026-12-26 — **Phase 1, suite Option A (sur `e0ec6814`, extension de `touches` à `frontend/src/index.css` validée par le coordinateur).**
  - **Correction de durée non mesurée.** Sur `unbroken63` à 375 px, le défilement fluide initial dure en pratique de 136 à 267 ms dans Chromium, de 532 à 647 ms dans Firefox et de 3 à 205 ms dans WebKit (et non « ~150 à 300 ms » estimés dans l’entrée précédente).
  - **Extension `touches` et budgets reproductibles.** Les styles statiques de la bande, du masque mobile, de l’anneau de focus interne et de l’état `[aria-current='true']` passent dans `@utility section-nav` dans `frontend/src/index.css` (même convention que `@utility quantity-list`, jetons Comptoir, `@media not all and (min-width: 40rem)` et `@media (min-width: 40rem)`, sans requête cachée ni chevauchement avec C-105, C-101 ou C-110). L’import `cx` disparaît de `SectionNav.tsx` parce que seul `<nav>` porte une classe. Deux builds consécutifs identiques donnent : JS initial gzip `139 987` octets sur `140 000` (marge `13` octets, contre `139 868` sur la base `4b39bec9` et `139 985` sur `e0ec6814`), CSS `index-*.css` gzip `13 445` octets (`+86` octets vs `13 359` sur la base, `13 367` sur `e0ec6814`), somme JS + CSS `153 432` octets (`+205` octets vs `153 227` sur la base), précache `sw.js` inchangé à 22 entrées, `css-media-ranges` sans violation. La garde `window.ResizeObserver`, `ACTIVE_BAND_MARGIN` et `prefersReducedMotion()` restent en place, sans stub global.
  - **Corrections P2 et P3.** `SectionNav.tsx` dépend de `[activeId, itemKey]`, conserve `lockedIdRef` et `inFlightRef`, distingue gestes horizontaux (`wheel`, `touchstart`/`touchmove` avec `|dx| > |dy|`) et gestes verticaux, ne verrouille qu’en cas d’écart réel par rapport à la cible (`!isNear(target) && !isNear(clamp(target))`, donc une impulsion ignorée par le moteur ne bloque pas le recentrage), garde le verrou sur défilement manuel après stabilisation par tout autre moyen (clavier `Tab`, barre ou `scroll` direct), ré-observe les `<li>` réinsérés après filtrage et ignore l’inertie d’une bascule rapide A-B-A. `SectionNav.test.tsx` contrôle les règles CSS clés de `@utility section-nav` depuis `index.css` et couvre 100 % des lignes, branches, fonctions et instructions de `SectionNav.tsx` (delta 100 %, 32/32 lignes).
  - **Mesures navigateur trois moteurs (Chromium 159.0.8154.6, Firefox 159.0, WebKit 27.2).** Parité exacte des styles calculés contre `4b39bec9` (`0` écart dans les trois moteurs : thèmes sombre et clair, 375 et 768 px, `prefers-reduced-motion: reduce`, focus clavier `Tab` à `outline-offset: -2px` et activation `Enter`). Matrice 60 cellules : `0 px` d’écart entre Inter retardée et préchargée (`max |delta|` à `0,5 px` d’arrondi entier dans Chromium/WebKit, `0 px` dans Firefox), `0` événement `scroll` après 250 ms, redimensionnement 375 → 320 px à `0 px`, non-régression du défilement manuel à la molette (`246` inchangé avant/après) et suivi vertical identique à la base (`Seasonal Creations` 176, `After-Dinner Spirits` 488). Interruptions horizontales en vol appliquées dans Firefox (`746` et `214,717`) préservées après Inter tardive et redimensionnement 375 → 400 px ; impulsions ignorées dans Chromium/WebKit non inhibantes (`322` après Inter) ; molette verticale et toucher vertical neutres ; toucher horizontal (`520`) et `Tab` clavier après stabilisation (`1026` Chromium/WebKit, `847,183` Firefox) préservés ; recherche avec retrait, réinsertion et élargissement ultérieur du bouton réinséré recentrés (`delta <= 0,5 px`) et position manuelle (`110`) préservée tant que `activeId` ne change pas ; bascules A-B-A (`0/8/16/25 ms`) toutes recentrées à `322` (`12/12`).
  - **Limites.** Mêmes conditions locales macOS sur données synthétiques sans Docker ni `verify --full`. Les gestes tactiles de la sonde navigateur sont émis par événements DOM `touchstart`/`touchmove` (pas de vrai écran tactile). Un défilement sans molette ni toucher immédiatement après une bascule A-B-A synchrone (`0 ms`) sans événement `scroll` intermédiaire, ou suivi d’un élargissement qui ramène `scrollLeft` sur `clamp(target)` avant rétrécissement, peut ne pas verrouiller ; molette et toucher verrouillent dans tous les cas. La marge JS de `13` octets sous `140 000` reste étroite parce que la base `4b39bec9` part déjà à `139 868` : dégager une marge plus large relève d’une autre tâche hors périmètre d’E-100. Critères laissés ouverts jusqu’à la phase 2.
- 2026-12-26 — **Phase 1, suite relecture option A et intégration `02538bc1` (fusion `970fa0a3`, extension de `touches` à `MenuPublicPage.tsx` et `MenuPublicPage.test.tsx` validée par le coordinateur).**
  - **Intégration et budgets reproductibles.** Après fusion de `02538bc1` (`#444`, sans chevauchement), `970fa0a3` passait de `139 987` à `139 991` octets JS initial gzip (marge `+9`, `+4` octets dus aux seuls hachages de chunks de C-105 ; CSS `13 452`, somme `153 443`). Ajouter `focusin` et la copie de coordonnées tactiles dans `SectionNav.tsx` seul dépassait `140 000` (`140 005` en ligne, `140 019` avec hook). L’extraction des styles statiques de la barre collante et du sélecteur de vue dans `@utility menu-toolbar` (`frontend/src/index.css`, sans requête supplémentaire et sans toucher au reste de la page) ramène le build final (vérifié deux fois octet pour octet) à **`139 933` octets JS initial gzip** (marge `+67` octets, au-dessus de la variation de hachage observée), CSS `index-*.css` à `13 638` octets (`+186` vs `970fa0a3`), somme JS + CSS à `153 571` octets (`+128` vs `970fa0a3`), précache `sw.js` inchangé à 22 entrées et `css-media-ranges` à `0` violation.
  - **Correctifs P2 et P3.** `SectionNav.tsx` extrait le recentrage dans le hook local `useCenterActiveLink`, ajoute `focusin` filtré sur `event.target !== link` (évite de verrouiller un clic A-B-A sur le lien actif tout en protégeant `Tab` en vol), copie les coordonnées primitives `touchX`/`touchY` à `touchstart` (sans conserver d’objet `Touch` potentiellement réutilisé sur WebKit mobile, tout en gardant la distinction horizontale/verticale) et retire le test redondant `!isNear(target)` (les navigateurs bornent `scrollLeft` avant `ResizeObserver`, y compris aux butées et au rebond). `frontend/src/index.css` ajoute `position: relative` sur `.section-nav > ul` pour corriger le décalage d’`offsetLeft` au-delà de `400 px` (défaut préexistant sur la base). `ResizeObserverMock` reste local dans `SectionNav.test.tsx` : aucun autre fichier de `frontend/src/` n’utilise `ResizeObserver`.
  - **Mesures navigateur avant (`970fa0a3`) / après (Chromium `159.0.8154.6`, Firefox `159.0`, WebKit `27.2`).**
    - **Clavier `Tab` en vol (P2 #1)** : `Tab` vers « Sans alcool » pendant le défilement initial était perdu après Inter sur `970fa0a3` (`1026 → 322` Chromium/WebKit, `847,18 → 322` Firefox, focus hors bande) et reste désormais conservé (`1026 → 1026` Chromium/WebKit, `847,18 → 847,18` Firefox, focus visible dans la bande). `Entrée` puis `Tab` en vol : préservé dans WebKit (`1026 → 1026`, perdu à `322` avant) ; dans Chromium/Firefox où « Sans alcool » était déjà visible à 80 ms, `Tab` ne déplace pas la bande et Inter recentre à `322`. `focusin` sans déplacement (`preventScroll`) recentre à `322` dans les trois moteurs.
    - **Tactile synthétique avec objet `Touch` muté en vol et Inter libérée avant la fin (P2 #2)** : glissement horizontal perdu à `322` avant dans les trois moteurs, verrouillé après (`190` Firefox/WebKit, `216` Chromium sans retour à `322`) ; glissement vertical non bloquant (`322` dans les trois moteurs). Essais par événements DOM synthétiques, distincts d’un écran tactile natif.
    - **Centrage large indépendant par `getBoundingClientRect()` (P3 #4)** : sur cartes cocktails et bouteilles (`APEROS`), le décalage passe de `-0,97/-1,03` px à `430 px` et `-31,44/-31,02/-30,44` px à `768 px` (`offsetParent: DIV`) à `<= 0,73 px` (`1,2 px` WebKit bouteilles `430 px`, `offsetParent: UL`), butée droite bornée.
    - **Styles calculés et non-régressions.** `0` écart inattendu contre `970fa0a3` sur cartes cocktails et bouteilles (`320/375/430/768 px`, sombre/clair, survol `rgb(242, 232, 216)`, focus clavier `2px` accent à offset `2px` sur le sélecteur de vue et `-2px` sur `SectionNav`, position collante à `56 px` sous l’en-tête au défilement `450 px`, bascule grille/liste, mouvement réduit et `display: none` à l’impression). Matrice 60 cellules (`0 px` Inter retardée vs préchargée, `0` événement après 250 ms), `stripResize` `0 px`, molette manuelle `246`, suivi vertical `176 / 488`, recherche retrait/réinsertion et `12/12` bascules A-B-A (`0/8/16/25 ms` à `322`) tous verts.
  - **Rectifications du Journal précédent et limites exactes.** Le delta de `91ebc57c` était `51/51` (et non `32/32`, mesuré avant commit) ; le delta final contre `origin/develop` est `57/57` (`100 %`, couverture `SectionNav.tsx` à `100 %` lignes/branches/fonctions/instructions). La parité CSS réduit `transition-property` à `color, border-color` sur les liens de section et `color, background-color` sur le sélecteur de vue. Limites restantes : (1) si une impulsion molette horizontale est ignorée par Chromium ou WebKit **et** qu’Inter arrive avant la fin de l’animation en cours (mesuré : `atRelease 162 / 649 → 296` au lieu de `322`), le recentrage est inhibé jusqu’à la section suivante ; (2) un élargissement de fenêtre qui ramène `scrollLeft` sur `clamp(target)` avant un rétrécissement ne verrouille pas (la position manuelle a déjà été perdue par le navigateur), y compris après molette ou toucher ; (3) un défilement manuel sans molette, toucher ni `focusin` pendant une animation encore en vol (`inFlight` vrai) n’est pas verrouillé ; (4) essais locaux macOS sur données synthétiques et événements tactiles DOM synthétiques, sans vrai téléphone iOS/Android, sans Safari 16, sans Docker ni `verify --full` en phase 1. Critères laissés ouverts jusqu’à la phase 2.
- 2026-12-26 — **Phase 1, clôture locale pour relecture (code figé `71473281`, comparaison directe à `develop` `02538bc1`, statut `review`).**
  - **Budget exact contre `develop` `02538bc1` pur.** Build isolé de `02538bc1` par `git archive` (deux builds identiques, Node 26.15.0) : entrée JS `assets/index-CZ3GxsPk.js` (`25 063` octets gzip), JS initial total `139 870` octets gzip (marge `+130`), CSS `assets/index-B5tFg2dj.css` (`13 364` octets gzip), somme JS + CSS `153 234` octets gzip. Sur la tête de code figée `71473281` (deux builds identiques) : entrée JS `assets/index-BBScUr-D.js` (`25 126` octets gzip), JS initial total `139 933` octets gzip (marge `+67` sous `140 000`), CSS `assets/index-D9jzMZtJ.css` (`13 638` octets gzip), somme JS + CSS `153 571` octets gzip. **Coût complet d’E-100 contre `develop` `02538bc1` : `+63` octets JS initial gzip, `+274` octets CSS gzip, `+337` octets au total** (le `+128` de l’entrée précédente ne mesurait que l’écart contre `970fa0a3`, qui incluait déjà l’option A). Précache `sw.js` inchangé à `22` fichiers, aucune requête supplémentaire, `0` violation `css-media-ranges`. La marge JS de `+67` octets provient du transfert des styles statiques de `SectionNav` et de la barre collante de `MenuPublicPage` vers `frontend/src/index.css`, hors plafond JS seul de `140 000` octets.
  - **Trace Chromium `190 → 216` (+26 px).** Sur `71473281` (application servie non modifiée, instrumentation en `addInitScript` sur `scrollLeft`, `scrollTo`, `scrollBy` et `ResizeObserver`, témoin non instrumenté identique à `216`), `SectionNav` n’écrit `scrollLeft` qu’une fois (`t = 53,4 ms`, `296`), puis déconnecte `ResizeObserver` à `t = 106,4 ms`, avec zéro écriture JS après le `scrollTo({ left: 190, behavior: 'instant' })` de la sonde (`t = 94,6 ms`). L’hypothèse d’un ancrage Blink sur Inter est écartée : avec Inter retenue 900 ms après le glissement, `scrollLeft` passe déjà à `216` avant la libération d’Inter et reste à `216` après (`overflow-anchor: none` donne encore `201`). L’écart de `+11` à `+26 px` vient d’une image résiduelle du défilement fluide initial coupé par la sonde ; la valeur `26 = 322 − 296` est fortuite. Aucune écriture de recentrage après verrou.
  - **Focus hors bande après `Entrée` puis `Tab` (cas 1b) et fiche E-125.** Reproduit au clavier réel dans Chromium `159.0.8154.6` et Firefox `159.0` sur `develop` `02538bc1` pur comme sur la branche : « Sans alcool » est encore visible dans `[0 ; 375]` à l’instant du `Tab` (`[191,75 ; 349,38]` Chromium, `[289,55 ; 446,77]` Firefox), le défilement fluide vers `296` se poursuit et pousse le bouton focalisé hors bande (`[838,75 ; 996,38]` Chromium, `[838,77 ; 995,98]` Firefox ; WebKit le garde visible à `1026`, `[171,72 ; 341,09]`). Défaut préexistant consigné dans la fiche distincte [E-125](E-125-section-nav-focus-offscreen-after-enter-tab.md), ajoutée à `touches`, sans correctif dans E-100. Commentaire bref ajouté en anglais sur le filtre `event.target !== link` dans `SectionNav.tsx` (`71473281`).
  - **Rejeu complet sur build final figé `71473281` (`assets/index-BBScUr-D.js`, `assets/index-D9jzMZtJ.css`, empreintes SHA-256 vérifiées identiques avant et après chaque sonde).**
    - **Parité CSS directe contre `develop` `02538bc1`** (27 configurations sur trois moteurs, cocktails et bouteilles, `320/375/430/768 px`, thèmes sombre et clair, mouvement réduit, survol à `768 px` en sombre, focus clavier, barre collante à `56 px`, bascule grille/liste, impression `display: none`) : seule différence observée, `navList.position: static → relative` ; `11/12` captures appariées identiques octet pour octet, la 12e (`chromium-cocktails_dark_768`) diffère de 79 pixels d’un niveau (`1/255`) sur l’icône de recherche. Effet secondaire bénéfique hors `color-mix` : le repli de fond en thème clair suit désormais la couleur opaque du thème au lieu du brun sombre `#15110ef2`.
    - **Nouvelles cellules Inter retardée/préchargée sur carte de bouteilles (`APEROS`) et bande `768 px` qui déborde (`getBoundingClientRect()`).** Bouteilles `375 px` `100 %` : `develop` retardé reste décalé de `+8,51 / +6,39 / +9,51 px` (Chromium / Firefox / WebKit), `71473281` rejoint le témoin préchargé (`+0,51 / +0,39 / +0,51 px`). Bouteilles `375 px` `200 %` : `develop` retardé reste décalé de `+65,59 / +69,19 / +66,59 px`, `71473281` rejoint le témoin préchargé (`+0,59 / -0,31 / +0,59 px`). Cocktails `768 px` `100 %` (section intermédiaire) : `develop` passe de `-31,44 / -31,02 / -30,44 px` en préchargé (`offsetParent: DIV`) et `-23,44 / -24,52 / -23,44 px` en retardé à `-0,44 / -0,02 / +0,56 px` sur `71473281` dans les deux cas (`offsetParent: UL`).
    - **Matrice 60 cellules, cas limites et comportements.** Matrice 60 cellules sur le build figé : `0 px` d’écart entre Inter retardée et préchargée dans les trois moteurs (`max |delta| <= 0,5 px` Chromium/WebKit, `0 px` Firefox), `0` événement `scroll` après 250 ms, `stripResize` `0 px`, molette manuelle `246` préservée après Inter et `320 px`, suivi vertical `176 / 488` inchangé (au-dessus de `400 px`, la position horizontale suit le centrage corrigé), interruptions molette en vol préservées dans Firefox (`746` et `222,85`), impulsions ignorées dans Chromium/WebKit non bloquantes (`322`), molette verticale neutre, recherche retrait/réinsertion recentrée (`<= 0,5 px`). `Tab` en vol (`1026` Chromium/WebKit, `847,18` Firefox) et toucher DOM synthétique avec objet `Touch` muté (`216` Chromium, `190` Firefox/WebKit ; vertical `322`) confirmés.
  - **Rectifications de formulation et limites exactes.**
    - **Centrage large (`430` et `768 px`).** Sections intermédiaires à `0,73 px` au plus partout **sauf `1,20 px` sur bouteilles à `430 px` sous WebKit** (troncature entière d’`offsetLeft`/`offsetWidth` à `484` pour un centre réel vers `485,2` ; l’ancien défaut de marge compensait par hasard).
    - **Bascules A-B-A par clic scripté (`element.click()`, sans focus).** `11/12` recentrages à `322` dans le relevé figé (`4/4` Chromium, `4/4` Firefox, `3/4` WebKit où `16 ms` est resté une fois à `296` sur une fenêtre d’une trame : `scroll` à `±1 px` remet `inFlightRef` à faux juste avant une trame d’inertie WebKit et le premier rappel `ResizeObserver` ; `7/7` dans un contrôle ciblé WebKit de `8` à `25 ms`). Le filtre `event.target !== link` n’explique pas les clics scriptés ; il couvre le retour du focus réel sur le lien actif.
    - **Preuve `focusin` sans déplacement.** Le cas 1c (`focusin` sur le lien actif après stabilisation) n’exerce pas l’écouteur ; la preuve provient du cas 1b dans Chromium et Firefox (un autre lien reçoit le focus sans faire défiler la bande, puis Inter recentre à `322`).
    - **Limites distinguant mesuré et déduit.** (1) Faux verrou jusqu’à la section suivante si un geste sans effet et l’arrivée d’Inter tombent dans la même animation : **mesuré** pour une molette horizontale ignorée dans Chromium (`202 → 296`) et WebKit (`217 → 296`), **déduit** du code pour un `Tab` vers un lien déjà visible ou un toucher horizontal sans effet (fenêtre `< 0,3 s` dans Chromium et WebKit). (2) Molette, `Tab`, `Entrée` et survol souris sont des entrées réelles du moteur ; le toucher (`touchstart`/`touchmove` + `scrollTo`) est synthétique DOM et ne prouve ni le geste d’un doigt ni l’arrêt natif de l’animation au contact ; A-B-A et le centrage large utilisent des clics scriptés. (3) Un élargissement qui efface la position manuelle en ramenant `scrollLeft` sur `clamp(target)`, ou un défilement manuel sans molette, toucher ni `focusin` pendant une animation en vol, ne verrouille pas. (4) Le delta `57/57` (`100 %`) couvre `SectionNav.tsx` seul (`MenuPublicPage.tsx` et `index.css` n’y comptent pas) ; les tests CSS unitaires contrôlent la présence de règles dans `index.css`, tandis que les sondes navigateur vérifient le rendu calculé. Essais locaux macOS sur données synthétiques, sans vrai téléphone, sans Safari 16, sans Docker ni `verify --full`. Critères laissés ouverts jusqu’à la phase 2.
