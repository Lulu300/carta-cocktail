---
id: E-97
title: "Garder la liste des unités ouverte dans le téléphone à 200 %"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [E-91, E-108]
touches: [frontend/src/components/ui/UnitConverter.tsx, frontend/src/components/ui/UnitConverter.test.tsx, frontend/src/index.css, e2e/tests/public-layout.spec.ts]
sources: ["14-audit.md §S1", "14-audit.md §Accords"]
branch: fix/E-97-unit-list-200-percent
pr: 467
---

## Contexte

Constat fait pendant [E-91](E-91-recipe-text-200-percent.md), qui traite la fiche avec la liste fermée. Un appui sur une quantité ouvre la liste des conversions, large de 12 rem (`w-48`, `UnitConverter.tsx`).

## Problème constaté

À 375 px et texte à 200 %, la liste fait 384 px, plus que l’écran. Mesuré sur `ee8df55c`, dans les huit cas essayés (deux recettes, anglais et français, souris et toucher) :

- la liste va de 32 à 416 px ;
- chaque option est visible à 90 %, la quantité d’origine à 95 % ;
- le texte des options reste entier et la dernière option se choisit ;
- au clavier, aucune des sept options n’est entière à l’écran quand elle reçoit le focus.

À 100 %, la liste tient dans les huit cas. Sur `ee8df55c`, la fiche fermée est déjà plus large (465 px en anglais, 455 en français). Après E-91, la liste ouverte devrait être la seule cause restante : à mesurer.

## Ce qu'il faut faire

Limiter la largeur de la liste à la place disponible, sans la faire sortir à droite quand la quantité est décalée, et sans changer sa largeur à taille normale.

## Critères d'acceptation

- [x] À 375 px et texte à 200 %, la liste ouverte et la page tiennent dans la fenêtre, dans les deux langues.
- [x] Chaque option est entière à l’écran, y compris quand elle reçoit le focus au clavier.
- [x] La liste garde sa présentation à taille normale et reste absente de l’impression.

## Tests à ajouter ou adapter

Étendre `public-layout.spec.ts` : ouvrir la liste à 200 % et contrôler la largeur de la page. La liste utilise des unités déjà chargées, aucune requête en plus n’est attendue.

## Points d'attention

- Le premier chargement public n’a plus que 14 octets de marge (139 986 octets sur 140 000, mesurés sur l’arbre frontend `2d6124f1`). Remesurer avant tout ajout de JavaScript aux pages publiques.
- Seule la largeur est en cause ici. La hauteur de la liste (619 px à 200 %) n’a pas été étudiée.
- Mesures faites dans Chromium seul, toucher émulé, API simulée, texte agrandi par la racine.
- Ne pas placer la liste dans un conteneur (`container-type`). Il isole aussi sa mise en page dans Chrome et Edge avant 129, Firefox avant 133 et Safari avant 18.4 : la fin de la liste pourrait sortir de la zone de défilement, même à taille normale. E-91 l’a écarté pour cette raison.

## Journal

- 2026-12-23 — Créée pendant E-91, identifiant réservé par le coordinateur.
- 2026-12-23 — **Mesuré pendant E-91** (Chromium, 375 px, texte à 200 % par la racine, recette complète en français, 999 verres, souris) : liste fermée, la page fait 375 px ; liste ouverte, 416 px, avant comme avec les règles finales d’E-91, alors ajoutées à la page. La liste ouverte est donc la cause restante dans ce cas. E-91 ne modifie ni `UnitConverter.tsx` ni la liste. Le bouton de la quantité reçoit son style de `quantity-list` (`index.css`) par `dt > div > button` : garder cette structure, ou changer les deux ensemble.
- 2026-12-25 — La marge de 14 octets est une mesure historique. Attendre E-108 avant tout ajout au JavaScript public et remesurer le premier chargement sous le plafond de 140 000 octets.
- 2026-12-27 — **Témoin après E-105** (`12cafe4d`, 139 987 octets gzip sur 140 000). À 375 px et 200 % sur la racine, la page passe de 375 à 416 px dans Chromium et WebKit de Playwright au clavier. Aucun des sept boutons ne tient en largeur au focus. Les contrôles de largeur du parcours, essayés isolément avec une API simulée, échouent à 375 et 320 px en anglais et en français.
- 2026-12-27 — **Extension autorisée de `touches`** à `frontend/src/index.css` pour ancrer le panneau au `dl.quantity-list`. Sa largeur tient compte de la place réelle de la recette, y compris à côté de la photo. L’enveloppe du bouton seule serait trop étroite. Les règles d’impression et les gestes d’E-106 restent hors du changement.
- 2026-12-27 — **Correction locale**. Le panneau garde ses 12 rem dans la limite de la largeur de la liste des ingrédients. Le haut suit le bouton dans le flux, même sur plusieurs lignes. Dans le premier essai Chromium à 375 px et 200 % en français, 999 verres, la liste va de 32 à 375 px et la page reste à 375 px. Le retour à la ligne ajoute 40 px de hauteur. La dernière conversion se choisit au clavier, à la souris et au toucher émulé. Les contrôles isolés passent aussi à 320 px. Aucun téléphone réel essayé. La relecture et la validation sur pile restent à faire.
- 2026-12-27 — **PR [#467](https://github.com/Lulu300/carta-cocktail/pull/467), catégorie fix.** La fusion locale `251f9805ed908c201dab570e3b3c216b17c488c9` intègre `627bc2f8ddc4b2bbcaa56dc5a6461c782f8893e9` après E-125. Les deux apports sont conservés à l’identique. Sur ce build avec cartes cachées, les six JS initiaux totalisent 139 987 octets gzip niveau 9, soit 13 de marge. CSS public de 13 677 octets gzip, deux feuilles conformes et 20 fichiers précachés sans module interdit.
  - Sur ce build avec API simulée, à 375 et 320 px et 200 % sur la racine, en français et anglais, clair et sombre, deux recettes, les sept boutons tiennent en largeur au focus dans les 32 parcours clavier Chromium et WebKit. Aucun appel supplémentaire après préparation. La dernière conversion se choisit et la liste disparaît en média impression. À 320 px, 16 boîtes dépassent le bas de 0,375 px au plus, texte entier. Le défilement vertical reste nécessaire. Les 952 observations de focus antérieures concernent la paire précédente. Aucun essai sur téléphone réel ou Safari 16.
  - Sur la fusion propre, parité Compose et workflow avec yq réussis. Les 23 commandes ciblées passent, dont 2 886 tests frontend, Smoke avec les deux identités et 85 tests Playwright sur quatre piles isolées. Les trois tests de `public-layout.spec.ts` passent dans `chromium-menus`. Les profils principal, menus, public et mobile consomment 418, 188, 344 et 346 requêtes sur 600, toutes avec réponse, aucun HTTP 429. Une seule lecture des unités dans le parcours de la recette.
  - Le bilan complet des deux paquets, la CI et la relecture indépendante de la tête finale seront consignés dans la PR avant fusion.
