---
id: E-101
title: "Garder un nom sans espace dans la largeur des cartes de l’import de bouteilles"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-89]
touches: [frontend/src/components/import/BottleImportCategoryStep.tsx, frontend/src/components/import/BottleImportRowsStep.tsx, frontend/src/components/import/ImportBottlesWizard.test.tsx]
sources: []
branch:
pr:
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

- [ ] À 375 et 1280 px, en français et en anglais, un nom de 80 caractères sans espace ne fait plus dépasser la zone défilante.
- [ ] Le nom est affiché en entier.
- [ ] La pastille d’état, la contenance et les boutons restent visibles sans défilement horizontal.
- [ ] Les cartes avec un nom court ne changent pas.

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
  - Solution retenue (`8c0fd08a`) : `flex-wrap` + `grow basis-[min-content] max-w-full` + `wrap-break-word` sur l’en-tête (`BottleImportRowsStep.tsx` directement sur le nom ; `BottleImportCategoryStep.tsx` sur le bloc point + nom, avec `min-w-0 wrap-break-word` sur le nom), `wrap-anywhere` autour d’`AmbiguousMatches`, `flex-wrap` sur les boutons de choix, `min-w-0 wrap-anywhere` sur `Field` `Name`, `min-w-0` sur `Field` `Type` et le sélecteur de catégorie, `shrink-0` sur Ignorer/Réactiver. `flex-basis: min-content` est pris en charge dès Safari 16.0, Chrome 94 et Firefox 66 ; `overflow-wrap: break-word` préserve la largeur `min-content` des mots courts tout en coupant un mot plus large que sa carte.
- 2026-12-26 — **Comparaison avant/après (`8c0fd08a`, arbre propre, 28 cas).**
  - Noms de 80 caractères : +0 px sur la zone défilante, le dialogue, le document et la confirmation dans tous les cas ; 3 lignes lisibles à 375 px et 1 à 2 lignes à 1280 px ; aucune troncature ni `overflow-hidden` ; pastilles, contenance, boutons, champs et sélecteurs tous visibles dans leur carte sans chevauchement (0 anomalie de contrôle).
  - Noms courts et noms à espaces : 0,00 px d’écart sur toutes les cartes catégories (375 et 1280 px, FR/EN, dont « Rhum agricole » avec « Plusieurs correspondances »), sur toutes les cartes bouteilles à 1280 px, sur les cartes bouteilles sans doublon à 375 px (dont « Diplomático Reserva Exclusiva ») et sur toutes les cartes bouteilles françaises à 375 px y compris avec doublon (« Havana 7 » et « Havana Club 7 », 114 px exact).
  - **Arbitrage résiduel à 375 × 812 en anglais avec doublon** (« Havana 7 » ou « Havana Club 7 » + `700 ml`/`750 ml` + `×2`/`×3` + `1 existing duplicate`) : la somme `min-content` du nom (50,44 px) + `max-content` des trois indicateurs + 24 px d’espacements vaut 268,08 px pour 263 px disponibles (+5,08 px). En CSS Flexbox (§9.3), `flex-wrap` coupe la ligne sur les tailles hypothétiques avant `flex-shrink` : la pastille `1 existing duplicate` passe seule en ligne 2 (`114 → 122 px`, +8 px) tandis que « Havana 7 », « 700 ml » et « ×2 » restent entiers sur la ligne 1, là où la base écrasait « 700 ml » et « 1 existing duplicate » sur deux lignes. Sans `flex-wrap`, aucun CSS intrinsèque ne garde 114 px sans casser « Havana » au milieu du mot ni réduire le nom de 80 caractères à 14 lignes.
