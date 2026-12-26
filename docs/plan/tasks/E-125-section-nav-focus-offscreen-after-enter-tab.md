---
id: E-125
title: "Garder le lien focalisé visible dans la bande des catégories après Entrée puis Tab"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-100]
touches: [frontend/src/pages/public/SectionNav.tsx, frontend/src/pages/public/SectionNav.test.tsx]
sources: []
branch:
pr:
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

- [ ] Dans Chromium, Firefox et WebKit (`Alt+Tab` sur macOS), après `Entrée` sur une catégorie puis `Tab` vers un autre lien pendant le défilement, le lien focalisé reste visible dans la bande à la fin du mouvement, y compris si la section active change encore pendant le défilement vertical, puis après arrivée tardive d’Inter.
- [ ] Un simple `Entrée` ou clic sur une catégorie, sans déplacement ultérieur du focus vers un autre lien, continue de centrer la section active.
- [ ] Les comportements vérifiés par [E-100](E-100-section-nav-centring.md) (police tardive, position manuelle, suivi vertical, mouvement réduit et bascules rapides) ne régressent pas.

## Tests à ajouter ou adapter

- `SectionNav.test.tsx` : couvrir le déplacement du focus vers un autre bouton pendant un défilement fluide déjà lancé **et** un changement de section active survenant après ce déplacement du focus.
- Mesure navigateur avant et après dans Chromium, Firefox et WebKit (`Alt+Tab` sur macOS) avec de vraies touches `Entrée` et `Tab`, en vérifiant la position du bouton focalisé par `getBoundingClientRect()` par rapport à la bande.

## Points d'attention

- Contrôler le budget JavaScript public (plafond de 140 000 octets gzip) avant toute modification de `SectionNav.tsx`.
- Ne pas casser le comportement sur `focusin` lorsque le focus reste sur le lien actif (clic ou `Entrée` sans `Tab` ensuite).
- Vérifier que l’interruption éventuelle du défilement fluide ne laisse pas de boucle `scroll` ni d’effet sur le défilement vertical de la page.

## Journal

- 2026-12-26 — Fiche créée depuis la branche d’[E-100](E-100-section-nav-centring.md) après reproduction au clavier réel sur `develop` `02538bc1` dans Chromium 159.0.8154.6 et Firefox 159.0 (défaut préexistant, hors périmètre d’E-100).
