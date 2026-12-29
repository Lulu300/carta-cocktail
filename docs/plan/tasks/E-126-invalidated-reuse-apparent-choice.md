---
id: E-126
title: "Éviter une sélection apparente sur une bouteille dont la réutilisation est invalidée"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [E-104]
touches: [frontend/src/components/import/entitySelection.ts, frontend/src/components/import/entitySelection.test.ts, frontend/src/components/import/ImportEntityRow.tsx, frontend/src/components/import/ImportEntityRow.test.tsx, frontend/src/components/import/ImportCocktailWizard.test.tsx, frontend/src/components/import/recipeBottleChoices.ts, frontend/src/components/import/recipeBottleChoices.test.ts, frontend/src/components/import/importCocktailReducer.ts, frontend/src/components/import/importCocktailReducer.test.ts, frontend/src/components/import/importResolutions.ts, frontend/src/components/import/ImportStepResolve.tsx, frontend/src/components/import/ImportCocktailWizard.tsx, docs/plan/tasks/E-141-native-option-manual.md]
sources: []
branch: fix/E-126-invalidated-reuse-apparent-choice
pr: 496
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

## Décision du propriétaire du 27 décembre 2026

Quand la séparation des destinations invalide une réutilisation, supprimer toute présélection sur la ligne concernée. Seul un nouveau choix explicite sur cette ligne permet de la résoudre. Modifier une autre ligne ne doit ni rétablir un choix automatique ni débloquer Suivant.

## Ce qu'il faut faire

1. Reproduire les scénarios A à C pour `matched` et `missing`, panneau ouvert. Vérifier le choix par clic sur le bouton d’action et au clavier jusqu’à la confirmation aux deux largeurs. Vérifier aussi au clavier le retour à la bouteille suggérée dans la liste.
2. Conserver l’état de choix requis de l’occurrence après perte de `reuse_created`, y compris quand une autre ligne déclenche le recalcul des résolutions. Accorder l’en-tête, les contrôles du panneau et le bandeau à cet état.
3. Permettre de choisir explicitement la bouteille suggérée ou la création par défaut. Vérifier Suivant, la synthèse et le corps `bottleOccurrences` envoyé.

## Critères d'acceptation

- [x] Après invalidation, « Maison · Sirop » reste en « Choix requis ». Aucune action n’est pressée, aucune bouteille ni création n’est présélectionnée.
- [x] Dans les deux variantes, agir uniquement sur « Maison · Rhum » laisse la seconde occurrence non résolue, le bandeau visible et Suivant désactivé. Aucune confirmation n’est possible.
- [x] Au clavier comme à la souris, l’administrateur peut choisir sur la seconde occurrence la bouteille suggérée ou la création par défaut. Si toutes les lignes sont résolues, Suivant redevient actif. La synthèse et le corps envoyé reprennent le choix explicite de la bonne occurrence.
- [x] Les choix automatiques (`matched` et `missing` initialisés avec une résolution effective) gardent leur affichage et leur sélection actuels.
- [x] Les règles d’[E-86](E-86-folded-row-required-choice.md), [E-102](E-102-stale-manual-substitute.md) et [E-104](E-104-settled-row-red-status.md) restent intactes.

## Tests à ajouter ou adapter

- Dans `recipeBottleChoices.test.ts` et `importCocktailReducer.test.ts`, couvrir la séparation puis le recalcul après édition de la seule première occurrence. Comparer à une résolution automatique initiale valide.
- Dans `entitySelection.test.ts` et `ImportEntityRow.test.tsx`, contrôler l’absence de sélection, `aria-pressed`, le sélecteur et les champs de création avant et après le choix explicite.
- Dans `ImportCocktailWizard.test.tsx`, rejouer les deux variantes. Vérifier le blocage persistant du scénario A sans envoi, puis la résolution volontaire de la seconde ligne, la synthèse et `bottleOccurrences` avec le choix explicite.
- En français et en anglais, à 375 et 1 280 px, vérifier les deux variantes après modification de la seule première ligne, puis le choix sur la seconde par clic sur le bouton d’action ou par Tab et Entrée. Pour `matched`, passer de #201 à #202 puis revenir à #201 par frappe du nom, sans `selectOption`. Contrôler la synthèse par ligne et l’unique confirmation volontaire sur l’API simulée.
- Renouveler l’aperçu du même fichier, avec et sans #301. Modifier uniquement la capacité de la création source. Vérifier que la séparation impose un choix et que le maintien de la destination commune conserve la réutilisation.

