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
- 2026-12-26 — **Reproduction et isolement avant correctif** sur `8977e71c857cae5b32ac73436a4ba452e00473a6` (arbre propre), Chromium 159.0.8154.6, build de production du worktree servi sur `127.0.0.1` avec API simulée et service workers bloqués (0 requête externe ou non simulée). Matrice de 24 cas : 375 × 812 et 1280 × 720, français et anglais, nom sans espace de 80 caractères et noms courts, avec 4 erreurs de lignes + traductions illisibles ou sans erreur, états « à créer » / « trouvée » / « ambiguë » (avant et après bascule en création et ligne ignorée), étape des lignes et étape de confirmation.
  - Zone défilante avant correctif : à 375 × 812 (293 px visibles), dépassement de +430 px en anglais et +424 px en français (avec ou sans erreurs), +391 px et +412 px après bascule en création et ligne ignorée ; à 1280 × 720 (622 px visibles), +101 px en anglais et +95 px en français (+62 px et +83 px après bascule). Document, dialogue et étape de confirmation à +0 px.
  - Éléments isolés qui débordent : le nom `flex-1` des cartes catégories (jusqu’à +316,17 px), qui repousse la pastille `MatchBadge` hors vue (jusqu’à +412,47 px) ; le nom `flex-1` des cartes bouteilles (jusqu’à +316,17 px), qui repousse contenance, quantité et pastille doublon hors vue (jusqu’à +430,17 px) ; le texte d’`AmbiguousMatches` (+328 px internes) ; l’indice « Existe déjà sous… » (+375 px internes) et l’erreur de collision « Correspond à… » (+463 px internes) dans la grille 2 colonnes du champ `Name`.
- 2026-12-26 — **Correctif et comparaison après correctif** sur `31db452e224fb5a503ce688e630c338dac92b079` (arbre propre, périmètre `touches` strict, sans modifier `MatchStatus.tsx` ni `Field.tsx`).
  - `BottleImportCategoryStep.tsx` : en-tête en `flex-wrap` avec le point et le nom réunis dans un bloc `flex-auto min-w-0` (`min-w-0 wrap-anywhere` sur le nom), `wrap-anywhere` autour d’`AmbiguousMatches`, `flex-wrap` sur les boutons de choix, `min-w-0 wrap-anywhere` sur le champ `Name` et `min-w-0` sur le champ `Type`.
  - `BottleImportRowsStep.tsx` : en-tête en `flex-wrap` avec `flex-auto min-w-0 wrap-anywhere` sur le nom, `min-w-0` sur le sélecteur de catégorie et `shrink-0` sur le bouton Ignorer/Réactiver. Un premier essai en simple `flex-1 min-w-0 wrap-anywhere` sans `flex-wrap` coupait le nom court « Havana 7 » au milieu du mot (« Havan » / « a 7 ») à 375 px en anglais avec un doublon et réduisait le nom long à 14 lignes de 5 lettres ; `flex-wrap` + `flex-auto` évite les deux défauts.
  - Après correctif, sur les 24 cas (et les états interactifs + confirmation) : +0 px sur la zone défilante, le dialogue et le document ; aucune troncature ni `overflow-hidden` ; nom affiché en entier ; pastilles, contenance, boutons, champs et sélecteurs tous visibles dans leur carte et la zone défilante sans chevauchement.
  - Noms courts avant/après : 0,00 px d’écart sur toutes les cartes catégories (375 et 1280 px, FR/EN, tous statuts), sur toutes les cartes bouteilles à 1280 px et sur les cartes bouteilles sans doublon à 375 px. À 375 px avec une pastille doublon (« Havana 7 » + contenance + `×2`/`×3` + pastille doublon), la pastille passe sur une seconde ligne (+8 px de hauteur de carte, 114 → 122 px), ce qui garde « Havana 7 » et la contenance sur une ligne entière au lieu de les couper en deux lignes comme sur la base.
- 2026-12-26 — **Contrôles locaux phase 1 (Node 26.15.0, sans Docker).** `ImportBottlesWizard.test.tsx` étendu (3 tests ajoutés, 51/51). Suite frontend complète : 172/172 fichiers, 2 606/2 606 tests ; couverture 99,58 % lignes, 95,49 % branches, 98,66 % fonctions, 99,00 % instructions (couverture delta N/A : aucune nouvelle instruction exécutable sur les lignes modifiées). `tsc -b`, `eslint --max-warnings=0`, `prettier --check`, `vite build --sourcemap hidden` et `css-media-ranges.mjs` verts. Budget JS initial : 139 875 / 140 000 octets gzip (139,88 ko, +7 octets liés au changement de hachage du chunk paresseux `BottlesPage`, aucun code admin dans le chargement initial ni le précache). `node docs/plan/build.mjs --check` (354 tâches valides) et aperçu `node scripts/workflow/verify.mjs E-101 --targeted --dry-run` exécutés.
- 2026-12-26 — **Limites phase 1.** Sonde limitée à Chromium 159 headless sur macOS avec API simulée et données synthétiques (ni Safari/iOS, ni Firefox, ni écran tactile, ni lecteur d’écran, ni pile Docker). Restent pour la phase 2 : `verify.mjs --targeted`, parcours sur pile isolée, `verify.mjs --full --json`, publication de la PR et relecture indépendante. Preuves conservées hors dépôt sous `/private/var/folders/36/rh_jckwx667d1dt3g_wnf1rr0000gn/T/carta.ZZwkSs`.
