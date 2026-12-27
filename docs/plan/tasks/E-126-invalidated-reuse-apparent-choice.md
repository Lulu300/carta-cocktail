---
id: E-126
title: "Éviter une sélection apparente sur une bouteille dont la réutilisation est invalidée"
phase: E
lane: frontend
criticite: basse
effort: S
status: blocked
owner: mixed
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
- [E-104](E-104-settled-row-red-status.md) accorde la pastille et l’étiquette d’en-tête (`MatchDot` et `MatchBadge`) à la présence d’une résolution effective. E-104 ne modifie pas les contrôles de sélection dans le panneau ouvert ni le recalcul des résolutions.

## Problème constaté

**Observé dans Chromium 159 sur `3b5010fa` et `fc197a6f` (code identique à `1d806dcf`), en français et en anglais, à 375 et 1 280 px, avec une API simulée et des données synthétiques.** Aucun essai n’a été mené sur une version publiée ni sur un vrai serveur (aucune écriture réelle en base).

1. **État juste après la séparation des destinations (`Rhum` → `Sirop` → `Rhum`), panneau ouvert sur « Maison · Sirop ».**

| Variante de « Maison · Sirop » | En-tête sur `3b5010fa` | En-tête sur `fc197a6f` | Bouton d’action avec `aria-pressed="true"` | Valeur du `<select>` | Bandeau et bouton Suivant |
| --- | --- | --- | --- | --- | --- |
| `matched` (une « Maison » existe dans Sirop, `#201`) | « Correspondance trouvée » / « Match found » | « Choix requis » / « Choice required » | « Utiliser existant » / « Use existing » (actif) | `201` (`Maison · Sirop · Bar · 90% · #201`) | « 1 dépendance à résoudre » / « 1 dependency to resolve », Suivant désactivé |
| `missing` (aucune « Maison » dans Sirop) | « À créer » / « To create » | « Choix requis » / « Choice required » | « Créer » / « Create » (actif) | Absent (champs de création affichés) | « 1 dépendance à résoudre » / « 1 dependency to resolve », Suivant désactivé |

2. **Scénario A observé sur `fc197a6f` (clic souris sur la seule ligne « Maison · Rhum » `#101`, sans toucher « Maison · Sirop », FR/EN × 375 et 1 280 px, `8` `POST` capturés).** Après la séparation et l’alerte sur « Maison · Sirop », l’administrateur clique uniquement « Utiliser existant » sur « Maison · Rhum » (`#101`), en gardant les catégories séparées :

- **Variante `matched`.** Sans aucune action sur « Maison · Sirop », la seconde ligne quitte `danger` « Choix requis » et passe au vert `success` « Correspondance trouvée » / « Match found » (`#201`). Le bandeau affiche « Toutes les dépendances sont résolues » / « All dependencies are resolved » et Suivant redevient actif. À l’étape de synthèse, « Maison · Sirop · Ligne 2 » figure sous les entités existantes utilisées (`→ correspond à Maison · Sirop · Bar · 90% · #201`). La confirmation volontaire interceptée sur l’API simulée (`POST /api/cocktails/import/confirm`, `897` octets) contient `bottleOccurrences` avec `"0": {"action":"use_existing","existingId":101,"explicit":true}` et `"1": {"action":"use_existing","existingId":201}` (sans drapeau `explicit`).
- **Variante `missing`.** Sans aucune action sur « Maison · Sirop », la seconde ligne quitte `danger` « Choix requis » et passe à l’ambre `warning` « À créer » / « To create ». Le bandeau passe à résolu et Suivant redevient actif. La synthèse liste « Maison · Sirop · Ligne 2 » dans « Entités à créer (1) ». La confirmation volontaire interceptée (`962` octets) contient `bottleOccurrences` avec `"0": {"action":"use_existing","existingId":101,"explicit":true}` et `"1": {"action":"create","data":{"name":"Maison","categoryName":"Sirop","capacityMl":700,"remainingPercent":100}}` (sans drapeau `explicit`).
- **Risque observé.** Dans ce scénario, le choix automatique (`#201` ou création par défaut de `700 ml` à `100 %`) revient sur la seconde occurrence après édition de la première, ce qui débloque Suivant et inclut ce choix automatique dans la confirmation simulée sans nouvelle action sur « Maison · Sirop ».

3. **Scénario B observé sur `fc197a6f` (nouveau clic souris sur le bouton d’action déjà marqué `aria-pressed="true"` de « Maison · Sirop », FR/EN × 375 et 1 280 px, `8` `POST` capturés).** En repartant de l’état séparé, sans changer d’action au préalable :

