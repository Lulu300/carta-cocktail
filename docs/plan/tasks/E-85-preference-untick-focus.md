---
id: E-85
title: "Garder un focus visible quand une bouteille préférée décochée disparaît"
phase: E
lane: frontend
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: [E-83]
touches: [frontend/src/components/admin/cocktails/IngredientRowFields.tsx, frontend/src/pages/admin/CocktailFormPage.test.tsx]
sources: []
branch: feature/E-85-preference-untick-focus
pr: 403
---

## Contexte

Dans le formulaire d’un cocktail, une ligne de catégorie liste les bouteilles à préférer. Deux sortes de bouteilles n’y restent que tant qu’elles sont cochées : une préférée vide et, depuis [E-83](E-83-show-moved-preference.md), une préférée déplacée dans une autre catégorie. Une fois décochée, la case est retirée de la page. Au clavier, c’est elle qui avait le focus.

## Problème constaté

**Observé pour une préférée déplacée.** Contrôle de E-83 sur `ebeef070`, avec Chromium à 375 px, en français et en anglais. Dans cinq cas sur cinq, décocher la case avec Espace fait passer le focus sur `BODY`. Aucun contrôle ne porte plus le focus visible. La touche suivante repart de l’emplacement de la case : Tab mène au contrôle suivant et Maj+Tab au précédent, dans le formulaire et avec un contour visible.

**Supposé pour une préférée vide.** Le code retire sa case par la même condition, et la disparition existait avant E-83. Le même effet est donc probable, mais il n’a pas été essayé dans un navigateur.

**Limites du constat.** La case retirée était toujours la dernière de son groupe, sur la dernière ligne de la recette, et le script lui donnait le focus. Le milieu du groupe, la seule case d’une ligne, un lecteur d’écran et les autres navigateurs n’ont pas été essayés. Rien ne garantit que la touche suivante y reparte du même endroit.

## Ce qu'il faut faire

1. Reproduire d’abord le cas d’une préférée vide dans un navigateur et consigner le résultat au Journal.
2. Après le retrait d’une case décochée au clavier, placer le focus sur un contrôle voisin, visible et toujours le même dans une situation donnée. Prévoir le cas où le groupe n’a plus de case.
3. Utiliser une seule règle pour les préférées vides et déplacées. Chercher d’abord un mécanisme existant à réutiliser, comme celui des notifications (`moveFocusOutOfToast` dans `Toaster.tsx`).

## Critères d'acceptation

- [ ] Après avoir décoché au clavier une préférée qui disparaît, le focus est aussitôt sur un contrôle visible du formulaire, avec un contour visible, et jamais sur `BODY`.
- [ ] Le contrôle choisi est prévisible et décrit au Journal pour une case au milieu du groupe, une case en fin de groupe et la dernière case restante du groupe.
- [ ] Depuis ce contrôle, Tab et Maj+Tab mènent à ses voisins dans l’ordre de la page, sans retour au début ni sortie du formulaire.
- [ ] Ces trois critères sont vérifiés pour une préférée vide et pour une préférée déplacée.
- [ ] La règle d’enregistrement ne change pas : seule la préférence décochée est retirée, et les autres préférées et saisies sont envoyées comme avant.
- [ ] Une bouteille décochée d’une autre catégorie n’est toujours pas proposée, et une case qui reste affichée garde le focus.

## Tests à ajouter ou adapter

Compléter `CocktailFormPage.test.tsx` avec les deux sortes de préférées et les trois positions, en vérifiant l’élément qui a le focus, les deux directions et le corps envoyé. Confirmer dans un navigateur, à 375 px et en largeur de bureau : jsdom ne reproduit pas le point de départ de Tab après le retrait d’un élément, ni le contour visible.

## Points d'attention

- Ne modifier ni l’API ni les règles de C-08, C-75 et E-83. Ne retirer aucune préférence automatiquement.
- Décocher à la souris ou au doigt ne doit pas faire défiler la page.
- Le nouveau focus ne doit pas cocher ni décocher la case voisine.
- Essayer si possible un lecteur d’écran. À défaut, l’indiquer comme limite.

## Journal

- 2026-12-22 — Créée pendant E-83 (PR #388) après le contrôle dans un navigateur. Identifiant proposé par le coordinateur.
- 2026-12-23 — Défaut reproduit sur `71c775c8`, avant toute modification, avec le build de production, Chromium 159 et une API simulée. Le parcours n’utilise que Tab puis Espace. Dans les 68 essais, 34 pour une préférée vide et 34 pour une préférée déplacée, le focus passe sur `BODY` dès le retrait de la case. La touche suivante repart de l’emplacement de la case, y compris au milieu du groupe et pour la seule case de la ligne.
- 2026-12-23 — Règle retenue, la même pour une préférée vide ou déplacée : le focus va à la case suivante du groupe. En fin de groupe, il va à la case précédente. Quand la dernière case restante disparaît, il va au champ Unité de la même ligne. Le bouton Supprimer est plus proche, mais un second Espace y retirerait la ligne.
- 2026-12-23 — Comme dans `Toaster`, le focus est déplacé avant le retrait. `moveFocusOutOfToast` n’est pas réutilisable telle quelle : elle revient au contrôle d’avant la notification. `setFocus` de React Hook Form non plus, car il attend un `setTimeout` et le focus passerait par `BODY`.
- 2026-12-23 — Le focus n’est déplacé que si la case le montre (`:focus-visible`). À la souris et au doigt, rien ne change : le focus passe toujours sur `BODY`, sans contour perdu, et `focus()` ne peut pas faire défiler la page.
- 2026-12-23 — Si la case voisine est elle aussi une préférée vide ou déplacée, un second Espace la décoche. C’est un nouveau geste : le premier ne change que la case décochée.
- 2026-12-23 — Contrôle après correction sur `1d8cec87`, avec les 140 mêmes cas que la base : 140 réussis. 64 au clavier (première, milieu, fin et seule case, 375 et 1280 px, français et anglais, Tab et Maj+Tab), 8 pour une case qui reste, 4 après un clic sur une voisine, 32 à la souris et 32 au toucher émulé. Chaque cas compare le corps envoyé en entier. Au clavier, le nom, les notes et une quantité sont modifiés avant de décocher.
- 2026-12-23 — Défilement : dans chacun des 64 cas à la souris ou au toucher, un second chargement prouve qu’un `focus()` ordinaire ferait défiler la page depuis la même position. Après correction, aucun appel à `focus()` ni au défilement, et les mêmes déplacements que sur la base, à 1 px près. Ceux-ci existaient déjà : la ligne perd de la hauteur quand la case et son aide changent, le navigateur compense parfois ce retrait, et un clic sur le texte d’une case coupée par le bord de l’écran la fait défiler de 4 px.
- 2026-12-23 — Contour vérifié à l’œil sur des captures à 375 et 1280 px, sur une case et sur le champ Unité.
- 2026-12-23 — Limites : Chromium seul, clavier et toucher émulés, API simulée, édition seulement (la création utilise le même composant). Aucun lecteur d’écran n’a été essayé, la machine étant partagée. jsdom traite tout focus comme visible : le test du clic y simule la réponse du navigateur, et le comportement réel est couvert par le contrôle dans Chromium.
- 2026-12-23 — Phase légère sous Node 26 : types, lint et format du frontend, 188 tests ciblés réussis. Sans la correction, 8 des 11 nouveaux tests échouent. Restent l’intégration de `develop`, la vérification complète et la relecture. Les critères seront cochés ensuite.
