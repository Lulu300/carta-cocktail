---
id: E-125
title: "Garder le lien focalisé visible dans la bande des catégories après Entrée puis Tab"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [E-100]
touches: [frontend/src/pages/public/SectionNav.tsx, frontend/src/pages/public/SectionNav.test.tsx]
sources: []
branch: fix/E-125-section-nav-focus-offscreen-after-enter-tab
pr: 466
---

## Contexte

Relevé pendant les vérifications clavier d’[E-100](E-100-section-nav-centring.md), puis mesuré directement sur `develop` `02538bc1` avant l’application d’E-100.

## Problème constaté

Lorsqu’un visiteur active une catégorie au clavier avec `Entrée` puis passe rapidement au lien suivant avec `Tab` pendant le défilement fluide horizontal de la bande, le bouton qui vient de recevoir le focus peut sortir entièrement de la zone visible dans Chromium et Firefox.

### Mesures au clavier réel

Menu synthétique avec une première catégorie de 63 lettres sans espace (`unbroken63`), français, largeur 375 px, texte à 200 %, `prefers-reduced-motion: no-preference`, police Inter retardée par porte serveur. Séquence exécutée avec de vraies touches clavier (`Alt+Tab` et `Alt+Maj+Tab` dans WebKit sur macOS, `Tab` et `Maj+Tab` dans Chromium et Firefox) : `Tab` jusqu’à « Digestifs de la cave », `Entrée`, trois `Maj+Tab` jusqu’à la première catégorie, `Entrée`, pause de 80 ms, puis deux `Tab` jusqu’à « Sans alcool ».

Sur `develop` `02538bc1` (sans E-100) :

| Moteur | Juste après `Tab` (« Sans alcool » vs `[0 ; 375]`) | Après stabilisation avant Inter | Après arrivée d’Inter |
|---|---|---|---|
| Chromium 159.0.8154.6 | `[191,75 ; 349,38]`, `scrollLeft` 943 (visible) | `[838,75 ; 996,38]`, `scrollLeft` 296 (hors cadre) | `[901,72 ; 1071,09]`, `scrollLeft` 296 (hors cadre) |
| Firefox 159.0 | `[289,55 ; 446,77]`, `scrollLeft` 823,82 (visible) | `[838,77 ; 995,98]`, `scrollLeft` 296 (hors cadre) | `[901,77 ; 1071,15]`, `scrollLeft` 296 (hors cadre) |
| WebKit 27.2 | `[383,77 ; 541,36]`, `scrollLeft` 751 (hors cadre) | `[108,77 ; 266,36]`, `scrollLeft` 1026 (visible) | `[171,72 ; 341,09]`, `scrollLeft` 1026 (visible) |

Sur la branche d’E-100 (`f39ca8db`), Chromium et Firefox produisent le même décalage avant Inter (`scrollLeft` 296, bouton focalisé à `[838,75 ; 996,38]` et `[838,77 ; 995,98]`), puis l’arrivée d’Inter recentre la section active à 322 (`[875,72 ; 1045,09]` et `[875,77 ; 1045,15]`). WebKit garde « Sans alcool » visible à 1026 (`[171,72 ; 341,09]`).

### Cause

- **Chromium.** Au moment où `Tab` pose le focus sur « Sans alcool », ce bouton se trouve encore dans la zone visible `[0 ; 375]`. Le navigateur ne déclenche pas de défilement de révélation et laisse courir l’animation fluide déjà lancée par `SectionNav.tsx` vers 296, qui repousse le lien focalisé hors écran.
- **Firefox.** Juste après `Tab`, la section active est « Classiques » (`scrollLeft` 823,82) ; elle ne redevient la première catégorie qu’ensuite. Le défilement vertical de la page change donc la section active en cours de route, et l’écriture finale vers 296 part très probablement **après** le déplacement du focus (déduit des relevés). Couper seulement l’animation déjà en cours au moment du focus ne suffirait donc pas dans Firefox.
- **WebKit (`Alt+Tab`).** Au moment du `Alt+Tab`, « Sans alcool » est déjà sorti à droite ; le navigateur défile pour le révéler (`scrollLeft` 1026) et coupe l’animation en cours.

**Non mesuré.** `prefers-reduced-motion: reduce`, navigation avec `Maj+Tab` sans pause intermédiaire, lecteurs d’écran et navigateurs mobiles réels.

