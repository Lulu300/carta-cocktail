---
id: E-89
title: "Rendre lisibles les raisons des alertes de disponibilité"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: []
touches: [frontend/src/components/admin/cocktails/AvailabilityWarnings.tsx, frontend/src/components/admin/cocktails/AvailabilityWarnings.test.tsx, e2e/tests/availability-warnings.spec.ts, e2e/support/api.ts, e2e/support/labels.ts, frontend/src/components/admin/menus/MenuItemRow.tsx, frontend/src/components/admin/menus/MenuItemRow.test.tsx, frontend/src/pages/admin/MenuEditPage.test.tsx, frontend/src/pages/admin/MenuBottleEditPage.test.tsx]
sources: []
branch: feature/E-89-availability-warning-contrast
pr: 406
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

- [x] Les raisons et « +N autres » ont un contraste d’au moins 4,5:1 dans les alertes rouge et orange, mesuré dans un navigateur.
- [x] axe ne signale aucune violation sérieuse ou critique sur la grille et la liste de `/admin/cocktails`, le formulaire d’un cocktail et l’éditeur de menu, en anglais et en français, sans filtrer `color-contrast`.
- [x] Le même contrôle échoue sur le code d’avant la correction.
- [x] Une ligne sélectionnée de la liste respecte aussi ce minimum.
- [x] Le nom de la ressource reste distinct de sa raison.
- [x] Les textes, les liens et le nombre de problèmes listés sont inchangés.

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
- 2026-12-23 · **Mesures avant correction** sur `develop` au commit `4a4508f0`, pile Docker isolée, Chromium 159.0.8154.6 sans interface, 375 × 812 px, axe-core 4.14.1. Dix états contrôlés : grille, liste, ligne sélectionnée, formulaire et éditeur de menu, chacun en anglais et en français. Les valeurs sont les mêmes dans les deux langues.

  | État | Alerte | Titre et noms | Raisons | « +N autres » |
  |---|---|---:|---:|---:|
  | Grille, liste | rouge | 6,00 | **4,40** | **3,12** |
  | Grille, liste | orange | 7,70 | 5,49 | **3,78** |
  | Ligne sélectionnée, éditeur de menu | rouge | 5,34 | **3,99** | **2,90** |
  | Ligne sélectionnée, éditeur de menu | orange | 6,83 | 4,99 | **3,50** |
  | Formulaire | rouge | 6,00 | **4,40** | sans objet |
  | Formulaire | orange | 7,70 | 5,49 | sans objet |

  Sur 152 textes d'alerte mesurés, 42 sont sous 4,5:1 (en gras). Aucun n'est resté sans mesure ou indéterminé.