## Points d'attention

- Vérifier les conflits sur l’assistant avant de commencer, notamment avec [E-86](E-86-folded-row-required-choice.md) et [E-103](E-103-recipe-match-narrow-width.md).
- Préserver les préférences en conflit de [C-86](C-86-moved-preference-reimport.md). Distinguer une réutilisation perdue d’une résolution automatique encore valide.
- Distinguer le clic sur « Utiliser existant », qui choisit déjà la suggestion, du clic sur une option du menu système. Le propriétaire a réservé le second geste à [E-141](E-141-native-option-manual.md), après E-126. Une ouverture de liste ne prouve aucun choix d’option.

## Journal

- 2026-12-27 — Créée comme suite documentaire d’[E-104](E-104-settled-row-red-status.md), identifiant réservé par le coordinateur. Constat repris des relevés Chromium simulés de E-104 sur `3b5010fa` et `fc197a6f`, sans travail de code engagé sur cette fiche.
- 2026-12-27 — Complément de constat à la suite du deuxième avis intermédiaire d’Astra (relecture portant sur `d579526e`, code `fc197a6f` ; sonde privée Chromium 159 lancée sur la tête documentaire `1d806dcf` / code `fc197a6f`, API simulée, preuves hors dépôt) : séparation des scénarios A (clic sur la seule première occurrence « Maison · Rhum » `#101`, FR/EN × 375 et 1 280 px, `8` `POST`), B (nouveau clic souris sur le bouton actif de « Maison · Sirop », FR/EN × 375 et 1 280 px, `8` `POST`) et C (`Entrée` clavier sur ce même bouton à `1 280 px` en FR et en EN, état d’écran seul sans synthèse ni `POST`). Le scénario A montre le retour du choix automatique (`#201` ou création `700 ml` / `100 %`, sans `explicit` dans `bottleOccurrences`) et le déblocage de Suivant. Aucune modification fonctionnelle engagée.
- 2026-12-27 — Passage en `status: blocked` et `owner: mixed` conformément à `AGENTS.md` : le coordinateur a saisi le propriétaire pour arbitrer la règle après perte de réutilisation entre (1) exiger un nouveau choix sur la ligne concernée, sans présélection, même après modification d’une autre ligne, et (2) rétablir immédiatement le choix automatique dès la séparation en l’indiquant dans le résumé. Condition de reprise : accord explicite du propriétaire et fusion d’[E-104](E-104-settled-row-red-status.md), pour un travail ultérieur séparé. Aucun travail de code démarré ; E-104 reste `review` / `agent` sans dépendre de cet arbitrage.
- 2026-12-27 — Le propriétaire retient le nouveau choix explicite sur la ligne invalidée, sans présélection ni déblocage par une autre ligne. E-104 fusionnée, reprise autonome. Ajout du calcul des choix, du réducteur, de l’étape de résolution et de l’assistant à `touches` pour couvrir la persistance du blocage observé dans le scénario A.
- 2026-12-28 — Sur `0d73b41f`, les tests des scénarios A, B et C échouent pour `matched` et `missing`. Sur `b691f00c`, l’assistant conserve la réutilisation invalidée sans clé de création. Elle reste incomplète et aucune action ne paraît choisie. Une fois la perte enregistrée, le retour de la création source ou une nouvelle correspondance pour la même occurrence ne dispense pas de choisir. Les 507 tests d’import passent, y compris les cas de repli, de préférence en conflit et de substitut perdu.
- 2026-12-28 — Chromium 159 sans interface, API simulée et données synthétiques, français et anglais à 375 et 1 280 px. Sur chacune des deux révisions, 8 parcours A, 8 B, 8 C et 4 retours au clavier de #202 à #201 dans la liste native. Après séparation, une action paraît choisie dans 28 cas sur 28 avant, aucun après. Dans A, la seule édition de « Maison · Rhum » débloque Suivant 8 fois avant et jamais après. Sur `b691f00c`, les 28 parcours vont jusqu’à la synthèse et à la confirmation simulée après choix sur « Maison · Sirop ». L’occurrence 1 porte toujours `explicit: true`, avec #201 ou la création à 700 ml et 100 %.
- 2026-12-28 — Limite de la sonde. Dans les quatre cas B `matched` de chaque révision, le clic Playwright ouvre la liste. Après activation du bouton, seul le rectangle DOM de la première option a été mesuré (0 × 0). Ce relevé ne renseigne ni sur les autres options ni sur la surface du menu système. La sélection d’une option à la souris reste à vérifier. Les essais clavier utilisent la frappe du nom, sans `selectOption`. Aucune écriture réelle.
- 2026-12-28 — Cas signalé en relecture et reproduit sur `7fbaef76` dans Vitest avec l’API simulée. La création de « Maison · Rhum » redirigée vers 20 est réutilisée par « Maison · Sirop ». Retour au fichier inchangé puis Suivant. Le nouvel aperçu associe Sirop à 30. Suivant est actif et les deux confirmations observées envoient sur l’occurrence 1 une création à 700 ml et 100 % ou #301 sans `explicit`. Si Sirop reste en 20, le seul changement de correspondance peut aussi faire perdre une réutilisation valable.
- 2026-12-28 — Sur `196d4368`, le réducteur conserve la réutilisation explicite et sa création selon l’identité de chaque référence du fichier. Le calcul des choix contrôle ensuite la présence et l’ordre de la source, le nom et les destinations. Après séparation, modifier seulement la capacité de la source laisse la seconde occurrence sans présélection et bloque Suivant. Après choix sur celle-ci, la synthèse et le POST simulé confirment la bonne ligne, le choix explicite et la capacité modifiée de la source. Les 12 cas ciblés passent contre 9 échecs avant correction. Aucun nouvel essai navigateur sur ce code. Phase locale en relecture, critères ouverts et PR à renseigner ultérieurement.
- 2026-12-29 — Décision du propriétaire. « Accepter ces parcours après revalidation et suivre le clic natif dans une fiche manuelle séparée ». Extension de `touches` à la seule fiche [E-141](E-141-native-option-manual.md) pour consigner cette vérification humaine après E-126. Aucun clic sur une option du menu système dans les essais ci-dessous.
- 2026-12-29 — Fusion propre `e9b6d4ab6d7d0b80fdba7b494317d86e05e00e47` de `291172ee` dans `12c8a50d`. Les 517 tests d’import passent. Chromium 159 sans interface, API simulée et jeu synthétique, français et anglais à 375 et 1 280 px. Après une expiration au chargement, reprise intégrale des 44 parcours. Au départ, l’action automatique et sa valeur sont présentes. Dans les 28 séparations, la ligne ouverte demande un choix sans action pressée, liste ni champs de création. Suivant reste bloqué après les 8 éditions de la seule première ligne. Les 8 parcours B passent par clic sur le bouton, les 8 C par Tab et Entrée. Les 4 retours de #201 à #202 puis #201 passent par frappe au clavier.
- 2026-12-29 — Sur cette même fusion, les 8 nouveaux aperçus séparant les destinations bloquent Suivant avant et après le passage de la source à 850 ml. Les 8 compatibles conservent le partage. Dans les 44 cas, la synthèse identifie chaque ligne et sa rubrique ou sa cible. Une seule confirmation simulée suit l’action volontaire par parcours. La clé 1 porte toujours `explicit: true`. La clé 0 désigne #101 après séparation manuelle ou la création à 850 ml après renouvellement. Cette capacité est contrôlée dans le champ et le POST, pas affichée en synthèse. Aucune écriture réelle. Relecture en cours.
- 2026-12-29 — Après la fusion de `eb6ac799fd63200c8caab64fef904416740d8243`, les 44 parcours passent sur `d1dfd6d7c663bf21e587feb29bc79c9a1d390815` propre dans Chromium 159 sans interface, avec API simulée et données synthétiques, en français et en anglais à 375 et 1 280 px. Les 28 séparations et les 8 renouvellements incompatibles exigent un choix sur la ligne, les 8 renouvellements compatibles gardent la réutilisation. Les 44 synthèses et confirmations volontaires correspondent aux deux occurrences. Les 8 contrôles axe du dialogue ne signalent aucune violation mais laissent le contraste incomplet. Les 8 contrôles de la ligne centrée couvrent cinq textes chacun sans résultat incomplet ni violation. Le clic sur une option du menu système reste réservé à [E-141](E-141-native-option-manual.md).
- 2026-12-29 — Sur cette même fusion, les 23 commandes du ciblé passent, dont 557 tests Node, 3 295 tests frontend avec 517 tests d’import, les deux passages Smoke et 88 exécutions Playwright. Les profils principal, menus, public et mobile utilisent 466, 205, 345 et 347 requêtes sur 600, appels sans réponse compris. Aucun HTTP 429. Les contrôles complets et la CI de la tête documentaire sont suivis dans la [PR #496](https://github.com/Lulu300/carta-cocktail/pull/496).
