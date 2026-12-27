---
id: E-122
title: "Vérifier l’affichage des noms longs sur la page Bouteilles à 375 px"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: []
touches: [frontend/src/components/admin/bottles/BottleGroupRow.tsx, frontend/src/components/admin/bottles/BottleRow.tsx, frontend/src/components/admin/bottles/BottleHistoryTable.tsx, frontend/src/components/admin/DataTable.tsx, frontend/src/pages/admin/BottlesPage.test.tsx]
sources: []
branch: fix/E-122-bottle-list-long-names-phone
pr: "#449"
---

## Contexte

Relevé pendant la relecture d’[E-101](E-101-bottle-import-long-names.md), qui ne traite que l’assistant d’import.

La page Bouteilles affiche un tableau. Depuis [E-29](E-29-admin-layout-horizontal-scroll.md), un tableau trop large défile dans son cadre au lieu d’élargir la page.

## Problème constaté

**Constat à confirmer.** Sur une capture en français à 375 × 812, prise après un import, le nom sans espace d’un groupe s’arrête au bord droit du tableau. La fenêtre d’import couvre une partie de l’écran, et le tableau n’a été ni mesuré ni fait défiler.

La capture ne dit donc pas si la fin du nom est perdue ou s’il suffit de faire défiler le tableau. Dans le code, rien ne permet à un nom sans espace de passer à la ligne, dans `BottleGroupRow.tsx` comme dans `BottleRow.tsx`.

**Non essayé.** L’anglais, une bouteille isolée, une bouteille sous son groupe ouvert, l’historique et un nom long avec des espaces.

## Ce qu'il faut faire

1. Mesurer dans un navigateur, sur `develop` au moment de la tâche : largeur du nom, du cadre et de la page, puis position après défilement.
2. Trancher entre deux cas. Un texte qu’aucun défilement ne montre est un défaut à corriger. Un nom entier après défilement est le comportement voulu par E-29 : évaluer alors la gêne, car le nombre, les autres colonnes et les boutons sont repoussés d’autant.
3. Si une correction se justifie, laisser le nom passer à la ligne sans le tronquer. Sinon, consigner les mesures et classer la fiche (`dropped`).

## Critères d'acceptation

- [x] Le constat est confirmé ou écarté par des mesures à 375 px, en français et en anglais, pour un nom de 80 caractères sans espace et un nom long avec espaces, sur un groupe, une bouteille isolée, une bouteille d’un groupe ouvert et l’historique.
- [x] En cas de correction, chaque nom se lit en entier sans faire défiler le tableau pour lui seul, et la page ne défile pas horizontalement.
- [x] Les noms courts gardent leur mise en page à 375 et 1280 px.

## Tests à ajouter ou adapter

Mesures avant et après dans un navigateur, jsdom ne calculant pas la mise en page. En cas de correction, un cas de nom long dans `BottlesPage.test.tsx`.

## Points d'attention

- Ne rien modifier sur la seule capture. Commencer par la mesure.
- `DataTable.tsx` sert aux autres listes de l’administration. Préférer un changement limité aux lignes de bouteilles.
- [E-118](E-118-bottle-strength-groups.md) modifie aussi `BottleRow.tsx` et `BottleGroupRow.tsx`. Ne pas les traiter en parallèle.
- [E-96](E-96-menu-names-cut.md) traite les noms coupés du menu public, dans d’autres composants.

## Journal

- 2026-12-26 — Fiche de diagnostic créée depuis la branche de [C-105](C-105-filtered-bottle-export.md), à partir d’une capture relevée pendant la relecture d’E-101 et de la lecture du code. Aucune mesure ni correction. Le contrôle de C-105 à 375 px pourra dire séparément si le défaut est réel.
- 2026-12-26 — Premières mesures, prises pendant les essais de C-105 sur `5c25f39f` (base `1a7df2ee`), Chromium 159, 375 × 812, français et anglais. Le cadre du tableau montre 325 px et la page ne déborde jamais.
  - **80 caractères sans espace.** Le nom occupe 720 px sur une ligne, pour un groupe, une bouteille du groupe ouvert, une bouteille isolée et l'historique. Le défilement en montre la fin, mais jamais le nom entier à la fois. Le tableau passe de 1010 à 1656 px en français, de 971 à 1619 en anglais, et l'historique d'environ 610 à 1239. Les autres colonnes et les boutons reculent d'autant.
  - **80 caractères avec espaces.** Le nom se lit en entier sans défilement, sur 10 lignes pour un groupe ou l'historique, 7 pour une bouteille du groupe et 5 pour une bouteille isolée. La largeur du tableau ne change pas.
  - Aucun texte n'est donc perdu. Restent à évaluer la gêne d'un nom sans espace, puis à mesurer Firefox et WebKit. La fiche reste à faire.
