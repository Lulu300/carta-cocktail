---
id: E-122
title: "Vérifier l’affichage des noms longs sur la page Bouteilles à 375 px"
phase: E
lane: frontend
criticite: basse
effort: S
status: review
owner: agent
depends_on: []
touches: [frontend/src/components/admin/bottles/BottleGroupRow.tsx, frontend/src/components/admin/bottles/BottleRow.tsx, frontend/src/components/admin/bottles/BottleHistoryTable.tsx, frontend/src/components/admin/DataTable.tsx, frontend/src/pages/admin/BottlesPage.test.tsx]
sources: []
branch: feature/E-122-bottle-list-long-names-phone
pr:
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

- [ ] Le constat est confirmé ou écarté par des mesures à 375 px, en français et en anglais, pour un nom de 80 caractères sans espace et un nom long avec espaces, sur un groupe, une bouteille isolée, une bouteille d’un groupe ouvert et l’historique.
- [ ] En cas de correction, chaque nom se lit en entier sans faire défiler le tableau pour lui seul, et la page ne défile pas horizontalement.
- [ ] Les noms courts gardent leur mise en page à 375 et 1280 px.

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
- 2026-12-27 — **Phase 1 locale : mesures sur la base `69c3ee69d6861eeeb2a3373abb6387b95ea34966`** (arbre propre, empreinte du build figé `a43325ecffb120be9ff986319d528983b6b4da9fe2c67b89884127b8736698d1`, Node `26.15.0`, serveur local du worktree sur port de boucle exclusif, API simulée et service workers bloqués, 0 requête externe ou non simulée, 0 erreur console). Matrice de 84 cas : `375 × 812` et `1280 × 720`, français et anglais, Chromium `159.0.8154.6`, Firefox `159.0` et WebKit `27.2`, 7 scénarios (contrôles courts, contrôles moyens avec mots simples longs, nom de 80 caractères sans espace ou avec espaces sur groupe fermé/ouvert, enfant indenté, bouteille isolée, historique et mixte).
  - **Gêne confirmée sur les trois moteurs.** Le document ne déborde jamais (`0 px`) et la barre latérale reste à `256 px` à `1280 × 720`, mais à `375 × 812` (cadre visible `325 px`), un nom de 80 caractères sans espace tient sur une ligne de `649,6` à `681,5 px` : avant défilement, la fin dépasse à droite de `360` à `365 px` et la pastille `×2` sort du cadre ; après défilement vers la fin du nom, le début disparaît à gauche de `360` à `365 px`, si bien que le nom entier n’est jamais visible en une fois. Le tableau actif enfle de `985` à `1 576 px` en français (`946` à `1 537 px` en anglais) et l’historique de `605` à `1 177/1 178 px` (`597` à `1 173/1 174 px` en anglais). À `1280 × 720` (cadre `974 px`), le même nom force aussi un défilement horizontal sur le tableau actif (`1 576` / `1 537 px`) et sur l’historique (`1 177` / `1 173 px` contre `974 px` sans défilement sur les noms courts).
  - **Défaut complémentaire relevé sur les groupes.** Sur un nom long avec espaces, le chevron d’ouverture (`svg.w-4.h-4`) dans `BottleGroupRow.tsx` manquait de `shrink-0` et s’écrasait à `2,42–3,25 px` de large sur les trois moteurs, à `375` comme à `1280 px`.