## Ce qu'il faut faire

Empêcher le centrage programmé dans `SectionNav.tsx` de faire sortir du cadre un bouton qui vient de recevoir le focus clavier, aussi bien lorsqu’une animation fluide est déjà lancée (Chromium) que lorsqu’un changement de section active arrive juste après le déplacement du focus pendant le défilement vertical (Firefox). Conserver le centrage du lien actif lors d’un changement de section normal ou d’une arrivée tardive de police.

## Critères d'acceptation

- [x] Dans Chromium, Firefox et WebKit (`Alt+Tab` sur macOS), après `Entrée` sur une catégorie puis `Tab` vers un autre lien pendant le défilement, le lien focalisé reste visible dans la bande à la fin du mouvement, y compris si la section active change encore pendant le défilement vertical, puis après arrivée tardive d’Inter.
- [x] Un simple `Entrée` ou clic sur une catégorie, sans déplacement ultérieur du focus vers un autre lien, continue de centrer la section active.
- [x] Les comportements vérifiés par [E-100](E-100-section-nav-centring.md) (police tardive, position manuelle, suivi vertical, mouvement réduit et bascules rapides) ne régressent pas.

## Tests à ajouter ou adapter

- `SectionNav.test.tsx` : couvrir le déplacement du focus vers un autre bouton pendant un défilement fluide déjà lancé **et** un changement de section active survenant après ce déplacement du focus.
- Mesure navigateur avant et après dans Chromium, Firefox et WebKit (`Alt+Tab` sur macOS) avec de vraies touches `Entrée` et `Tab`, en vérifiant la position du bouton focalisé par `getBoundingClientRect()` par rapport à la bande.

## Points d'attention

- Contrôler le budget JavaScript public (plafond de 140 000 octets gzip) avant toute modification de `SectionNav.tsx`.
- Ne pas casser le comportement sur `focusin` lorsque le focus reste sur le lien actif (clic ou `Entrée` sans `Tab` ensuite).
- Vérifier que l’interruption éventuelle du défilement fluide ne laisse pas de boucle `scroll` ni d’effet sur le défilement vertical de la page.

## Journal

- 2026-12-26 — Fiche créée depuis la branche d’[E-100](E-100-section-nav-centring.md) après reproduction au clavier réel sur `develop` `02538bc1` dans Chromium 159.0.8154.6 et Firefox 159.0 (défaut préexistant, hors périmètre d’E-100).
- 2026-12-27 — **Diagnostic sur la base fixe `2e79fb279b262663158fb23ff4634a1ec80f9092`** (66 visites locales). Une fois stabilisé le premier déplacement vers « Digestifs de la cave », le retour vers la première catégorie puis deux Tab après 80 ms perd « Sans alcool » dans Chromium et Firefox. Précision sur la cause ci-dessus : le setter délégué montre une **nouvelle écriture vers 296 après le focus dans les deux moteurs**, pendant que la section active évolue. L’essai distinct à 4 500 px de hauteur, sans mouvement vertical, n’a pas reproduit de perte complète par l’animation seule, sans en exclure la possibilité. À 15 ms, les trois moteurs perdent le bouton, avec et sans interception du setter. En mouvement réduit, il reste seulement 24,28 à 24,42 px dans le fondu de bord après Inter.
- 2026-12-27 — **Correctif local `26097500dafb65a4ab7420c886e6380098e66797`, à relire.** Le relâchement de Tab identifie le bouton atteint. Tant qu’il garde le focus, le centrage horizontal tient compte de sa visibilité, y compris si la section active change ou si Inter arrive. Entrée ou clic rend la priorité à l’actif. Le filtrage réobserve les éléments sans transférer l’état du geste entre deux effets. Les deux tests de régression échouaient avant modification (bord droit à 997 et 445,5 px pour 375 px), puis passent avec les six autres nouveaux tests et les 40 tests antérieurs de SectionNav.
  - **Build figé et clavier.** Sur 111 visites synthétiques locales (Chromium 159.0.8154.6, Firefox 159.0, WebKit 27.2 avec Alt+Tab sur macOS), les 24 passages à 15 et 80 ms, mouvement normal et réduit, avec et sans interception, gardent « Sans alcool » entièrement visible à la fin et après Inter. Dans les traces à 80 ms, bande [0 à 375], scrollLeft 1 027 / 1 026 / 1 026, bouton après Inter [170,72 à 340,09] / [171,77 à 341,15] / [171,72 à 341,09], scrollY final 403 / 403,2 / 403 comme sur la base. Les six passages inverses gardent « Classiques » entier. Les 12 témoins Entrée et clic recentrent à 296 puis 322. Après nouvelle activation explicite de « Sans alcool », la section observée peut redevenir « Classiques » et c’est elle qui est centrée. Aucun appel supplémentaire à scrollIntoView dans les 48 passages tracés de la matrice principale, aucun événement de défilement résiduel pendant les 250 ms de contrôle final.
  - **E-100.** Inter préchargée ou retardée aboutit à 322, position manuelle à la molette 246 conservée à 375 puis 320 puis 375 px, recherche et réinsertion, suivi vertical, Tab en vol, gestes en vol et bascules rapides contrôlés. Les clics souris réels sur « Sans alcool » → « Classiques » → « Sans alcool » sont attestés dans les trois moteurs à hauteur 4 500 px. À hauteur 812 px, l’observateur peut modifier la section en chemin. Le toucher est simulé au DOM. Ni téléphone physique, ni lecteur d’écran, ni Safari 16.
  - **Coût et contrôles.** Node 26.15.0, cartes cachées, six modules JS initiaux à 139 997 octets gzip niveau 9, soit +21 par rapport à 139 976 et **3 octets de marge** à remesurer à l’intégration. CSS initial inchangé à 13 670 octets, précache 20 fichiers, aucun module admin détecté au démarrage ou dans le précache, aucune violation css-media-ranges. Format, types, lint et 2 839 tests frontend passent, couverture de 99,46 % des lignes, 95,74 % des branches, 98,76 % des fonctions et 98,95 % des instructions, delta 49/49. Complexité maximale 8. SectionNav.tsx passe de 275 à 278 lignes pour garder un seul mécanisme de centrage et de stabilisation. La fiche reste ouverte jusqu’à la relecture indépendante, l’intégration et les validations complètes.
