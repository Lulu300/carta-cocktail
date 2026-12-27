---
id: E-104
title: "Accorder la couleur d’une correspondance avec le choix déjà fait"
phase: E
lane: frontend
criticite: basse
effort: S
status: review
owner: agent
depends_on: [C-86]
touches: [frontend/src/components/import/MatchStatus.tsx, frontend/src/components/import/ImportEntityRow.tsx, frontend/src/components/import/ImportEntityRow.test.tsx, frontend/src/components/import/entitySelection.ts, docs/plan/tasks/E-126-invalidated-reuse-apparent-choice.md]
sources: ["14-audit.md §Mesures"]
branch: feature/E-104-settled-row-red-status
pr:
---

## Contexte

Constat fait sur les captures des essais navigateur de [C-86](C-86-moved-preference-reimport.md), à l’étape « Vérifier les ingrédients » de l’import d’une recette. Le code de ces couleurs existait avant C-86, qui ne le modifie pas. C-86 montre ce statut plus souvent, car chaque préférence en conflit est ambiguë et demande un choix.

[E-86](E-86-folded-row-required-choice.md) traite un autre défaut : une ligne repliée dont le choix devient obligatoire. Ici, le choix est fait et la ligne est dépliée.

## Problème constaté

**Observé dans Chromium 159 sur `3553c32d`, à 1280 px, en anglais et en français.** L’administrateur retire une préférence en conflit ou choisit une autre bouteille. Le bandeau passe au vert avec « Toutes les dépendances sont résolues » et Suivant devient actif. L’étiquette de la ligne passe de « Choix requis » à « Choix effectué », mais elle reste rouge, comme la pastille devant le nom. Les quatre captures de ces deux états le montrent. À 375 px, l’en-tête était hors de vue sur ces captures.

**Lu dans le code, sans essai.** `MatchBadge` et `MatchDot` prennent leur couleur du statut de l’aperçu, qui reste `ambiguous` après le choix. Seul le texte tient compte du choix. Une bouteille ambiguë ordinaire suit le même chemin et devrait donc donner le même résultat.

**À vérifier.**

- L’affichage d’une bouteille ambiguë ordinaire après un choix, et celui des autres types de lignes.
- L’effet pour l’administrateur : croit-il qu’il reste une erreur ? Personne ne l’a signalé.
- La version 1.23.0. Elle a les mêmes couleurs par statut, mais pas ce libellé. Elle n’a pas été essayée.

## Ce qu'il faut faire

1. Relever dans un navigateur la couleur et le texte de chaque statut, avant et après le choix.
2. Proposer au coordinateur l’apparence d’une ligne résolue à la main avant de coder. Aucune règle n’est décidée. Dire en quoi elle se distingue d’une correspondance trouvée d’office, si elle doit s’en distinguer.
3. Appliquer la règle retenue à la pastille et à l’étiquette ensemble.

Distinguer le statut reçu de l’état du choix dans une seule fonction de présentation partagée par la pastille et l’étiquette. Comparer la complexité d’`ImportEntityRow` avant et après et justifier les branches maintenues.

## Critères d'acceptation

- [ ] La règle retenue et la personne qui l’a validée figurent au Journal.
- [ ] Une fois le choix fait, la ligne ne porte plus le signal d’un choix manquant.
- [ ] Si le choix redevient nécessaire, le signal revient.
- [ ] L’état reste compréhensible sans la couleur, en français et en anglais, et les contrastes passent axe.
- [ ] Les choix, le bouton Suivant et le contenu envoyé sont inchangés.

## Tests à ajouter ou adapter

Couvrir le croisement entre ambiguïté et préférence en conflit, sans modifier la résolution envoyée.

`ImportEntityRow.test.tsx` : couleur et texte avant le choix, après un remplacement, après un retrait et après l’annulation du choix. Vérifier le résultat dans un navigateur, à 375 et 1280 px.

## Points d'attention

- `BottleImportCategoryStep` utilise aussi `MatchBadge` et `MatchDot`. Ne pas changer l’import de bouteilles sans le vouloir.
- Ne pas changer le statut reçu de l’aperçu : les règles de C-71 et de C-86 en dépendent.
- [E-86](E-86-folded-row-required-choice.md) et [E-103](E-103-recipe-match-narrow-width.md) concernent les mêmes en-têtes. Coordonner leur ordre.