- 2026-12-23 · **Autre défaut mesuré sur la même base** : `label-content-name-mismatch`, sérieux, dans l'éditeur de menu, en anglais et en français, sur une ligne visible. Le bouton affiche « Visible » mais s'appelle « Masquer <nom> ». Corriger les seules opacités laisserait donc le deuxième critère en échec.
- 2026-12-23 · **Limite du premier parcours** : lancé sur la base, le parcours proposé échoue comme attendu, avec 4 violations `color-contrast`, mais s'arrête à la grille, son premier état. Il ne montre donc ni les états suivants ni le défaut de nom, que seul le relevé complet a établis.
- 2026-12-23 · Décision du coordinateur : corriger ici le nom du bouton, et rien d'autre dans `MenuItemRow`. `touches` ajoute ce composant, son test et les tests des deux éditeurs, qui trouvent le bouton par son nom. La ligne masquée, pâlie en entier, fait l'objet de [E-94](E-94-hidden-menu-row-contrast.md).
- 2026-12-23 · Correction des alertes (`d1ccf1d0`) : les deux opacités sont retirées. Textes, liens et nombre de problèmes ne changent pas. Les raisons et « +N autres » prennent la couleur des noms, donc 5,34:1 au moins d'après les mesures ci-dessus. Cette valeur est déduite et reste à mesurer.
- 2026-12-23 · Correction du bouton (`65b7fd16`) : son nom commence par le texte affiché, puis donne l'action et l'élément, avec les traductions existantes. « Visible, Masquer Negroni » ou « Masqué, Afficher Negroni », en anglais « Visible, Hide Negroni » ou « Hidden, Show Negroni ». Le texte affiché et l'action ne changent pas. Les tests des cartes de cocktails et de bouteilles vérifient désormais aussi l'état dans ce nom.
- 2026-12-23 · Tests unitaires. Les tests définitifs, lancés sur les deux composants d'avant, donnent 13 échecs sur 73, tous dus à l'opacité ou au nom du bouton. Sur `2388d99a`, arbre propre, 475 tests ciblés réussissent dans 38 fichiers, ainsi que les types, le lint et le format. Dans jsdom, axe laisse le nom du bouton indéterminé et ne calcule aucune couleur. La comparaison de noms d'axe 4.14.1, appelée seule, refuse les quatre anciens noms et accepte les nouveaux.
- 2026-12-23 · Parcours Playwright (`2388d99a`) écrit et typé, **pas encore lancé dans cette version**. Dans l'éditeur de menu, il vérifie le nouveau nom après axe, pour qu'axe refuse lui-même l'ancien. Deux références à lancer : sur `4a4508f0`, échec attendu dès la grille pour les contrastes ; sur `d1ccf1d0`, alertes corrigées mais ancien nom, échec attendu dans l'éditeur de menu pour `label-content-name-mismatch` seulement.
- 2026-12-23 · Quota : 24 requêtes calculées dans la suite, soit 100 ou 101 libres sur 600. Le choix entre le parcours courant et `@matrix-only` attend la mesure de la suite complète.
- 2026-12-23 · Restent à faire : mesurer le code corrigé dans un navigateur, lancer les deux références et la suite complète, choisir le profil, puis `verify.mjs E-89 --full`. Les critères seront cochés ensuite.
- 2026-12-23 · `develop` intégré par un commit de fusion (`93665cb6`), au commit `8356391fbe0edeed10f75a00e8941b3129c86c43` (E-85, E-88 et C-88). Les deux composants, `e2e` et `scripts` y sont identiques à ceux de `4a4508f0` : les mesures d'avant correction restent valables comme historique.
- 2026-12-23 · Références précisées : le parcours sera lancé sur `8356391f`, et non plus sur `4a4508f0`. `d1ccf1d0` a été fait sur `4a4508f0` et ne contient pas cette base. Il montre seulement l'effet de la correction des contrastes sans celle du nom.
- 2026-12-23 · Le commentaire du parcours sur le changement de langue était faux : recharger la page coûte environ 7 requêtes, à comparer aux 24 calculées pour ce parcours. [E-94](E-94-hidden-menu-row-contrast.md) est précisée : fichiers touchés, parcours à compléter et marge du quota.
- 2026-12-23 · CI du commit de test `9bc715e3` (la PR et `ee8df55c`) : [exécution 51263072132](https://github.com/Lulu300/carta-cocktail/actions/runs/51263072132), tâche 158349554263. Le parcours réussit en 5,2 s dans Chromium à 375 px, donc au-dessus du seuil. Les valeurs exactes restent à relever. La suite a utilisé 495 requêtes sur 600 en Chromium et 225 en mobile, soit 105 et 375 libres. Ces totaux ne donnent pas le coût du seul parcours.
- 2026-12-23 · Quota : c'est le total du lancement qui doit laisser 100 requêtes libres, même au-delà d'une minute. Si la marge manque, le parcours sera allégé, puis le profil scindé si nécessaire. Le passage à `@matrix-only` n'est plus prévu.
- 2026-12-23 · **Mesures après correction** sur la tête `4bdd286ce9e9101e1b507b72cdf0cfd54a8586a5`, base `8356391fbe0edeed10f75a00e8941b3129c86c43`. Cinq essais, lancés une fois chacun sur sa propre pile isolée : Chromium 159.0.8154.6 sans interface, 375 × 812 px, axe-core 4.14.1.

  | Code | Lancement | Résultat |
  |---|---|---|
  | `8356391f` | parcours | refusé comme attendu, dès la grille : 4 violations `color-contrast`, toutes sur les textes pâlis |
  | `d1ccf1d0` | relevé complet | dix états, aucun texte sous 4,5:1. Seul défaut : `label-content-name-mismatch` dans l'éditeur de menu, en anglais et en français |
  | `d1ccf1d0` | parcours | refusé comme attendu, dans l'éditeur de menu, pour ce seul nom |
  | `4bdd286c` | relevé complet | dix états, 152 textes d'alerte sur 152 conformes, minimum 5,34:1, aucune violation sérieuse ou critique |
  | `4bdd286c` | profil Chromium complet | 30 parcours réussis, aucun ignoré |

- 2026-12-23 · **Contrastes corrigés**, identiques en anglais et en français. Les raisons et « +N autres » ont maintenant celui des noms.

  | État | Alerte | Noms, raisons et « +N autres » |
  |---|---|---:|
  | Grille, liste et formulaire | rouge | 6,00 |
  | Grille, liste et formulaire | orange | 7,70 |
  | Ligne sélectionnée, éditeur de menu | rouge | 5,34 |
  | Ligne sélectionnée, éditeur de menu | orange | 6,83 |

  Le formulaire liste tout et n'a pas de « +N autres ».
- 2026-12-23 · Critères non mesurés par axe : le nom garde sa graisse et, s'il est un lien, son soulignement. Le parcours vérifie chaque texte et chaque lien des alertes, « +N autres » compris. La correction ne retire que les deux opacités.
- 2026-12-23 · **Ligne masquée, hors de cette fiche** : relevée à part sur `4bdd286c`, elle reste à 2,39 en rouge et 2,89 en orange. [E-94](E-94-hidden-menu-row-contrast.md) la traite.
- 2026-12-23 · **Quota** du profil Chromium complet sur `4bdd286c` : total, pic et fenêtre la plus chargée à 497, soit 103 requêtes libres sur 600 et aucun 429. Ce parcours en envoie 24. La [CI de cette tête](https://github.com/Lulu300/carta-cocktail/actions/runs/51276746253) en compte 491 en Chromium et 227 en mobile. Le parcours reste dans le profil courant, mais la marge au-dessus des 100 requêtes à garder libres n'est que de 3 dans cet essai.
- 2026-12-23 · `verify.mjs E-89 --targeted` sur `4bdd286c`, arbre propre : 23 commandes réussies, 2308 tests du frontend, Smoke, 30 parcours en Chromium et 14 en mobile, aucun test ignoré. Requêtes : 495 en Chromium, 226 en mobile et 40 pour Smoke, aucun 429.
- 2026-12-23 · Limites : seul Chromium à 375 px a été mesuré pour ce parcours. `d1ccf1d0` ne contient pas la base intégrée.
- 2026-12-23 · Ce commit ne change que cette fiche. Le bilan de `verify.mjs E-89 --full` porte sur lui et figure dans la PR.
