---
id: E-97
title: "Garder la liste des unités ouverte dans le téléphone à 200 %"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-91, E-108]
touches: [frontend/src/components/ui/UnitConverter.tsx, frontend/src/components/ui/UnitConverter.test.tsx, e2e/tests/public-layout.spec.ts]
sources: ["14-audit.md §S1", "14-audit.md §Accords"]
branch:
pr:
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

- [ ] À 375 px et texte à 200 %, la liste ouverte et la page tiennent dans la fenêtre, dans les deux langues.
- [ ] Chaque option est entière à l’écran, y compris quand elle reçoit le focus au clavier.
- [ ] La liste garde sa présentation à taille normale et reste absente de l’impression.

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