## Journal

- 2026-12-23 — Créée pendant C-86 (PR #412), identifiant réservé par le coordinateur. Constat repris des captures de C-86, gardées hors dépôt. Aucune sonde propre à cette fiche.
- 2026-12-23 — Précision après la relecture des essais : le code est antérieur, mais C-86 expose plus souvent ce statut.
- 2026-12-25 — Le score d’`ImportEntityRow` est passé de 14 à 21 depuis C-83. L’audit du 24 décembre cible la présentation du choix. Aucune apparence supplémentaire validée.
- 2026-12-27 — Mesures initiales sur la base intacte `ff5ab397` (Chromium 159, FR/EN, 375 et 1 280 px, API simulée, sans Docker). Constats confirmés : une bouteille ambiguë ordinaire, une préférence en conflit C-86 ou une réutilisation garde une pastille et une étiquette rouges (`danger`) avec « Choix effectué » / « Choice made » alors que le bandeau est vert et Suivant actif ; une bouteille `missing` basculée sur « Utiliser existant » sans choix affiche « Choix requis » en ambre (`warning`) tout en bloquant Suivant ; les unités et catégories ambiguës gardent « Plusieurs correspondances » en rouge et l’avis ouvert en rouge après résolution ; le témoin `BottleImportCategoryStep` reste rouge sur les catégories ambiguës. Preuves conservées hors dépôt.
- 2026-12-27 — Décision validée par le coordinateur : Option A (ton `info`, bleu ardoise) et périmètre 1 dans `ImportEntityRow` pour l’import de recettes, sans changer les dictionnaires ni `BottleImportCategoryStep` ni `entity.status`. Règle retenue : une fonction unique `matchStatusPresentation` (dans `entitySelection.ts`, appuyée sur `isResolutionComplete`) pilote ensemble `MatchDot` et `MatchBadge`. Une vraie correspondance automatique garde `success` (« Correspondance trouvée » / « Match found »), une création par défaut sur `missing` (complète ou à corriger) garde `warning` (« À créer » / « To create »), un choix manuel complet différent du défaut passe en `info` (« Choix effectué » / « Choice made »), et un choix incomplet ou annulé revient en `danger` (« Choix requis » / « Choice required » pour une bouteille, « Plusieurs correspondances » / « Several matches » pour une unité ou catégorie ambiguë ; une création manuelle invalide sur une unité ou catégorie `matched` passe en `warning` « À créer »). L’avis ouvert `AmbiguousMatches` passe en `text-fg-muted` une fois résolu, sans toucher au témoin d’import de bouteilles.
- 2026-12-27 — Mise en place sur `2a036466` (tests associés ajoutés dans `entitySelection.test.ts` en plus de `touches`). Contrôle négatif avant correction : les 6 nouveaux tests comportementaux d’`ImportEntityRow.test.tsx` échouent sur `ff5ab397` (46 existants passent). Après correction : le type exclusif `{ tone } | { status }` de `MatchDot` et `MatchBadge` empêche de passer les deux simultanément au même composant, et `ImportEntityRow` alimente les deux à partir du même résultat `matchStatusPresentation` (`BottleImportCategoryStep` intact). Extraction interne de `RowAmbiguityNotice` (score 5) et `RowChoiceDetails` (score 8) au niveau module dans `ImportEntityRow.tsx` : le score d’`ImportEntityRow` passe de 21 à 9 (222 → 290 lignes, dépassement indicatif des 200 lignes justifié par les deux sous-composants locaux qui conservent le DOM et le focus clavier). `entitySelection.ts` passe de 207 à 248 lignes (proximité avec la sélection et réutilisation directe d’`isResolutionComplete`), sans nouveau score supérieur à 10 (`matchStatusPresentation` 6, `isDefaultResolution` 7 puis 6, `mergedConversionGap` inchangé à 11).
- 2026-12-27 — Relecture intermédiaire d’Astra sur `3b5010fa` : une réutilisation invalidée (`isReuseLost`) après séparation des destinations (`Rhum` → `Sirop` → `Rhum`) supprime la résolution de la seconde bouteille (`undefined`) alors que son statut revient à `matched` ou `missing`. `isDefaultResolution` traitait à tort `undefined` comme un défaut matérialisé, affichant vert (« Correspondance trouvée ») ou ambre (« À créer ») tandis que Suivant restait bloqué. Reproduit dans Chromium sur `3b5010fa` et par 8 échecs TDD avant correction (2 anciennes attentes corrigées et 1 cas ajouté dans `entitySelection.test.ts`, 1 test dans `ImportEntityRow.test.tsx`, 4 cas de régression intégrée dans le test associé `ImportCocktailWizard.test.tsx`, variantes `matched` et `missing`, ligne ouverte et repliée).
- 2026-12-27 — Correctif sur `fc197a6f` : `isDefaultResolution` (score 6) exige désormais une résolution effective (les choix automatiques sont déjà matérialisés par `buildAutoResolutions`). Sans résolution effective, une bouteille signale `danger` et « Choix requis » / « Choice required », même sur `matched` ou `missing`, ouverte ou repliée, tant qu’il n’y a pas de résolution effective. Les choix automatiques matérialisés (vert `success` sur l’identifiant automatique, ambre `warning` sur création par défaut `missing` valide ou à compléter) restent inchangés. `ImportEntityRow.test.tsx` couvre aussi l’unité ambiguë avec de vraies abréviations (`OZ`, `Oz`) et remplace les sélecteurs de position des `span`. `ImportCocktailWizard.test.tsx` et `entitySelection.test.ts` sont des tests associés au périmètre.
- 2026-12-27 — Contrôles locaux sur `fc197a6f` (Node 26, 2 workers Vitest, journaux distincts conservés hors dépôt) : `format:check`, `tsc -b`, `eslint --max-warnings=0`, 175 fichiers / 2 804 tests frontend réussis (0 ignoré), couverture globale 99,61 % lignes / 95,94 % branches / 98,68 % fonctions / 99,04 % instructions, couverture delta 100 % sur la base fixe `ff5ab397` (36/36 lignes exécutables : 19/19 `ImportEntityRow.tsx`, 4/4 `MatchStatus.tsx`, 13/13 `entitySelection.ts`). Build réel avec cartes cachées : chargement public initial `139,98 kB` (`139 984` octets gzip exacts sur 140 000, seuils inchangés), 2 feuilles CSS sans media queries en intervalle, précache `sw.js` de 20 fichiers sans code administrateur. Plan, guides, `git diff --check` et simulations `verify.mjs --dry-run` réussis.
- 2026-12-27 — Campagnes Chromium 159 distinguées par SHA (FR/EN, 375 × 812 et 1 280 × 800, API simulée, sans Docker, preuves par SHA hors dépôt) :
  - Sur `2a036466` : transitions de bouteille ambiguë ordinaire (y compris création manuelle invalide sur nom ou contenance vidé qui reste en `danger` « Choix requis » sans passer au bleu), catégorie ambiguë de l’import de recettes, remplacement et retrait C-86, et comparaisons brutes `POST` à 1 280 px contre `ff5ab397` (ambiguïté `848` octets, retrait C-86 `643`, remplacement `668`, import de bouteilles `1 360`, non rejouées sur `fc197a6f`).
  - Sur `fc197a6f` (campagne ronde 2) : les 16 invalidations de réutilisation (`matched`/`missing`, ouverte/repliée × FR/EN × 375/1 280 px) passent du vert ou ambre (`3b5010fa`) au rouge `danger` « Choix requis », puis au bleu `info` « Choix effectué » après choix de la bouteille `202` ou retrait (« Ignorer »). Cette campagne montre ce retour au bleu, mais ne démontre ni l’obligation de changer d’action ni la persistance du blocage après édition d’une autre ligne (voir [E-126](E-126-invalidated-reuse-apparent-choice.md)). Sur le substitut `missing` (12 états appariés), les 4 confirmations brutes `postDataBuffer()` concordent octet pour octet (`642` octets, SHA-256 `20c834c717df7bacc06988a5913bc14aa02b7abd5abaad2a429c11788ef747c1`) avec le témoin isolé compilé par `git archive` depuis `ff5ab397`. La campagne couvre aussi l’unité ambiguë `OZ`/`Oz`, le retrait C-86 et le témoin `BottleImportCategoryStep` inchangé. Côté `axe-core` dans cette ronde 2 : `44` audits (`40` sombres réels et `4` clairs forcés `data-theme="light"`), `0` violation, `1` règle `color-contrast` indéterminée dans `31` audits sur `44` (`27` sur `40` sombres et `4` sur `4` clairs forcés), sans archivage des nœuds ni des causes dans cette campagne. Calculs directs séparés de l’audit automatique. L’avis `pickOne` atténué garde son libellé impératif existant (dictionnaires hors périmètre).
- 2026-12-27 — Constat fonctionnel indépendant hors périmètre E-104 : lorsqu’`isReuseLost` efface la résolution d’une bouteille redevenue `matched` ou `missing` (`undefined`), `entitySelection()` continue d’afficher dans le panneau ouvert le bouton d’action par défaut avec `aria-pressed="true"` et le candidat suggéré (`suggestedId` dans le `<select>`) ou le formulaire de création, alors que Suivant reste bloqué tant qu’aucune résolution effective n’est reconstruite ou enregistrée. Aucune modification de sélection ici ; suivi consigné dans [E-126](E-126-invalidated-reuse-apparent-choice.md) (`touches` étendu à cette fiche documentaire conformément à `AGENTS.md`, sans changement de code ni de tests).
- 2026-12-27 — Deuxième avis intermédiaire d’Astra (correctif local accepté, aucun changement de code demandé) et campagne d’accessibilité isolée complémentaire sur le même build vérifié (`fc197a6f` / `1d806dcf`, FR/EN × 375/1 280 px, API simulée, sans modification du code ni des tests, preuves hors dépôt). `84` audits `axe-core` 4.11 (`72` en administration sombre réelle, `12` en audit clair forcé `data-theme="light"`, dont `36` audits couvrant des lignes repliées : `32` sombres et `4` clairs forcés) : `0` violation, `1` règle indéterminée (`color-contrast`) dans `49` audits sur `84` (`42/72` sombres, `7/12` clairs forcés ; `16/36` repliés), soit `121` occurrences de nœuds regroupées en `18` signatures distinctes (`10` sombres, `8` claires forcées), cibles et motifs archivés. Sur les `121` occurrences, le motif d’axe est systématiquement `elmPartiallyObscured` (masquage partiel par la zone défilante du dialogue), et non la translucidité. Rapprochement par calcul direct (composition alpha de toute la pile d’arrière-plans et vérification du `:hover` réel sur les en-têtes mesurant `#2b231c` en sombre et `#efe5d4` en clair forcé) : les `18` signatures dépassent `4,5:1` au repos (`5,73` à `15,56`) et au survol (`4,75` à `12,77`), sans drapeau invérifiable. Sur les indicateurs ouverts et repliés en administration sombre réelle (tous au-dessus des seuils) : badge `info` `6,64` / `5,90` survol, pastille `7,92` / `7,11` ; badge `danger` `6,00` / `5,33` survol (`5,99` en ronde 2 avec alpha arrondi à 3 décimales), pastille `7,07` / `6,34`, avis rouge `7,07` ; badge `success` `7,42` / `6,58`, pastille `9,08` / `8,15` ; badge `warning` `7,67` / `6,80`, pastille `9,44` / `8,47` ; avis atténué `7,00`. En audit clair forcé artificiel (`data-theme="light"`, hors administration sombre réelle) : badge `info` `5,79` / `4,79` survol (`5,78` en ronde 2), pastille `6,74` / `5,53` ; badge `danger` `5,73` / `4,75` survol, pastille `6,73` / `5,52`, avis rouge `6,73` ; avis atténué `6,54` ; écart réel signalé sur le badge vert `success` au survol à `4,49` (`4,49 < 4,50`, sous le seuil WCAG AA texte normal de `4,5:1`, origine préexistante sur `--color-success`/`--color-surface-2` en thème clair, antérieure à E-104 et absente de l’administration sombre réelle). Seuils inchangés et critères d’acceptation non soldés avant l’intégration, les essais sur pile isolée et la validation complète. Phase locale en `review`, prête pour signal d’intégration. Limites : Chromium 159 sur macOS uniquement, API simulée et données fictives, états `:focus-visible` non mesurés, sans vrai serveur ni lecteur d’écran physique.
