---
id: E-126
title: "Éviter une sélection apparente sur une bouteille dont la réutilisation est invalidée"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-104]
touches: [frontend/src/components/import/entitySelection.ts, frontend/src/components/import/entitySelection.test.ts, frontend/src/components/import/ImportEntityRow.tsx, frontend/src/components/import/ImportEntityRow.test.tsx, frontend/src/components/import/ImportCocktailWizard.test.tsx]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant la relecture de [E-104](E-104-settled-row-red-status.md), à l’étape « Vérifier les ingrédients » de l’import d’une recette. Deux lignes du fichier nomment toutes les deux « Maison », l’une en catégorie « Rhum » et l’autre en catégorie « Sirop ». L’administrateur redirige d’abord « Rhum » vers « Sirop », puis choisit sur « Maison · Sirop » de réutiliser la création de « Maison · Rhum ». Quand il remet ensuite « Rhum » sur « Rhum », les deux catégories de destination se séparent et la réutilisation devient impossible.

Cette fiche se situe à côté de trois autres sujets distincts sur la même étape :

- [E-86](E-86-folded-row-required-choice.md) porte sur une ligne repliée dont le choix devient obligatoire. Ici, la ligne est ouverte et ses contrôles sont visibles.
- [E-102](E-102-stale-manual-substitute.md) porte sur un substitut manuel devenu indisponible dans le stock. Ici, le choix perdu est une réutilisation de création (`reuse_created`).
- [E-104](E-104-settled-row-red-status.md) accorde la pastille et l’étiquette d’en-tête (`MatchDot` et `MatchBadge`) à la présence d’une résolution effective. E-104 ne modifie pas les contrôles de sélection dans le panneau ouvert.

## Problème constaté

**Observé dans Chromium 159 sur `3b5010fa` et `fc197a6f`, en français et en anglais, à 375 et 1 280 px, avec une API simulée et des données synthétiques.** Le scénario couvre les deux variantes possibles pour « Maison · Sirop » après la séparation des destinations :

| Variante de « Maison · Sirop » | En-tête sur `3b5010fa` | En-tête sur `fc197a6f` | Bouton d’action avec `aria-pressed="true"` | Valeur du `<select>` | Bandeau et bouton Suivant |
| --- | --- | --- | --- | --- | --- |
| `matched` (une « Maison » existe dans Sirop, `#201`) | « Correspondance trouvée » / « Match found » | « Choix requis » / « Choice required » | « Utiliser existant » / « Use existing » (actif) | `201` (`Maison · Sirop · Bar · 90% · #201`) | « 1 dépendance à résoudre » / « 1 dependency to resolve », Suivant désactivé |
| `missing` (aucune « Maison » dans Sirop) | « À créer » / « To create » | « Choix requis » / « Choice required » | « Créer » / « Create » (actif) | Absent (champs de création affichés) | « 1 dépendance à résoudre » / « 1 dependency to resolve », Suivant désactivé |

Dans ces essais, aucun `POST` incorrect n’a été observé : le bouton Suivant reste bloqué tant qu’aucune nouvelle décision explicite n’est enregistrée. Aucun essai n’a été mené sur une version publiée.

**Déduit de la lecture du code, sans essai sur la validation de la même valeur.**

- Dans `recipeBottleChoices.ts`, quand la réutilisation `reuse_created` n’est plus proposée (`isReuseLost`), le calcul supprime l’entrée dans `choices` (`delete choices[ref.key]`). La ligne revient à `resolution === undefined` alors que son statut recalculé vaut `matched` ou `missing`.
- Dans `importResolutions.ts`, `isResolutionComplete` renvoie `false` pour une bouteille sans résolution. Le bandeau compte une dépendance à résoudre et bloque Suivant.
- Dans `entitySelection.ts`, `entitySelection()` retombe sur `defaultChoice(entity)` (`use_existing` pour `matched`, `create` pour `missing`) et sur `suggestedId` (`201` pour `matched`) lorsque `resolution` vaut `undefined`. Dans `ImportEntityRow.tsx`, `RowChoiceDetails` affiche alors la liste `<select>` préremplie sur `201` ou les champs de création par défaut (`defaultCreateData`).
- Dans la variante `matched`, comme le `<select>` natif affiche déjà la valeur `201`, resélectionner cette même valeur dans le `<select>` peut ne déclencher aucun événement `change`.
- Un clic sur le bouton d’action déjà marqué `aria-pressed="true"` pourrait tout de même confirmer cette valeur sans changer d’action : `ChoiceButton` reste activé et `choose` appelle `onChange` avec `suggestedId` ou `defaultCreateData`. Ce geste reste non vérifié dans un navigateur et contre-intuitif lorsque le bouton paraît déjà actif.

