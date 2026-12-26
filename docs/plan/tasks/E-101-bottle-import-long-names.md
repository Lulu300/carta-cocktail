---
id: E-101
title: "Garder un nom sans espace dans la largeur des cartes de l’import de bouteilles"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-89]
touches: [frontend/src/components/import/BottleImportCategoryStep.tsx, frontend/src/components/import/BottleImportRowsStep.tsx, frontend/src/components/import/ImportBottlesWizard.test.tsx, docs/plan/tasks/E-121-recipe-import-ambiguous-long-names.md]
sources: []
branch: fix/E-101-bottle-import-long-names
pr: "#442"
---

## Contexte

Constat fait pendant le contrôle navigateur de [C-89](C-89-bottle-import-category-languages.md). C-89 traite les avis de l’étape « Vérifier les lignes ». Cette fiche ne traite que les cartes des catégories et des bouteilles, sous ces avis. [E-78](E-78-long-public-title.md) a traité le même sujet pour un nom de carte sur les pages publiques.

## Problème constaté

**Mesuré dans Chromium 159** sur `e7f5fecaccdca4171624ffe02610375bfbf874cc`, avec une catégorie dont le nom a 80 caractères sans espace et une bouteille qui reprend ce nom. La zone défilante de l’étape contient plus large qu’elle :

| Écran | Largeur visible | Dépassement en anglais | Dépassement en français |
| --- | --- | --- | --- |
| 375 × 812 | 293 px | 382 et 391 px | 377 et 378 px |
| 1280 × 720 | 622 px | 50 et 65 px | 52 et 64 px |

Les deux valeurs correspondent au fichier avec quatre lignes en erreur, puis au fichier sans erreur. L’avis des traductions illisibles ne dépasse pas, et le document garde la largeur de l’écran : le dépassement reste dans la fenêtre.

**Cause supposée, lue dans le code et non isolée par une mesure.** Le nom de `BottleImportCategoryStep` et celui de `BottleImportRowsStep` sont dans un élément `flex-1` qui ne peut ni rétrécir ni couper un mot. `ImportEntityRow`, pour les recettes, a `min-w-0 wrap-anywhere` à cette place.

**Non essayé.** Aucune mesure sur `develop` ni sur une version publiée : la date d’apparition n’est pas connue. L’effet pour l’utilisateur n’a pas été observé : pastille « À créer » ou contenance hors de vue, défilement au doigt.

## Ce qu'il faut faire

1. Isoler dans un navigateur les éléments qui dépassent, sur `develop` au moment de la tâche.
2. Laisser le nom se replier dans sa carte, comme dans l’import de recettes, sans le tronquer.
3. Vérifier le reste des cartes avec le même nom : champ, listes de choix et boutons.

## Critères d'acceptation

- [x] À 375 et 1280 px, en français et en anglais, un nom de 80 caractères sans espace ne fait plus dépasser la zone défilante.
- [x] Le nom est affiché en entier.
- [x] La pastille d’état, la contenance et les boutons restent visibles sans défilement horizontal.
- [x] Les cartes avec un nom court ne changent pas.

## Tests à ajouter ou adapter

Ajouter le nom long aux tests de l’assistant. jsdom ne calcule pas la mise en page : mesurer aussi la zone défilante dans un navigateur, avant et après.

## Points d'attention

- Ne pas masquer le dépassement (`overflow-hidden`) : il cacherait le contenu.
- [E-87](E-87-wizard-step-focus.md) modifie le même fichier de tests. Coordonner l’ordre des deux fiches.

## Journal

