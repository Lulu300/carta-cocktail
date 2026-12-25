---
id: E-85
title: "Garder un focus visible quand une bouteille préférée décochée disparaît"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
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

- [x] Après avoir décoché au clavier une préférée qui disparaît, le focus est aussitôt sur un contrôle visible du formulaire, avec un contour visible, et jamais sur `BODY`.
- [x] Le contrôle choisi est prévisible et décrit au Journal pour une case au milieu du groupe, une case en fin de groupe et la dernière case restante du groupe.
- [x] Depuis ce contrôle, Tab et Maj+Tab mènent à ses voisins dans l’ordre de la page, sans retour au début ni sortie du formulaire.
- [x] Ces trois critères sont vérifiés pour une préférée vide et pour une préférée déplacée.
- [x] La règle d’enregistrement ne change pas : seule la préférence décochée est retirée, et les autres préférées et saisies sont envoyées comme avant.
- [x] Une bouteille décochée d’une autre catégorie n’est toujours pas proposée, et une case qui reste affichée garde le focus.

## Tests à ajouter ou adapter

Compléter `CocktailFormPage.test.tsx` avec les deux sortes de préférées et les trois positions, en vérifiant l’élément qui a le focus, les deux directions et le corps envoyé. Confirmer dans un navigateur, à 375 px et en largeur de bureau : jsdom ne reproduit pas le point de départ de Tab après le retrait d’un élément, ni le contour visible.

## Points d'attention

- Ne modifier ni l’API ni les règles de C-08, C-75 et E-83. Ne retirer aucune préférence automatiquement.
- Décocher à la souris ou au doigt ne doit pas faire défiler la page.
- Le nouveau focus ne doit pas cocher ni décocher la case voisine.
- Essayer si possible un lecteur d’écran. À défaut, l’indiquer comme limite.

## Journal