- 2026-12-27 — **Correction ciblée et comparaison avant/après sur `45777a73f3c1014f55aeee42263380fc5a0ead05`** (arbre propre, empreinte du build figé `9323f23eb275de7ed28ee56380949f9499f1bf9a4efe3b4b198577254d2a0251`, périmètre limité aux trois fichiers de lignes de bouteilles et à `BottlesPage.test.tsx`, sans modifier `DataTable.tsx`, `index.css`, E-100 ni E-118).
  - `BottleGroupRow.tsx` : `max-w-64` sur le bouton bascule (`16 rem`, soit `18 rem` / `288 px` avec `px-4`), `shrink-0` sur le chevron et la pastille `×N`, `min-w-0 wrap-break-word` sur le `<span>` du nom.
  - `BottleRow.tsx` : enveloppe interne `wrap-break-word` plafonnée à `max-w-64` (isolée) ou `max-w-58` (enfant indenté avec `pl-10 pr-4`), pour aligner toutes les cellules actives sur `18 rem` et éviter tout décalage de colonnes à l’ouverture d’un groupe.
  - `BottleHistoryTable.tsx` : enveloppe interne `max-w-64 sm:max-w-md wrap-break-word` (`288 px` sur téléphone, `480 px` dès `sm` pour garder l’historique sans défilement à `1280 × 720`).
  - **Résultats navigateur (84 cas sur Chromium, Firefox, WebKit).** 0 anomalie, 0 écart sur tous les contrôles courts et moyens (`0,00 px` sur `Absolut`, `Hendricks`, `Diplomático Reserva Exclusiva`, `Tanqueray ×2`, `Diplomático ×2`, `Châteauneuf-du-Pape`, `Finished rum`, `Glenfiddich 15`), 0 décalage de largeur à l’ouverture d’un groupe, 0 débordement de page (`docOverflow = 0`), barre latérale à `256 px` à `1280 px`, aucune troncature ni `overflow-hidden`. À `375 × 812`, chaque nom de 80 caractères sans espace se lit en entier sans défilement (groupe sur 4 lignes `~190 px` avec chevron `16 px` et pastille `×2` visibles, enfant indenté sur 3 lignes `~228 px`, isolée sur 3 lignes `~255 px`, historique sur 3 lignes `~249 px`), le tableau actif redescend à `1 119 px` FR / `1 080 px` EN et l’historique à `765 px` FR / `761 px` EN en gardant le défilement E-29 pour les autres colonnes et les boutons Modifier/Supprimer (`≥ 44 × 44 px`, visibles après défilement). À `1280 × 720`, l’historique revient à `974 / 974 px` (aucun défilement horizontal, boutons visibles d’emblée). Sur le nom long avec espaces, les largeurs de tableaux restent identiques et le chevron retrouve `16 px` sur les trois moteurs.
  - **Tests et contrôles locaux (Node `26.15.0`, sans Docker).** Cas EN/FR ajouté dans `BottlesPage.test.tsx` (nom de 80 caractères sans espace sur groupe, enfant ouvert, bouteille isolée et historique). Suite frontend complète : `173/173` fichiers, `2 634/2 634` tests ; couverture `99,58 %` lignes, `95,51 %` branches, `98,67 %` fonctions, `99,00 %` instructions ; couverture delta `N/A` (aucune instruction exécutable ne commence sur une ligne modifiée). `prettier --check`, `tsc -b`, `eslint --max-warnings=0`, `vite build --sourcemap hidden`, `css-media-ranges.mjs` (`0` media query en syntaxe d’intervalle sur 2 feuilles, CSS principal `66 342 → 66 478 o`, `13,56 ko` gzip), `bundle-budget.mjs` (`139,87 / 140,00 ko` gzip, `22` fichiers en précache, aucun code admin), `node docs/plan/build.mjs --check`, `git diff --check` et aperçu `node scripts/workflow/verify.mjs E-122 --targeted --dry-run` verts.
  - **Limites phase 1.** Mesures en mode headless sur macOS avec données synthétiques et API simulée, sans Docker, sans Smoke ni pile réelle ; Playwright WebKit `27.2` ne remplace ni Safari `16.0` ni le WebKit système macOS ; aucun essai sur téléphone réel ni lecteur d’écran. Preuves, captures et journaux conservés hors dépôt ; fiche passée à `review` en attente du signal pour intégration, validation complète et PR.