- 2026-12-23 — Créée pendant C-89 (PR #408), identifiant réservé par le coordinateur. Mesures reprises du contrôle navigateur de C-89, gardées hors dépôt. Aucune sonde propre à cette fiche.
- 2026-12-26 — **Reproduction et isolement avant correctif** sur les sources de la base `8977e71c857cae5b32ac73436a4ba452e00473a6`, Chromium 159.0.8154.6, build de production du worktree servi sur `127.0.0.1` avec API simulée et service workers bloqués (0 requête externe ou non simulée). Matrice de 28 cas : 375 × 812 et 1280 × 720, français et anglais, nom sans espace de 80 caractères, noms courts et noms à espaces (« Rhum agricole », « Havana Club 7 », « Diplomático Reserva Exclusiva »), avec 4 erreurs de lignes + traductions illisibles ou sans erreur, états « à créer » / « trouvée » / « ambiguë » (avant et après bascule en création et ligne ignorée), étape des lignes et étape de confirmation.
  - Zone défilante avant correctif : à 375 × 812 (293 px visibles), dépassement de +430 px en anglais et +424 px en français (avec ou sans erreurs), +391 px et +412 px après bascule en création et ligne ignorée ; à 1280 × 720 (622 px visibles), +101 px en anglais et +95 px en français (+62 px et +83 px après bascule). Document, dialogue et étape de confirmation à +0 px.
  - Éléments isolés qui débordent : le nom `flex-1` des cartes catégories (jusqu’à +316,17 px), qui repousse la pastille `MatchBadge` hors vue (jusqu’à +412,47 px) ; le nom `flex-1` des cartes bouteilles (jusqu’à +316,17 px), qui repousse contenance, quantité et pastille doublon hors vue (jusqu’à +430,17 px) ; le texte d’`AmbiguousMatches` (+328 px internes) ; l’indice « Existe déjà sous… » (+375 px internes) et l’erreur de collision « Correspond à… » (+463 px internes) dans la grille 2 colonnes du champ `Name`.
- 2026-12-26 — **Essais CSS et solution retenue** sur `8c0fd08ac530874a035ab1ba99b5208b76cf6b25` (arbre propre, périmètre `touches` strict, sans modifier `MatchStatus.tsx` ni `Field.tsx`).
  - Essai 1 (`flex-1 min-w-0 wrap-anywhere` sans `flex-wrap`, comme `ImportEntityRow`) : 0 px de dépassement, mais à 375 px en anglais avec doublon, le nom court « Havana 7 » se casse au milieu du mot (« Havan » / « a 7 ») et le nom de 80 caractères se réduit à 14 lignes de 5 lettres (280 px de haut). Écarté.
  - Essai 2 (`flex-wrap` + `flex-auto min-w-0 wrap-anywhere`, commit `31db452e`) : 0 px de dépassement et 3 lignes lisibles pour 80 caractères, mais `flex-basis: auto` (largeur `max-content`) déplace la pastille doublon à la ligne en français comme en anglais à 375 px (`114 → 122 px`) et décale aussi les noms à espaces courts. Affiné.
  - Essai 3 / solution intermédiaire (`8c0fd08a`, remplacée ensuite par `09519c86`) : `flex-wrap` + `grow basis-[min-content] max-w-full` + `wrap-break-word` sur l’en-tête (`BottleImportRowsStep.tsx` directement sur le nom ; `BottleImportCategoryStep.tsx` sur le bloc point + nom, avec `min-w-0 wrap-break-word` sur le nom), `wrap-anywhere` autour d’`AmbiguousMatches`, `flex-wrap` sur les boutons de choix, `min-w-0 wrap-anywhere` sur `Field` `Name`, `min-w-0` sur `Field` `Type` et le sélecteur de catégorie, `shrink-0` sur Ignorer/Réactiver. `flex-basis: min-content` est pris en charge dès Safari 16.0, Chrome 94 et Firefox 66 ; `overflow-wrap: break-word` préserve la largeur `min-content` des mots courts tout en coupant un mot plus large que sa carte.
- 2026-12-26 — **Comparaison avant/après de l’essai intermédiaire (`8c0fd08a`, arbre propre, 28 cas).**
  - Noms de 80 caractères : +0 px sur la zone défilante, le dialogue, le document et la confirmation dans tous les cas ; 3 lignes lisibles à 375 px et 1 à 2 lignes à 1280 px ; aucune troncature ni `overflow-hidden` ; pastilles, contenance, boutons, champs et sélecteurs tous visibles dans leur carte sans chevauchement (0 anomalie de contrôle).
  - Noms courts et noms à espaces : 0,00 px d’écart sur toutes les cartes catégories (375 et 1280 px, FR/EN, dont « Rhum agricole » avec « Plusieurs correspondances »), sur toutes les cartes bouteilles à 1280 px, sur les cartes bouteilles sans doublon à 375 px (dont « Diplomático Reserva Exclusiva ») et sur toutes les cartes bouteilles françaises à 375 px y compris avec doublon (« Havana 7 » et « Havana Club 7 », 114 px exact).
  - **Écart constaté sur `8c0fd08a` (résolu ensuite dans `09519c86`)** : dès que la somme `min-content` du nom + `max-content` des indicateurs + espacements dépassait 263 px (à 375 × 812 en anglais avec « Havana 7 » + `700 ml` + `×2` + `1 existing duplicate`, soit 268,08 px, mais aussi en français au-delà d’un mot de ~50,8 px ou sur une catégorie ambiguë au-delà de ~64,3 px), `flex-wrap` envoyait la pastille en ligne 2 (`114 → 122 px`).
- 2026-12-26 — **Contrôles locaux sur l’essai intermédiaire (`8c0fd08a`, Node 26.15.0, sans Docker).** Suite frontend complète : 172/172 fichiers, 2 606/2 606 tests ; couverture 99,58 % lignes, 95,49 % branches, 98,66 % fonctions, 99,00 % instructions (couverture delta N/A : aucune nouvelle instruction exécutable sur les lignes modifiées). `prettier --check`, `tsc -b`, `eslint --max-warnings=0`, `vite build --sourcemap hidden`, `css-media-ranges.mjs` et `node docs/plan/build.mjs --check` (354 tâches valides) verts ; aperçu `node scripts/workflow/verify.mjs E-101 --targeted --dry-run` consulté. Budget JS initial : 139 872 / 140 000 octets gzip (139,87 ko).
- 2026-12-26 — **Solution retenue après relecture intermédiaire** (`09519c86affb5c6b7a44aead8ce14b2ca3a8dd21`, arbre propre, périmètre `touches` strict, sans toucher `MatchStatus.tsx` ni l’import de recettes).
  - Regroupement des indicateurs (`BottleImportRowsStep.tsx`) et de `MatchBadge` (`BottleImportCategoryStep.tsx`) dans un conteneur `flex items-center grow-9999 basis-[min-content] max-w-fit` : `basis-[min-content]` compare `min-content` contre `min-content` avant tout retour à la ligne ; le groupe interne sans `flex-wrap` conserve le rétrécissement natif des indicateurs ; `grow-9999` donne la priorité de croissance aux indicateurs jusqu’à leur largeur naturelle (`max-w-fit`) avant de laisser le reste au nom. Un essai exploratoire avec `max-w-max` (`max-width: max-content`, mesures non conservées) donnait 0 écart sur Chromium et Firefox mais bloquait la croissance du groupe à `min-content` dans WebKit 27.2 ; `max-w-fit` (`max-width: fit-content`, pris en charge dès Safari 11, Chrome 46 et Firefox 94) contourne ce comportement WebKit et fait l’objet des mesures archivées ci-dessous.
  - Classes sans effet mesuré retirées après vérification sur les trois moteurs : `min-w-0` sur les deux `Field` et sur le sélecteur de catégorie (`204,45 px` identiques sur les trois moteurs), et `shrink-0` sur Ignorer/Réactiver.
  - **Témoin fidèle avant/après sur trois moteurs** : base `8977e71c857cae5b32ac73436a4ba452e00473a6` (arbre propre, `HEAD` détachée temporaire) contre `09519c86affb5c6b7a44aead8ce14b2ca3a8dd21` (arbre propre), 32 cas par moteur (les 28 cas précédents + « Diplomático Reserva Exclusiva » et « Havana 7 » avec `1000 ml`, `×10` et 2 doublons, et catégories ambiguës « Distillerie » à 62,02 px, sous le seuil de 64,33 px, et « SingleMaltTourbe » à 117,61 px, qui éprouve le seuil à 220 px avant et après avec pastille sur 2 lignes), 0 requête externe ou non simulée :
    - Chromium 159.0.8154.6 : `controlIssues = 0`, `shortDiffs = 0` ; +0 px sur les 32 cas, 3 lignes lisibles à 375 px pour les noms de 80 caractères, 114 px exact pour « Havana 7 » avec doublon.
    - Firefox 159.0 : `controlIssues = 0`, `shortDiffs = 0` ; +0 px sur les 32 cas, 114 px exact pour « Havana 7 » avec doublon.
    - WebKit 27.2 : `controlIssues = 0`, `shortDiffs = 0` ; +0 px sur les 32 cas, 104 px exact avant et après pour « Havana 7 » avec doublon.
  - **Tests et contrôles locaux (`09519c86`, Node 26.15.0, sans Docker).** Dans `ImportBottlesWizard.test.tsx`, les assertions négatives `.not.toHaveClass('overflow-hidden')` et `.not.toHaveClass('truncate')` sont séparées, la présence des classes de repli (`wrap-break-word`, `wrap-anywhere`) est contrôlée (elle ne protégeait pas encore le groupe d’indicateurs, point complété ci-dessous) et le scénario EN/FR est factorisé avec `it.each`. Suite frontend complète : 172/172 fichiers, 2 606/2 606 tests ; couverture 99,58 % lignes, 95,49 % branches, 98,66 % fonctions, 99,00 % instructions (couverture delta N/A : aucune nouvelle instruction exécutable sur les lignes modifiées). Contrôles exécutés verts : `prettier --check`, `tsc -b`, `eslint --max-warnings=0`, `vite build --sourcemap hidden`, `css-media-ranges.mjs` et `node docs/plan/build.mjs --check` (354 tâches valides). Aperçu non exécuté : `node scripts/workflow/verify.mjs E-101 --targeted --dry-run`. Budget JS initial mesuré après correctif : 139 868 / 140 000 octets gzip (139,87 ko, aucun code admin dans le chargement initial ni le précache ; `build-base.log` n’inclut pas le total de la base).
- 2026-12-26 — **Suite locale après deuxième avis intermédiaire.**
  - Intégration d’`origin/develop` (`61505cffb758af817d5b040098c9b269ecd5ed11`, commit de fusion `3481248b`) sans réécriture : `git diff 8977e71c..61505cff -- frontend/` est vide, le frontend de la base ne change pas.
  - Commentaire en anglais ajouté dans `BottleImportCategoryStep.tsx` et `BottleImportRowsStep.tsx` sur le choix de `max-w-fit` (observation WebKit 27.2 face à `max-w-max`), sans modifier aucune classe ni aucun balisage de `09519c86` (rendu identique).
  - `ImportBottlesWizard.test.tsx` (test `it.each` EN/FR) : vérification que les trois indicateurs de bouteille partagent un conteneur distinct du nom et que ce groupe comme celui de `MatchBadge` portent `basis-[min-content]` et `max-w-fit` (sans figer le balisage ni la valeur du facteur de croissance). Vérifié par deux sabotages locaux (séparation des indicateurs de bouteille, puis remplacement de `max-w-fit` par `max-w-max`) : chaque sabotage fait échouer les deux cas EN/FR (`2 failed | 49 passed`), et la suite repasse à `51/51` sur le code rétabli.
  - Extension de `touches` : création de la fiche de diagnostic distincte [E-121](E-121-recipe-import-ambiguous-long-names.md) pour l’hypothèse lue dans le code sur `AmbiguousMatches` et `ImportCreateFields` dans l’import de recettes (aucun code de l’import de recettes modifié).
  - **Limites phase 1.** Mesures faites en mode headless sur macOS avec API simulée et données synthétiques : captures d’écran produites pour Chromium uniquement (Firefox et WebKit ont des mesures DOM numériques seules) ; étape de confirmation mesurée sur 16 cas sur 32 par moteur (les cas non bloquants, sur document et dialogue uniquement) ; Playwright WebKit 27.2 ne remplace ni Safari 16.0 ni le WebKit système macOS ; pas de test sur appareil tactile réel, ni lecteur d’écran, ni pile Docker. Preuves, scripts de comparaison, témoins de sabotage, captures Chromium et journaux conservés hors dépôt.
- 2026-12-26 — **Phase 2 ciblée et pile isolée** sur [PR #442](https://github.com/Lulu300/carta-cocktail/pull/442).
  - `node scripts/workflow/verify.mjs E-101 --targeted --json --frontend-workers 3` réussi sur `6f886eac71645c395d4e1332393d62ccf34b7eca`, base `61505cffb758af817d5b040098c9b269ecd5ed11` (`status: passed`, `complete: false`, `dirty: false`, `outside: []`, 23/23 commandes, 172/172 fichiers et 2 606/2 606 tests frontend, Smoke et 4 profils Playwright isolés) : `chromium-main` 26 tests (`320 / 600`, `280` libres), `chromium-menus` 10 tests (`186` répondues + `2` sans réponse = `188 / 600`, `412` libres), `chromium-public` 22 tests (`344 / 600`, `256` libres), `mobile` 22 tests (`346 / 600`, `254` libres), aucun HTTP 429.
  - Contrôle court avec le vrai backend sur pile isolée jetable (`375 × 812`, Chromium 159.0.8154.6, données synthétiques avec nom de 80 caractères sans espace et doublon `Havana 7`, exécuté sur le code de `6f886eac`, sans SHA enregistré dans le JSON) : confirmation réelle des 4 bouteilles en anglais uniquement, suivie de l’aperçu en français qui retrouve les doublons issus de cet import (`2 doublons existants` pour le nom de 80 caractères, `3 doublons existants` pour `Havana 7` et catégorie « Trouvée »). Mesures JSON : +0 px sur document, dialogue et zone défilante ; carte `Havana 7` à 114 px en EN et FR ; pastilles, contenance, sélecteur et bouton dans le bord droit. Limite des captures de cet essai : elles montrent le haut de la liste, pas la fin de la carte `Havana 7` ni l’écran de confirmation ; seules les mesures JSON établissent la hauteur de la seconde carte. Pile démontée et inventaire Docker vide.
- 2026-12-26 — **Retour local après relecture intermédiaire de la PR #442** (statut `review`, hors Docker et sans exécution navigateur).
  - `ImportBottlesWizard.test.tsx` : suppression de l’assertion redondante sur le parent du badge catégorie ; ajout d’une vérification du facteur de croissance prioritaire (`grow-*` numérique strictement supérieur à 1, sans figer `9999`) sur les deux groupes d’indicateurs, validée par deux sabotages locaux (retrait de `grow-9999` côté catégorie puis côté bouteille, chacun faisant échouer EN et FR) et passage 51/51 sur le code inchangé.
  - `E-121` complétée pour indiquer que `E-103` touche aussi `ImportEntityRow.test.tsx`.
  - Sonde finale préparée hors dépôt (non exécutée ici) pour confirmer 4 bouteilles dans chaque langue, comparer l’état persistant avant/après, enregistrer les SHA exacts et la propreté, et capturer les cartes après défilement et l’écran de confirmation.
  - Restent sur signal : intégration au-dessus de D-74, essai sur pile isolée avec cette sonde, `verify.mjs E-101 --full --json`, mise à jour de la PR #442, clôture et relecture finale.
- 2026-12-26 — **Intégration finale sur `f7149b56`, sonde EN/FR sur pile isolée, ciblé renouvelé et clôture** sur [PR #442](https://github.com/Lulu300/carta-cocktail/pull/442).
  - Fusion sans réécriture d’`origin/develop` (`f7149b5652105754fb431721c39e9290f71ea1a6`, qui inclut C-109 et D-74) sur `9317697b` → commit d’intégration `25a33abaa79ef4daeca7173f5935db6014ac0c18`. Aucun fichier `frontend/` n’a changé sur `develop` entre `8977e71c` et `f7149b56`, et les deux composants modifiés gardent un rendu identique aux preuves sur `09519c86` (seul ajout : commentaire anglais sur `max-w-fit` et l’observation exploratoire WebKit 27.2). Rappel des limites : Safari 16.0 n’a pas été testé, les mesures WebKit portent sur Playwright WebKit 27.2, l’essai exploratoire avec `max-w-max` n’a pas conservé de mesures et aucun comportement non mesuré n’est garanti.
  - Sonde finale distincte du contrôle court de phase 2, exécutée sur pile isolée jetable (`25a33abaa79ef4daeca7173f5935db6014ac0c18`, base `f7149b5652105754fb431721c39e9290f71ea1a6`, `dirty: false`, Chromium 159.0.8154.6, `375 × 812`, données synthétiques avec un nom de 80 caractères sans espace distinct par langue et le doublon `Havana 7`) : 0 anomalie (`issues: []`), +0 px sur document, dialogue et zone défilante (`293 / 293 px` à la résolution, `341 / 341 px` à la confirmation), carte `Havana 7` à 114 px exact en anglais et en français (confirmé par les mesures et par les captures après défilement couvrant chaque carte en entier, le résumé et l’écran de succès). Confirmation réelle de 4 bouteilles en anglais puis de 4 bouteilles en français, avec contrôle avant/après de `/api/categories` et `/api/bottles` : `1 → 2` catégories et `1 → 5` bouteilles en anglais (`+1` catégorie, `+4` bouteilles), puis `2 → 3` catégories et `5 → 9` bouteilles en français (`+1` catégorie, `+4` bouteilles). Pile jetable démontée sans ressource résiduelle.
  - `node scripts/workflow/verify.mjs E-101 --targeted --json --frontend-workers 3` renouvelé sous garde sur `25a33abaa79ef4daeca7173f5935db6014ac0c18` (`status: passed`, `complete: false`, `dirty: false`, `outside: []`, 23/23 commandes, 172/172 fichiers et 2 606/2 606 tests frontend, Smoke et 4 profils Playwright isolés, 0 HTTP 429) : `chromium-main` 26 tests (`320` répondues + `0` sans réponse = `320 / 600`, `280` libres), `chromium-menus` 10 tests (`187` répondues + `1` sans réponse = `188 / 600`, `412` libres), `chromium-public` 22 tests (`345` répondues + `0` sans réponse = `345 / 600`, `255` libres), `mobile` 22 tests (`349` répondues + `0` sans réponse = `349 / 600`, `251` libres). Inventaire Docker vide après démontage.
  - Ce dernier commit clôture la fiche `E-101` (`status: done`) sans modifier le code ; `verify.mjs E-101 --full --json --frontend-workers 4` et la CI de la PR #442 portent sur ce commit final et leurs résultats sont consignés dans la PR.