- 2026-12-22 — Créée pendant E-83 (PR #388) après le contrôle dans un navigateur. Identifiant proposé par le coordinateur.
- 2026-12-23 — Défaut reproduit sur `71c775c8`, avant toute modification, avec le build de production, Chromium 159 et une API simulée. 68 cas décochent avec Espace une préférée qui disparaît : 64 au clavier seul, 4 après un clic sur une case voisine. Dans les 68, 34 pour une préférée vide et 34 pour une préférée déplacée, le focus passe sur `BODY` dès le retrait de la case. La touche suivante repart de l’emplacement de la case, y compris au milieu du groupe et pour la seule case de la ligne.
- 2026-12-23 — Règle retenue, la même pour une préférée vide ou déplacée : le focus va à la case suivante du groupe. En fin de groupe, il va à la case précédente. Quand la dernière case restante disparaît, il va au champ Unité de la même ligne. Le bouton Supprimer est plus proche, mais un second Espace y retirerait la ligne.
- 2026-12-23 — Comme dans `Toaster`, le focus est déplacé avant le retrait. `moveFocusOutOfToast` n’est pas réutilisable telle quelle : elle revient au contrôle d’avant la notification. `setFocus` de React Hook Form non plus, car il attend un `setTimeout` et le focus passerait par `BODY`.
- 2026-12-23 — Première condition, sur `1d8cec87` : le focus n’est déplacé que si la case répond à `:focus-visible`. Dans Chromium, elle n’y répond pas après un clic ou un toucher sans focus clavier préalable. Condition incomplète, corrigée plus bas : une case atteinte avec Tab, puis cliquée, y répond encore.
- 2026-12-23 — Si la case voisine est elle aussi une préférée vide ou déplacée, un second Espace la décoche. C’est un nouveau geste : le premier ne change que la case décochée.
- 2026-12-23 — Contrôle après correction sur `1d8cec87`, avec les 140 mêmes cas que la base : 140 réussis. 64 au clavier (première, milieu, fin et seule case, 375 et 1280 px, français et anglais, Tab et Maj+Tab), 8 pour une case qui reste, 4 après un clic sur une voisine, 32 à la souris et 32 au toucher émulé. Chaque cas compare le corps envoyé en entier. Au clavier, le nom, les notes et une quantité sont modifiés avant de décocher.
- 2026-12-23 — Défilement sans focus clavier préalable sur la case : dans chacun des 64 cas à la souris ou au toucher, un second chargement prouve qu’un `focus()` ordinaire ferait défiler la page depuis la même position. Après correction, aucun appel à `focus()` ni au défilement, et les mêmes déplacements que sur la base, à 1 px près. Ceux-ci existaient déjà : la ligne perd de la hauteur quand la case et son aide changent, la page se décale parfois sans appel de l’application, et un clic sur le texte d’une case coupée par le bord de l’écran la fait défiler de 4 px.
- 2026-12-23 — Contour vérifié à l’œil sur des captures à 375 et 1280 px, sur une case et sur le champ Unité.
- 2026-12-23 — Limites : Chromium seul, clavier et toucher émulés, API simulée, édition seulement (la création utilise le même composant). Aucun lecteur d’écran n’a été essayé, la machine étant partagée. jsdom traite tout focus comme visible : le test du clic y simule la réponse du navigateur, et le comportement réel est couvert par le contrôle dans Chromium.
- 2026-12-23 — Phase légère sous Node 26 : types, lint et format du frontend, 188 tests ciblés réussis. Sans la correction, 8 des 11 nouveaux tests échouent. La couverture et le budget viennent de la CI sur `47422db6`, pas d’un contrôle local.
- 2026-12-23 — Défilement au clavier, mesuré : avec une préférée déplacée en première position, à 375 px et en anglais, la page défile de 423 px dans les deux directions, contre 0 sur la base. Cela arrive pendant l’appel à `focus()` sur la case suivante, visible ensuite entre 328 et 341 px sur 812. Les 74 autres cas au clavier défilent comme sur la base. Déduit, non mesuré : cette case était juste sous le bord de l’écran et Chromium l’a centrée. Le code n’est pas modifié pour cela, car le focus doit rester visible.
- 2026-12-23 — Régression trouvée sur `1d8cec87` par un contrôle complémentaire : case atteinte avec Tab, puis cliquée ou touchée. 60 paires base et correction, toutes valides, avec les builds exacts des 140 cas et le même Chromium :
  - clic ou toucher direct sur la case : 40 régressions sur 40, 20 à la souris et 20 au toucher. La case répond encore à `:focus-visible`, `focus()` est appelé et la page défile de 4 à 588 px en valeur absolue ;
  - clic ou toucher sur le libellé : 16 cas sans régression. La case ne répond plus à `:focus-visible` quand elle reçoit le clic ;
  - Espace : 4 contrôles sans écart inattendu ;
  - corps envoyés exacts et identiques des deux côtés dans les 60 paires.
- 2026-12-23 — Propagation, relue dans les événements enregistrés (140 cas et 60 paires). Un clic ou un toucher direct donne un seul `click` sur la case, avec un compteur (`detail`) à 1. Sur le libellé, un premier `click` vise le libellé, puis le navigateur en envoie un second à la case, aussi à 1. Espace donne 0, même après un clic sur une autre case. React appelle `onChange` d’une case pendant ce `click` : le compteur est donc disponible.
- 2026-12-23 — Condition corrigée dans `207a287e` : le focus est déplacé seulement si le `click` natif n’a pas de compteur positif **et** si la case répond à `:focus-visible`. Un compteur positif suffit à écarter le déplacement. Un compteur à 0 ne prouve pas l’usage du clavier : un script en donne aussi, et peut-être une aide technique. À 0, ou si l’événement n’a pas de compteur, `:focus-visible` décide seul, comme avant. La règle reste la même pour une préférée vide ou déplacée, sans état global.
- 2026-12-23 — `focus({ preventScroll: true })` écarté : le focus serait encore déplacé après un clic, parfois hors de l’écran.
- 2026-12-23 — Tests ciblés sous Node 26. Les 4 nouveaux tests « Tab, puis clic » échouent sur le code précédent, car `focus()` y est appelé, et réussissent sur `207a287e`. Sans `:focus-visible`, 2 autres échouent. 198 tests ciblés réussis, types, lint et format aussi. Le libellé, la case sans Tab préalable et un clic sans compteur sont couverts.
- 2026-12-23 — Limites inchangées : Chromium seul, clavier et toucher émulés, aucun lecteur d’écran. Le compteur envoyé par un lecteur d’écran n’est pas connu. S’il est positif, le focus retombe sur `BODY`, comme avant E-85. Firefox et Safari n’ont pas été mesurés.
- 2026-12-23 — L’avis intermédiaire porte sur `47422db6` et ne vaut plus. **Restent**, au créneau accordé : les 140 cas et les 60 paires sur le nouveau code, sans aucune régression au pointeur. Ensuite : l’intégration de `develop`, la vérification complète et une nouvelle relecture. Les critères seront cochés à la fin.
- 2026-12-23 — Tab après un pointeur, avec la première condition (`1d8cec87`) : dans 32 des 56 paires, Tab menait à un autre contrôle que sur la base. Pour la seule case d’une ligne (16 paires), il allait au bouton Supprimer de la ligne au lieu de la ligne suivante. Pour une case en première position ou au milieu (16 paires), il allait un contrôle trop loin. Les 8 paires en fin de groupe et les 16 sur le libellé suivaient la base.
- 2026-12-23 — Contrôle du code corrigé dans Chromium 159, sur `ab9f2534`, avant l’intégration de `develop`. Depuis `207a287e`, seule cette fiche avait changé. Base : `71c775c8`. Résultats :
  - 140 cas sur 140 réussis. Les 68 retraits avec Espace gardent un focus visible, jamais sur `BODY` ;
  - 60 paires sur 60 valides, sans régression. Au pointeur, aucun appel à `focus()` et 0 px d’écart de défilement avec la base. Corps envoyés identiques ;
  - Tab après un pointeur mène au même contrôle que sur la base dans 56 paires sur 56, et dans les 64 cas à la souris ou au toucher sur 64 ;
  - défilement au clavier inchangé : comme la base dans 74 cas sur 76, et 423 px contre 0 dans les deux cas déjà décrits.
- 2026-12-23 — Limites de cet essai : Maj+Tab après un pointeur n’est pas enregistré. Le contour et le défilement après le Tab qui suit un pointeur ne le sont pas non plus dans les paires. Les limites précédentes demeurent : Chromium seul, entrées émulées, API simulée, édition seulement, aucun lecteur d’écran. Si une aide technique envoie un compteur positif, le focus retombe sur `BODY`, comme avant E-85.
- 2026-12-23 — `develop` intégré à `4a4508f0` (#399 à #402) par le commit de fusion `6eb154c2`. Côté frontend, il change l’assistant d’import et ses deux traductions, les types générés et des tests. Il ne touche ni ce formulaire, ni ses champs, ni les styles, ni les dépendances. Vérification ciblée réussie sur ce commit. La vérification complète et la comparaison du build avec celui de l’essai portent sur le dernier commit et figurent dans la PR.
- 2026-12-23 — Les deux avis intermédiaires, sur `47422db6` et `ab9f2534`, ne valent plus pour la nouvelle tête. Une nouvelle relecture est nécessaire.
