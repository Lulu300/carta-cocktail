---
id: E-89
title: "Rendre lisibles les raisons des alertes de disponibilité"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: []
touches: [frontend/src/components/admin/cocktails/AvailabilityWarnings.tsx, frontend/src/components/admin/cocktails/AvailabilityWarnings.test.tsx, e2e/tests/availability-warnings.spec.ts, e2e/support/api.ts, e2e/support/labels.ts]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [C-78](C-78-finite-servings.md) (PR #394), lors du contrôle de `/admin/cocktails` dans un navigateur. `AvailabilityWarnings` affiche pourquoi un cocktail ne peut pas être préparé, ou ce qui manquera bientôt. Chaque ligne donne le nom de la ressource, puis la raison et l’action à faire.

C-78 ne modifie ni ce composant ni les couleurs de `index.css`. Le défaut est donc traité à part.

## Problème constaté

La raison est affichée avec `opacity-80` (`AvailabilityWarnings.tsx:54`). Dans l’alerte rouge, son contraste passe sous le minimum de 4,5:1 demandé par WCAG AA pour un texte de cette taille.

### Observé dans le navigateur

axe-core 4.14.1 signale `color-contrast` sur `.opacity-80`. C’est la seule violation sérieuse ou critique de la page. Le résultat est le même en grille et en liste, en anglais et en français.

| Mesure axe | Valeur |
|---|---|
| Couleur du texte | `#cb7668` |
| Couleur du fond | `#35251f` |
| Contraste | 4,4:1 pour 4,5:1 attendu |
| Texte | 9 pt (12 px), graisse normale |
| Élément en anglais | `<span class="opacity-80"> — marked unavailable: switch it back on</span>` |
| Élément en français | `<span class="opacity-80"> — marqué indisponible : réactivez-le</span>` |

Conditions de la mesure :

- code de la branche C-78 au commit `a9fe36b2`, sur une pile Docker isolée ;
- Chromium 159.0.8154.6 de Playwright, sans interface, sur macOS arm64, fenêtre de 375 × 812 px ;
- administrateur connecté, thème sombre de l’administration.

Pour reproduire :

1. Créer un ingrédient libre avec `POST /api/ingredients`, puis le rendre indisponible avec `PUT` et `isAvailable: false`. Le `POST` ignore ce champ.
2. Créer un cocktail qui utilise cet ingrédient.
3. Ouvrir `/admin/cocktails`, chercher ce cocktail et lancer axe en grille, puis en liste.

### Déduit de la lecture du code

Le défaut existe probablement déjà sur `develop` : le composant et `index.css` sont identiques sur `d4950998` et sur la branche C-78, et `opacity-80` date du commit `043c6b52`. **Aucune mesure axe n’a été faite sur `develop`.**

Le composant sert à quatre endroits. Seuls les deux premiers ont été mesurés.

| Endroit | Fichier | Fond derrière l’alerte | « +N autres » possible |
|---|---|---|---|
| Grille de `/admin/cocktails` | `CocktailCard.tsx:53` | `surface` | oui, au-delà de 2 |
| Liste de `/admin/cocktails` | `CocktailListItem.tsx:57` | `surface`, ou `surface-2` pour une ligne sélectionnée ou survolée en mode sélection | oui, au-delà de 2 |
| Formulaire d’un cocktail | `IngredientsFields.tsx:53` | `surface` | non, tout est listé |
| Éditeur de menu | `MenuCocktailLabel.tsx:37` | `surface-2` | oui, au-delà de 2 |

Les contrastes ci-dessous sont calculés à partir des couleurs de `index.css`. Le calcul retrouve les deux couleurs mesurées par axe et donne 4,41 pour ce cas. Les autres valeurs restent à confirmer dans un navigateur.

| Fond | Alerte | Sans opacité | Raison (`opacity-80`) | « +N autres » (`opacity-60`) |
|---|---|---:|---:|---:|
| `surface` | rouge | 6,00 | **4,41** | **3,12** |
| `surface` | orange | 7,71 | 5,50 | **3,79** |
| `surface-2` | rouge | 5,34 | **3,99** | **2,91** |
| `surface-2` | orange | 6,84 | 4,99 | **3,51** |

En gras, les valeurs sous 4,5. Selon ce calcul, l’éditeur de menu est plus touché que la page mesurée, et « +N autres » (`AvailabilityWarnings.tsx:59`) est trop pâle partout où il apparaît.

## Ce qu'il faut faire

- Mesurer d’abord les quatre endroits sur `develop`, avant la correction, et noter les résultats dans le Journal.
- Donner aux raisons et à « +N autres » un contraste d’au moins 4,5:1 dans les deux couleurs d’alerte. Piste conseillée : retirer les deux opacités. Le nom reste distinct par sa graisse et, s’il est un lien, par son soulignement.
- Corriger dans `AvailabilityWarnings`, pour que les quatre endroits en profitent.
- Ne changer ni les textes, ni les liens, ni le choix des problèmes affichés.

## Critères d'acceptation

- [ ] Les raisons et « +N autres » ont un contraste d’au moins 4,5:1 dans les alertes rouge et orange, mesuré dans un navigateur.
- [ ] axe ne signale aucune violation sérieuse ou critique sur la grille et la liste de `/admin/cocktails`, le formulaire d’un cocktail et l’éditeur de menu, en anglais et en français, sans filtrer `color-contrast`.
- [ ] Le même contrôle échoue sur le code d’avant la correction.
- [ ] Une ligne sélectionnée de la liste respecte aussi ce minimum.
- [ ] Le nom de la ressource reste distinct de sa raison.
- [ ] Les textes, les liens et le nombre de problèmes listés sont inchangés.

## Tests à ajouter ou adapter

- Parcours Playwright à 375 px avec `expectAccessible` (`e2e/support/a11y.ts`), sans exception ni filtre sur `color-contrast`.
- Données réalistes créées par l’API, avec des noms longs :
  - un ingrédient marqué indisponible ;
  - une catégorie sans bouteille ;
  - une bouteille vide ;
  - une bouteille avec moins d’une dose ;
  - un stock faible, pour l’alerte orange ;
  - un cocktail avec au moins trois problèmes, pour afficher « +N autres ».
- Vérifier que chaque alerte attendue est visible avant de lancer axe. Une page sans alerte passerait le contrôle pour rien.
- Faire le contrôle en anglais et en français sur les quatre endroits, plus une ligne sélectionnée de la liste.
- `AvailabilityWarnings.test.tsx` : garder les cas existants. jsdom ne calcule pas les couleurs, ce test ne prouve donc pas le contraste.

## Points d'attention

- Le contrôle temporaire de C-78 notait cette violation, puis l’acceptait pour continuer. Ne pas reprendre ce filtre.
- axe classe à part un contraste qu’il ne peut pas déterminer, par exemple sur une photo, et `expectAccessible` ne le signale pas. Vérifier que les textes des alertes ont bien été mesurés.
- Dans l’éditeur de menu, une ligne masquée a aussi `opacity-50` (`MenuItemRow.tsx:54-55`), ce qui réduit encore le contraste de toute la ligne. Ce cas n’a pas été mesuré et dépasse ce composant. S’il échoue, ouvrir une fiche séparée. Le contrôle de cette fiche utilise des lignes visibles.
- axe examine toute la page. Un autre défaut peut apparaître sur le formulaire ou l’éditeur de menu, jamais contrôlés ainsi. Le signaler sans l’exclure en silence.
- Le parcours complet a atteint 477 requêtes sur les 600 permises par minute pendant C-78. Créer les données une seule fois et changer de langue dans la page. Mesurer le coût avant de choisir entre le parcours courant et `@matrix-only`, qui n’est pas lancé sur les PR.
- Firefox, WebKit et les autres largeurs n’ont pas été mesurés.

## Journal

- 2026-12-23 — Créée pendant C-78 (PR #394), identifiant réservé par le coordinateur. Mesures axe faites sur `a9fe36b2` à 375 px, sur `/admin/cocktails` seulement. Rien n’a été mesuré sur `develop`, dans le formulaire ni dans l’éditeur de menu.