- **Variante `matched`.** Cliquer à nouveau sur « Utiliser existant » (`aria-pressed="true"`) fait passer « Maison · Sirop » au vert « Correspondance trouvée » (`#201`), réactive Suivant et envoie `bottleOccurrences` (`897` octets) avec `"0": {"action":"use_existing","existingId":101}` et `"1": {"action":"use_existing","existingId":201,"explicit":true}`.
- **Variante `missing`.** Cliquer à nouveau sur « Créer » (`aria-pressed="true"`) fait passer « Maison · Sirop » à l’ambre « À créer », réactive Suivant et envoie `bottleOccurrences` (`962` octets) avec `"0": {"action":"use_existing","existingId":101}` et `"1": {"action":"create","data":{"name":"Maison","categoryName":"Sirop","capacityMl":700,"remainingPercent":100},"explicit":true}`.
- Les `16` `POST` interceptés dans la sonde proviennent uniquement des scénarios A (`8`) et B (`8`). Contrairement au scénario A, l’administrateur agit sur la seconde ligne (l’occurrence `"1"` porte `explicit: true`), mais le bouton paraît déjà actif avant ce clic.

4. **Scénario C observé sur `fc197a6f` (touche `Entrée` au clavier sur le bouton actif de « Maison · Sirop », uniquement à `1 280 px` en FR et en EN, sans synthèse ni `POST`).** En repartant de l’état séparé, placer le focus sur « Utiliser existant » (`matched`) ou « Créer » (`missing`) puis presser `Entrée` fait passer « Maison · Sirop » au vert « Correspondance trouvée » (`matched`) ou à l’ambre « À créer » (`missing`) et réactive Suivant à l’écran de résolution. La sonde s’arrête à cet écran : ni la synthèse, ni le drapeau `explicit`, ni un corps `POST`, ni la largeur `375 px` n’ont été testés au clavier.

**Déduit de la lecture du code.**

- Dans `recipeBottleChoices.ts`, quand la réutilisation `reuse_created` n’est plus proposée (`isReuseLost`), le calcul supprime l’entrée dans `choices` (`delete choices[ref.key]`) sans marqueur persistant, contrairement à E-102. La ligne revient à `resolution === undefined` alors que son statut recalculé vaut `matched` ou `missing`.
- Dans `importResolutions.ts`, `isResolutionComplete` renvoie `false` pour une bouteille sans résolution, ce qui bloque Suivant juste après la séparation.
- Dans `ImportCocktailWizard.tsx`, l’assistant passe cet ensemble effectif sans la clé à `ImportStepResolve.tsx`. Dès qu’une autre ligne est éditée (`ImportStepResolve.tsx`, `importCocktailReducer.ts`), l’état est recopié sans l’ancienne réutilisation explicite perdue ; au recalcul suivant, `buildAutoResolutions` reconstruit le choix automatique de la seconde occurrence, ce qui explique le retour silencieux observé dans le scénario A.
- Dans `entitySelection.ts`, `entitySelection()` retombe sur `defaultChoice(entity)` (`use_existing` pour `matched`, `create` pour `missing`) et sur `suggestedId` (`201` pour `matched`) lorsque `resolution` vaut `undefined`. Dans `ImportEntityRow.tsx`, `RowChoiceDetails` affiche alors la liste `<select>` préremplie sur `201` ou les champs de création par défaut (`defaultCreateData`).
- Dans la variante `matched`, un clic humain sur l’option déjà sélectionnée `201` d’un `<select>` natif peut ne déclencher aucun événement `change` (non testé à la souris native sur la liste ; Playwright déclenche un événement synthétique sur `selectOption`). `ChoiceButton` reste activé malgré `aria-pressed="true"` et `choose` appelle `onChange`, ce qui explique les scénarios B et C.

**Question à trancher avant toute future correction.**

Lorsqu’une réutilisation `reuse_created` est invalidée par séparation des destinations, le coordinateur a saisi le propriétaire pour arbitrer la règle produit sans réponse à ce stade. Les deux alternatives soumises sont :

1. Exiger un nouveau choix sur la ligne concernée, sans présélection, même après modification d’une autre ligne.
2. Rétablir immédiatement le choix automatique dès la séparation, en l’indiquant dans le résumé.

La présente fiche ne présume pas de la réponse.

## Ce qu'il faut faire

1. Reproduire au clavier et à la souris les deux variantes (`matched` et `missing`) après perte de `reuse_created`, panneau ouvert, y compris le comportement du `<select>` natif sur la même valeur, la confirmation au clavier (`375` et `1 280 px`) et l’édition d’une autre ligne.
2. Attendre la décision du propriétaire saisie par le coordinateur sur la règle attendue pour le panneau ouvert et la persistance du blocage après édition d’une autre ligne (fiche en `status: blocked` et `owner: mixed` conformément à `AGENTS.md` jusqu’à l’accord explicite et la fusion d’[E-104](E-104-settled-row-red-status.md)).
3. Appliquer la règle retenue sans casser les choix automatiques matérialisés (`matched` ou `missing` avec résolution présente), ni la règle d’en-tête d’E-104, ni les cas d’E-102 ou d’E-86.
4. Vérifier au clavier et à la souris la confirmation explicite (y compris la bouteille suggérée ou la création par défaut), l’effet d’une édition sur une autre ligne, l’état de Suivant, la synthèse et le corps `bottleOccurrences` envoyé.

