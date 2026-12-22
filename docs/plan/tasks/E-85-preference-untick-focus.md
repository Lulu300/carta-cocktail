---
id: E-85
title: "Garder un focus visible quand une bouteille préférée décochée disparaît"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-83]
touches: [frontend/src/components/admin/cocktails/IngredientRowFields.tsx, frontend/src/pages/admin/CocktailFormPage.test.tsx]
sources: []
branch:
pr:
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