- 2026-12-27 — **Phase 1 locale : mesures sur la base `69c3ee69d6861eeeb2a3373abb6387b95ea34966`** (arbre propre, empreinte du build figé `a43325ecffb120be9ff986319d528983b6b4da9fe2c67b89884127b8736698d1`, Node `26.15.0`, serveur local du worktree sur port de boucle exclusif, API simulée et service workers bloqués, 0 requête externe ou non simulée, 0 erreur console). Matrice de 84 combinaisons (3 moteurs × 2 langues × 2 tailles × 7 scénarios, soit 252 relevés de table par version) : `375 × 812` et `1280 × 720`, français et anglais, Chromium `159.0.8154.6`, Firefox `159.0` et WebKit `27.2`, 7 scénarios (contrôles courts, contrôles moyens avec mots simples longs, nom de 80 caractères sans espace ou avec espaces sur groupe fermé/ouvert, enfant indenté, bouteille isolée, historique et mixte).
  - **Gêne confirmée sur les trois moteurs (sans perte de texte démontrée).** Le document ne déborde jamais (`0 px`) et la barre latérale reste à `256 px` à `1280 × 720`. À `375 × 812` (cadre visible `325 px`), un nom de 80 caractères sans espace tient dans sa cellule sur une ligne de `649,63` à `681,52 px` : au départ (`scrollLeft = 0`), le début est visible, la pastille `×2` sort du cadre et la fin dépasse à droite de `364,63–364,77 px` (groupe), `387,41–388,77 px` (enfant), `372,26–372,52 px` (isolée) et `359,78–360 px` (historique). Après déplacement commun de la table vers la fin du nom le plus large (`ceil(max + 16)`), les 84 occurrences sans espace à `375 px` ont toutes leur fin dans le cadre, mais leur début passe hors cadre à gauche de `341–365 px` (groupe), `341–341,23 px` (enfant), `373–389 px` (isolée) et `360 px` (historique) : le défilement continu permettait de parcourir tout le nom, sans jamais le lire d’un seul tenant dans les `325 px`. Sur la base à `375` et `1280 px`, le tableau actif atteint `1 576 px` FR / `1 537 px` EN en scénario groupe ou mixte, `1 544–1 545 px` FR / `1 505 px` EN pour l’isolée seule (contre `985` / `946 px` à `375 px` et `985` / `974 px` à `1280 px` en contrôle court), et l’historique long atteint `1 177–1 178 px` FR / `1 173–1 174 px` EN (contre `605` / `597 px` à `375 px` et `974 px` sans défilement à `1280 px` sur noms courts).
  - **Défaut complémentaire relevé sur les groupes.** Sur un nom long avec espaces, le chevron d’ouverture (`svg.w-4.h-4`) dans `BottleGroupRow.tsx` manquait de `shrink-0` et s’écrasait à `2,42–2,67 px` à l’état fermé stable sur les trois moteurs à `375` comme à `1280 px` (jusqu’à `3,25 px` ponctuellement à l’ouverture dans Firefox à `1280 px` FR pendant la transition de rotation).