## Critères d'acceptation

- [ ] La décision retenue (et son accord si décision produit) figure au Journal.
- [ ] Après perte d’une réutilisation sur une bouteille revenue à `matched` ou `missing`, le panneau ouvert ne contredit plus l’absence de résolution effective et l’édition d’une autre ligne respecte la règle décidée.
- [ ] L’administrateur peut confirmer un choix explicite au clavier comme à la souris, y compris la bouteille existante suggérée ou la création par défaut.
- [ ] Une fois le choix confirmé, le bandeau passe à résolu, Suivant redevient actif et le corps envoyé contient exactement la décision choisie.
- [ ] Les choix automatiques (`matched` et `missing` initialisés avec une résolution effective) gardent leur affichage et leur sélection actuels.
- [ ] Les règles d’[E-86](E-86-folded-row-required-choice.md), [E-102](E-102-stale-manual-substitute.md) et [E-104](E-104-settled-row-red-status.md) restent intactes.

## Tests à ajouter ou adapter

- `entitySelection.test.ts` : sélection renvoyée pour une bouteille `matched` ou `missing` avec `resolution === undefined` face aux choix automatiques matérialisés.
- `ImportEntityRow.test.tsx` : état de `aria-pressed`, valeur du `<select>` et confirmation explicite au clavier et à la souris sur le panneau ouvert.
- `ImportCocktailWizard.test.tsx` : séparation des destinations « Rhum » et « Sirop » dans les variantes `matched` et `missing`, édition de la seule première occurrence (« Maison · Rhum » `#101`), nouveau clic sur le bouton d’action, activation de Suivant, synthèse et contrôle de `bottleOccurrences` dans le corps envoyé.
- Contrôle navigateur en français et en anglais (375 et 1 280 px) sur le panneau ouvert, au clavier et à la souris.

## Points d'attention

- Commencer après [E-104](E-104-settled-row-red-status.md).
- Vérifier avant modification qu’aucune fiche sur `ImportEntityRow` ou `entitySelection` ([E-86](E-86-folded-row-required-choice.md), [E-103](E-103-recipe-match-narrow-width.md)) n’est menée en parallèle.
- Arbitrage produit en attente auprès du propriétaire (`status: blocked`, `owner: mixed` conformément à `AGENTS.md`). Ne pas présumer de la réponse et ne démarrer aucun travail de code avant l’accord explicite et la fusion d’[E-104](E-104-settled-row-red-status.md).
- Ne pas casser les choix automatiques ni les préférences en conflit de [C-86](C-86-moved-preference-reimport.md).

## Journal

- 2026-12-27 — Créée comme suite documentaire d’[E-104](E-104-settled-row-red-status.md), identifiant réservé par le coordinateur. Constat repris des relevés Chromium simulés de E-104 sur `3b5010fa` et `fc197a6f`, sans travail de code engagé sur cette fiche.
- 2026-12-27 — Complément de constat à la suite du deuxième avis intermédiaire d’Astra (relecture portant sur `d579526e`, code `fc197a6f` ; sonde privée Chromium 159 lancée sur la tête documentaire `1d806dcf` / code `fc197a6f`, API simulée, preuves hors dépôt) : séparation des scénarios A (clic sur la seule première occurrence « Maison · Rhum » `#101`, FR/EN × 375 et 1 280 px, `8` `POST`), B (nouveau clic souris sur le bouton actif de « Maison · Sirop », FR/EN × 375 et 1 280 px, `8` `POST`) et C (`Entrée` clavier sur ce même bouton à `1 280 px` en FR et en EN, état d’écran seul sans synthèse ni `POST`). Le scénario A montre le retour du choix automatique (`#201` ou création `700 ml` / `100 %`, sans `explicit` dans `bottleOccurrences`) et le déblocage de Suivant. Aucune modification fonctionnelle engagée.
- 2026-12-27 — Passage en `status: blocked` et `owner: mixed` conformément à `AGENTS.md` : le coordinateur a saisi le propriétaire pour arbitrer la règle après perte de réutilisation entre (1) exiger un nouveau choix sur la ligne concernée, sans présélection, même après modification d’une autre ligne, et (2) rétablir immédiatement le choix automatique dès la séparation en l’indiquant dans le résumé. Condition de reprise : accord explicite du propriétaire et fusion d’[E-104](E-104-settled-row-red-status.md), pour un travail ultérieur séparé. Aucun travail de code démarré ; E-104 reste `review` / `agent` sans dépendre de cet arbitrage.