- 2026-12-27 — **Suite de la première relecture locale, correctif `221c73e7e71283b2d276daa10551bfbf1acc3504`.** Le contrôle initial de visibilité laissait passer un décentrement de 79 px sur la trace Chromium en mouvement réduit, lorsque « Sans alcool » était à la fois actif et focalisé. L’analyse renforcée retrouve cet écart sur les pièces précédentes. Deux tests échouaient sur `dfd5b350` avant correction, à 847,5 au lieu de 855,5 après élargissement du voisin et à 150 au lieu de 0 après filtrage sans ResizeObserver. Le centrage borné s’applique désormais au bouton actif même atteint par Tab, sans abandonner sa priorité s’il cesse d’être actif. Le rafraîchissement après filtrage garde le suivi des gestes et le nettoyage communs même sans observateur de taille.
  - **18 visites supplémentaires** sur les trois moteurs, mouvements normal et réduit, à 375 × 12 000 px pour isoler la bande sans déplacement vertical. Après retour clavier sur « Sans alcool » actif, élargissement du premier bouton de 8 px puis arrivée d’Inter, les six passages sans geste donnent 1 090 pour une cible à 1 090. Avec molette horizontale après élargissement, la position manuelle de 1 046 / 1 045 / 1 045 est conservée. Sans ResizeObserver, Inter préchargée, « Classiques » reste actif pendant la suppression puis la réinsertion du voisin précédent, à 893 → 0 → 893 avec une butée intermédiaire à 348. Le tableau identique après geste manuel est couvert en test unitaire.
  - **111 visites rejouées** sur le même build figé. Les 24 passages à 15 et 80 ms et les six inverses gardent le bouton entier après stabilisation puis après Inter. Les six retours immédiats finissent cette fois avec la première section active et « Sans alcool » focalisé. La coïncidence de la trace initiale n’est donc vérifiée de façon déterministe que dans le scénario distinct. Témoins Entrée et clic à 296 puis 322, suivi vertical, sortie, activation, gestes, réinsertions et bascules rapides contrôlés. Sur les 129 visites, aucun événement de défilement résiduel pendant les 250 ms de contrôle. Les mesures portent sur la position stabilisée, sans garantie à chaque trame ni essai sur appareil physique.
  - **Contrôles locaux.** Node 26.15.0, formatage, types, lint, complexité maximale 8, 2 841 tests frontend réussis, delta 51/51 contre `2e79fb27`, couverture globale inchangée aux deux décimales. JS initial à **139 989 octets gzip niveau 9** avec cartes cachées, soit 11 octets de marge à remesurer à l’intégration. CSS initial à 13 670, précache de 20 fichiers, contrôles admin et CSS réussis. Fiche maintenue en review pour nouvelle relecture indépendante, intégration et validations complètes.