- 2026-12-27 — **Correction ciblée et comparaison avant/après sur `45777a73f3c1014f55aeee42263380fc5a0ead05`** (arbre propre, empreinte du build figé `9323f23eb275de7ed28ee56380949f9499f1bf9a4efe3b4b198577254d2a0251`, périmètre limité aux trois fichiers de lignes de bouteilles et à `BottlesPage.test.tsx`, sans modifier `DataTable.tsx`, `index.css`, E-100 ni E-118).
  - `BottleGroupRow.tsx` : `max-w-64` sur le bouton bascule (plafond interne `16 rem` / `256 px`, soit `288 px` avec `px-4`), `shrink-0` sur le chevron et la pastille `×N`, `min-w-0 wrap-break-word` sur le `<span>` du nom.
  - `BottleRow.tsx` : enveloppe interne `wrap-break-word` plafonnée à `max-w-64` (isolée) ou `max-w-58` (enfant indenté, `14,5 rem` / `232 px` avec `pl-10 pr-4`, soit `288 px` hors étirement éventuel du tableau).
  - `BottleHistoryTable.tsx` : enveloppe interne `max-w-64 sm:max-w-md wrap-break-word` (`256 px` sur téléphone, `448 px` dès `sm` hors marges internes ; à `1280 × 720` EN, la cellule `<td>` atteint `482,50–482,52 px` tout en gardant la table à `974 px` sans défilement).
  - **Résultats navigateur (84 combinaisons / 252 relevés sur Chromium, Firefox, WebKit).** À `scrollLeft = 0`, les 672 rectangles de texte (dont 252 noms longs) et les 192 boutons de groupe avec pastille `×2` tiennent dans leur cadre et leur première cellule sans chevauchement mesuré ; aucun `text-overflow: ellipsis` ni `overflow-x: hidden|clip` sur le parent immédiat ou la cellule `<td>` (les cartes conservent leur `overflow-hidden` extérieur ; la sonde ne vérifie ni chaque ancêtre ni le masquage vertical). Aucun débordement du document (`0 px`), barre latérale à `256 px` à `1280 px`. Sur les 216 observations de contrôle court ou moyen (`short-only` et `medium-control` : `Absolut`, `Hendricks`, `Diplomático Reserva Exclusiva`, `Tanqueray ×2`, `Diplomático ×2`, `Châteauneuf-du-Pape`, `Finished rum`, `Glenfiddich 15`), `0,00 px` d’écart sur rectangles de noms, hauteurs, cellules et actions ; dans les scénarios mixtes, les noms courts gardent leur nombre de lignes, leur position verticale suivant les lignes précédentes. Entre l’état fermé puis ouvert (sans refermeture ni mesure de la position spontanée après clic, la sonde remettant `scrollLeft` à `0`), la largeur de table et l’origine de la deuxième colonne restent inchangées dans les 84 paires. À `375 × 812`, chaque nom de 80 caractères sans espace se lit d’un seul tenant sans défilement (groupe 4 lignes `~190 px` avec chevron `16 px` et pastille `×2` visibles, enfant 3 lignes `~228 px`, isolée 3 lignes `~255 px`, historique 3 lignes `~249 px`), l’actif revient à `1 119 px` FR / `1 080 px` EN et l’historique à `765 px` FR / `761 px` EN. Les 480 occurrences d’actions mobiles restent hors du cadre initial (E-29) ; au défilement maximal, les 960 occurrences toutes tailles confondues tiennent horizontalement (`44 × 44 px`, espacées de `4 px` ; contrôle géométrique seul, sans mesure du Tab, du toucher/clic ni de la visibilité verticale simultanée). À `1280 × 720`, l’actif sans espace garde `145` / `106 px` de défilement interne FR/EN (le contrôle court FR avait déjà `11 px`) et l’historique revient à `974 / 974 px` avec actions visibles horizontalement dès le départ. Sur le nom long avec espaces, les largeurs de tables restent identiques, les comptes de lignes à `375 px` restent à 9, 7, 7 et 8, le chevron retrouve `16 px` à l’état fermé stable sur les trois moteurs (jusqu’à `16,80 px` ponctuellement à l’ouverture dans Firefox pendant la rotation), et le groupe EN à `1280 px` passe de 8 à 9 lignes (`+24 px`) en contrepartie du chevron restauré.
  - **Tests et contrôles locaux (Node `26.15.0`, sans Docker).** Cas EN/FR ajouté dans `BottlesPage.test.tsx` (nom de 80 caractères sans espace sur groupe, enfant ouvert, bouteille isolée et historique). Suite frontend complète : `173/173` fichiers, `2 634/2 634` tests ; couverture `99,58 %` lignes, `95,51 %` branches, `98,67 %` fonctions, `99,00 %` instructions ; couverture delta `N/A` (aucune instruction exécutable ne commence sur une ligne modifiée). `prettier --check`, `tsc -b`, `eslint --max-warnings=0`, `vite build --sourcemap hidden`, `css-media-ranges.mjs` (`0` media query en syntaxe d’intervalle sur 2 feuilles, CSS principal `66 342 → 66 478 o`, `13,56 ko` gzip), `bundle-budget.mjs` (`139,87 / 140,00 ko` gzip, `22` fichiers en précache, aucun code admin), `node docs/plan/build.mjs --check`, `git diff --check` et aperçu `node scripts/workflow/verify.mjs E-122 --targeted --dry-run` verts.
  - **Limites phase 1.** Mesures en mode headless sur macOS avec données synthétiques et API simulée, sans Docker, sans Smoke ni pile réelle ; Playwright WebKit `27.2` ne remplace ni Safari `16.0` ni le WebKit système macOS ; aucun essai sur téléphone réel, clavier/Tab en navigateur ni lecteur d’écran ; aucune garantie sur d’autres polices ou un texte agrandi. Preuves, captures et journaux conservés hors dépôt ; fiche passée à `review` en attente du signal pour intégration, validation complète et PR.