**À vérifier.**

- Le comportement exact au clavier et à la souris sur le bouton déjà marqué `aria-pressed="true"` et sur le `<select>` prérempli.
- Le comportement souhaité pour le panneau ouvert dans ces deux variantes : la présente fiche ne fixe pas de nouvelle règle produit.

## Ce qu'il faut faire

1. Reproduire au clavier et à la souris les deux variantes (`matched` et `missing`) après perte de `reuse_created`, panneau ouvert, et relever ce que l’administrateur peut faire pour confirmer la proposition ou choisir une autre option.
2. Définir avec le coordinateur, si une décision d’interface est nécessaire, la présentation attendue des boutons d’action et des détails du panneau ouvert lorsqu’une bouteille n’a aucune résolution effective.
3. Adapter la sélection dans le panneau ouvert sans toucher aux vrais défauts automatiques matérialisés (`matched` ou `missing` avec résolution présente), ni à la règle d’en-tête d’E-104, ni aux cas d’E-102 ou d’E-86.
4. Vérifier que l’administrateur peut enregistrer un choix explicite, y compris pour la bouteille suggérée ou la création par défaut, débloquer Suivant et envoyer le corps de confirmation attendu.

## Critères d'acceptation

- [ ] Après perte d’une réutilisation sur une bouteille revenue à `matched` ou `missing`, le panneau ouvert ne contredit plus l’absence de résolution effective.
- [ ] L’administrateur peut confirmer un choix explicite au clavier comme à la souris, y compris la bouteille existante suggérée ou la création par défaut.
- [ ] Une fois le choix confirmé, le bandeau passe à résolu, Suivant redevient actif et le corps envoyé contient exactement la décision choisie.
- [ ] Les vrais défauts automatiques (`matched` et `missing` initialisés avec une résolution effective) gardent leur affichage et leur sélection actuels.
- [ ] Les règles d’[E-86](E-86-folded-row-required-choice.md), [E-102](E-102-stale-manual-substitute.md) et [E-104](E-104-settled-row-red-status.md) restent intactes.

## Tests à ajouter ou adapter

- `entitySelection.test.ts` : sélection renvoyée pour une bouteille `matched` ou `missing` avec `resolution === undefined` face aux vrais défauts automatiques matérialisés.
- `ImportEntityRow.test.tsx` : état de `aria-pressed`, valeur du `<select>` et confirmation explicite au clavier et à la souris sur le panneau ouvert.
- `ImportCocktailWizard.test.tsx` : séparation des destinations « Rhum » et « Sirop » dans les variantes `matched` et `missing`, confirmation du choix explicite, activation de Suivant et contrôle du corps envoyé.
- Contrôle navigateur en français et en anglais (375 et 1 280 px) sur le panneau ouvert, au clavier et à la souris.

## Points d'attention

- Commencer après [E-104](E-104-settled-row-red-status.md).
- Vérifier avant modification qu’aucune fiche sur `ImportEntityRow` ou `entitySelection` ([E-86](E-86-folded-row-required-choice.md), [E-103](E-103-recipe-match-narrow-width.md)) n’est menée en parallèle.
- Ne pas imposer de règle produit nouvelle sans validation du coordinateur.
- Ne pas casser les vrais défauts automatiques ni les préférences en conflit de [C-86](C-86-moved-preference-reimport.md).

## Journal

- 2026-12-27 — Créée comme suite documentaire d’[E-104](E-104-settled-row-red-status.md), identifiant réservé par le coordinateur. Constat repris des relevés Chromium simulés de E-104 sur `3b5010fa` et `fc197a6f`, sans travail de code engagé sur cette fiche.