- 2026-12-27 — **Intégration locale après E-118, fusion `47dd2ec63908933751a853f25e502371b6f30a63` de `8ec43f8ed58e82e292dd5974ee5846f32327d8c2` dans `a4d19730eaec386c7337f6ae5a230beddb5fac6b`.** Les deux apports sont conservés à l’identique. Aucun ajustement du code relu. Sur cette fusion propre, Node 26.15.0 et build CI avec cartes cachées, les six JS initiaux totalisent **139 987 octets gzip niveau 9**, soit +7 par rapport au réel E-118 et 13 octets de marge. La projection sur copie donnait 139 985. CSS public 13 679 octets gzip, deux feuilles conformes, précache de 20 fichiers, aucun module interdit au démarrage ou dans le précache. Le regroupement du stock reste différé.
  - **Contrôles frontend sur cette fusion.** Formatage avant commit, types, lint, 113 tests ciblés et 2 885 tests du paquet réussis. Couverture de 99,47 % des lignes, 95,84 % des branches, 98,77 % des fonctions et 98,96 % des instructions. Delta de 51/51 lignes contre `8ec43f8e`. Plan, guides et diff contrôlés.
  - **Rejeu sur build figé de la fusion.** 111 visites historiques et 18 contrôles déterministes, trois moteurs, texte à 200 %, API simulée. À 15 et 80 ms, les 24 passages avant gardent « Sans alcool » entier à l’arrêt et après Inter, et les six inverses gardent « Classiques » entier. Les six retours immédiats finissent avec la première section active et « Sans alcool » focalisé. Dans les contrôles distincts avec « Sans alcool » actif et focalisé, l’élargissement du voisin de 8 px puis Inter donnent 1 090 pour 1 090, ou conservent le geste manuel à 1 046 / 1 045 / 1 045. Sans ResizeObserver, « Classiques » reste actif pendant le filtrage à 893 → 0 → 893, Inter préchargée.
  - Les douze témoins Entrée et clic donnent 296 puis 322. Après nouvelle activation explicite de « Sans alcool », Firefox en mouvement normal conserve cette section à 1 082, les cinq autres passages recentrent « Classiques » à 893. Le suivi vertical et les bascules restent opérationnels. Les 48 traces de la matrice comptent 96 appels verticaux pour 96 activations, tous sur des sections. Aucun défilement résiduel pendant les 250 ms finales des 129 visites. La visibilité est mesurée après stabilisation, sans garantie à chaque trame. Toucher simulé, aucun appareil physique ni lecteur d’écran. Maintien en review en attente de relecture de cette intégration et des validations sur pile.
- 2026-12-27 — **PR [#466](https://github.com/Lulu300/carta-cocktail/pull/466), catégorie fix.** Fusion locale `b1a1b9adbe61376d6e5489689deae902d17898fe` de `d4230b291c8880ead8b5d842abaf52512dd793db` après D-84, sans changement du frontend ni des tests du plan apportés par la base. Les 129 visites dont 18 témoins déterministes restent celles de `47dd2ec6`. La reconstruction avec cartes cachées sur la nouvelle fusion confirme les 139 987 octets gzip niveau 9, les 13 octets de marge, le CSS public à 13 679 et le précache de 20 fichiers sans administration.
  - Sur cette fusion propre, parité Compose et workflow avec yq réussis. Validation ciblée à trois workers frontend réussie, 23 commandes et aucun chemin hors périmètre. Les 2 885 tests frontend, Smoke, UID personnalisé et 85 parcours Playwright sur quatre piles isolées passent. Sur 600 requêtes par lancement, les profils principal, menus, public et mobile en consomment 418, 186, 347 et 347, dont 0, 4, 2 et 0 sans réponse. Au moins 182 libres, aucun HTTP 429.
  - Fiche terminée dans le dernier commit de la PR. Le bilan complet des deux paquets, de la CI et de la relecture indépendante porte sur cette dernière tête et sera consigné dans la PR avant fusion.