- 2026-12-27 — **Précisions documentaires après avis intermédiaire sur `6ff751cab887fa8c21165901e13c51985f0b21e9`** (aucune modification de production ni de tests, diff `45777a73..HEAD -- frontend/` vide ; rapports et preuves d’origine conservés intacts hors dépôt avec un addendum daté). Correction des fourchettes réelles de dépassement des quatre types de ligne sur la base à `375 px`, distinction explicite entre accessibilité par défilement continu (aucune perte de texte) et lisibilité d’un seul tenant dans `325 px`, rattachement des largeurs de table `1 576`/`1 537` vs `1 544–1 545`/`1 505` et `1 177–1 178`/`1 173–1 174`, et délimitation précise des observations (comparaison fermé puis ouvert sans refermeture avec `scrollLeft = 0`, chevron à l’état fermé stable `2,42–2,67 → 16 px` et valeurs ponctuelles d’ouverture Firefox, contrepartie `8 → 9` lignes en EN à `1280 px`, plafonds internes vs cellule `482,52 px` de l’historique EN à `1280 px`, portée des 216 contrôles courts/moyens, du contrôle géométrique des actions et de `isClipped`). Vérifications documentaires locales (`docs/plan/build.mjs --check`, `git diff --check`, `verify.mjs E-122 --targeted --dry-run`) renouvelées en `review` sans fusion de base, en attente du signal pour le créneau moteur.
- 2026-12-27 — **Renommage en `fix/E-122-bottle-list-long-names-phone` et intégration de `origin/develop` (`ee51473625e002742adbf420be0ba31ddfa7ba25`)** par fusion sans réécriture (`708db3164e95e2abc8e3d4ff2688738de92040a0`), après vérification que la branche n’était pas publiée et que le nom cible était libre. `git diff 45777a73..HEAD -- frontend/` est vide et l’empreinte SHA-256 de la feuille CSS produite (`3525e3319d0a7b43ec95a4beff8e1f0d88b4eb3b3a7b10a47759808dacb4e1f2`) reste identique à `45777a73` : les preuves sur trois moteurs demeurent valides sur la version intégrée, sans changement lié à E-118 ni altération des précisions de `9a1b6e34`.
- 2026-12-27 — **Phase 2 ciblée et clôture** sur [PR #449](https://github.com/Lulu300/carta-cocktail/pull/449) (label `fix`).
  - `node scripts/workflow/verify.mjs E-122 --targeted --json --frontend-workers 3` réussi sous garde sur `5d5716f98ac827ad7cf0cae2b34337c081677cdf` (base `ee51473625e002742adbf420be0ba31ddfa7ba25`, `status: passed`, `complete: false`, `dirty: false`, `outside: []`, `23/23` commandes, `173/173` fichiers et `2 634/2 634` tests frontend, Smoke et 4 profils Playwright isolés, 0 HTTP 429, 0 requête sans réponse) : `chromium-main` 28 parcours (`360 / 600`, `240` libres), `chromium-menus` 10 parcours (`188 / 600`, `412` libres), `chromium-public` 22 parcours (`345 / 600`, `255` libres), `mobile` 22 parcours (`344 / 600`, `256` libres).
  - Ce dernier commit clôture la fiche `E-122` (`status: done`, `pr: "#449"`) sans modifier le code ; `verify.mjs E-122 --full --json --frontend-workers 4` et la CI de la PR #449 portent sur ce commit propre final et leurs résultats complets sont consignés dans la PR.