- 2026-12-26 — **Contrôles locaux phase 1 (`8c0fd08a`, Node 26.15.0, sans Docker).** Tests d’`ImportBottlesWizard.test.tsx` recentrés sur le comportement (nom entier, contrôles interactifs, confirmation, EN/FR, sans couplage aux classes flex). Suite frontend complète : 172/172 fichiers, 2 606/2 606 tests ; couverture 99,58 % lignes, 95,49 % branches, 98,66 % fonctions, 99,00 % instructions (couverture delta N/A : aucune nouvelle instruction exécutable sur les lignes modifiées). `prettier --check`, `tsc -b`, `eslint --max-warnings=0`, `vite build --sourcemap hidden` et `css-media-ranges.mjs` verts. Budget JS initial : 139 872 / 140 000 octets gzip (139,87 ko, +4 octets liés au hachage du chunk paresseux `BottlesPage`, aucun code admin dans le chargement initial ni le précache). `node docs/plan/build.mjs --check` (354 tâches valides) et aperçu `node scripts/workflow/verify.mjs E-101 --targeted --dry-run` exécutés.
- 2026-12-26 — **Traitement de la relecture intermédiaire** (`09519c86affb5c6b7a44aead8ce14b2ca3a8dd21`, arbre propre, périmètre `touches` strict, sans toucher `MatchStatus.tsx` ni l’import de recettes).
  - La passe précédente (`8c0fd08a`) gardait un écart sur les cartes courtes dont la somme `min-content` du nom + `max-content` des indicateurs dépassait 263 px (notamment « Havana 7 » + `700 ml` + `×2` + `1 existing duplicate` à 375 px en anglais, 114 → 122 px, mais aussi tout nom français au mot le plus long supérieur à ~50,8 px avec quantité et doublon, ou toute catégorie ambiguë au mot supérieur à ~64,3 px avec « Plusieurs correspondances »).
  - Regroupement des indicateurs (`BottleImportRowsStep.tsx`) et de `MatchBadge` (`BottleImportCategoryStep.tsx`) dans un conteneur `flex items-center grow-9999 basis-[min-content] max-w-fit` : `basis-[min-content]` compare `min-content` contre `min-content` avant tout retour à la ligne ; le groupe interne sans `flex-wrap` conserve le rétrécissement natif des indicateurs ; `grow-9999` donne la priorité de croissance aux indicateurs jusqu’à leur largeur naturelle (`max-w-fit`) avant de laisser le reste au nom. Un premier essai avec `max-w-max` (`max-width: max-content`) donnait 0 écart sur Chromium et Firefox mais bloquait la croissance du groupe à `min-content` dans WebKit 27.2 (522 écarts sur les cas courts) ; `max-w-fit` (`max-width: fit-content`, pris en charge dès Safari 11, Chrome 46 et Firefox 94) règle ce bug WebKit.
  - Classes sans effet mesuré retirées après vérification sur les trois moteurs : `min-w-0` sur les deux `Field` et sur le sélecteur de catégorie (`204,45 px` identiques sur les trois moteurs), et `shrink-0` sur Ignorer/Réactiver.
  - **Témoin fidèle avant/après sur trois moteurs** : base `8977e71c857cae5b32ac73436a4ba452e00473a6` (arbre propre, `HEAD` détachée temporaire) contre `09519c86affb5c6b7a44aead8ce14b2ca3a8dd21` (arbre propre), 32 cas par moteur (les 28 cas précédents + « Diplomático Reserva Exclusiva » et « Havana 7 » avec `1000 ml`, `×10` et 2 doublons, et catégories ambiguës « Distillerie » et « SingleMaltTourbe »), 0 requête externe ou non simulée :
    - Chromium 159.0.8154.6 : `controlIssues = 0`, `shortDiffs = 0` ; +0 px sur les 32 cas, 3 lignes lisibles à 375 px pour les noms de 80 caractères, 114 px exact pour « Havana 7 » avec doublon.
    - Firefox 159.0 : `controlIssues = 0`, `shortDiffs = 0` ; +0 px sur les 32 cas.
    - WebKit 27.2 : `controlIssues = 0`, `shortDiffs = 0` ; +0 px sur les 32 cas.
  - **Tests et contrôles locaux (`09519c86`, Node 26.15.0, sans Docker).** Dans `ImportBottlesWizard.test.tsx`, les assertions négatives `.not.toHaveClass('overflow-hidden')` et `.not.toHaveClass('truncate')` sont séparées, la présence des classes de repli (`wrap-break-word`, `wrap-anywhere`) est contrôlée pour échouer sans le correctif, et le scénario EN/FR est factorisé avec `it.each`. Suite frontend complète : 172/172 fichiers, 2 606/2 606 tests ; couverture 99,58 % lignes, 95,49 % branches, 98,66 % fonctions, 99,00 % instructions (couverture delta N/A : aucune nouvelle instruction exécutable sur les lignes modifiées). `prettier --check`, `tsc -b`, `eslint --max-warnings=0`, `vite build --sourcemap hidden`, `css-media-ranges.mjs`, `node docs/plan/build.mjs --check` (354 tâches valides) et `node scripts/workflow/verify.mjs E-101 --targeted --dry-run` verts. Budget JS initial inchangé : 139 868 / 140 000 octets gzip (139,87 ko, +0 octet, aucun code admin dans le chargement initial ni le précache).
  - **Limites phase 1.** Mesures faites en mode headless sur macOS avec API simulée et données synthétiques (Playwright WebKit 27.2 ne remplace pas Safari 16.0 ni le WebKit système macOS, pas de test sur appareil tactile réel, pas de lecteur d’écran, pas de pile Docker). Preuves, scripts de comparaison, captures avant/après et journaux conservés hors dépôt. Restent pour la phase 2 : intégration éventuelle de la base, `verify.mjs --targeted`, parcours sur pile isolée, `verify.mjs --full --json`, publication de la PR, clôture et relecture finale.
