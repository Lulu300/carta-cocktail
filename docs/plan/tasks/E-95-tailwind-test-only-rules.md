---
id: E-95
title: "Écarter du CSS les règles Tailwind issues des seuls fichiers de tests"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: []
touches: [frontend/src/index.css, frontend/vite.config.ts]
sources: []
branch: feature/E-95-tailwind-test-only-rules
pr: 473
---

## Contexte

`frontend/src/index.css` importe Tailwind avec sa détection automatique des sources. Elle lit aussi les fichiers de tests : une chaîne qui ressemble à une classe devient une règle dans le CSS livré aux invités. La marge du chargement public est faible (139 828 octets de JavaScript initial pour un budget de 140 000 sur `ee8df55c`).

## Problème constaté

Sur `ee8df55c`, le CSS construit contient `.border-r-0` et `.pt-12\!`. Une recherche de ces deux classes dans `frontend/src` et `frontend/index.html` ne les trouve que dans `frontend/src/test/viewerConsole.test.ts`, lignes 100 et 84, qui simule des avertissements de Scalar.

L’auteur et le relecteur de la PR #403 ont attribué à ces deux règles les 132 octets d’écart du CSS brut entre `ab9f2534` et `1ba6cd81`. Le gain sur la taille compressée n’a pas été mesuré.

Le budget actuel (`bundle-budget.mjs`) ne compte que le JavaScript : ces règles alourdissent le chargement public sans entrer dans ce chiffre.

## Ce qu'il faut faire

1. Relever les fichiers que Tailwind lit comme sources et les règles qui ne viennent que des fichiers de tests.
2. Exclure les tests de ces sources sans perdre de style utile à l’application.

## Critères d'acceptation

- [x] Le CSS construit ne contient plus de règle issue des seuls fichiers de tests.
- [x] Toutes les règles utilisées par l’application restent présentes, vérifié par comparaison du CSS avant et après.
- [x] Le budget du chargement initial n’est pas relevé.

## Tests à ajouter ou adapter

Comparer les sélecteurs du CSS construit avant et après, et mesurer sa taille brute et compressée. Jouer les parcours Playwright existants.

## Points d'attention

- Ne pas modifier les tests de Scalar pour contourner la détection, ni relever le budget.
- Vérifier que les classes composées dynamiquement restent détectées.

## Journal

- 2026-12-23 — Créée pendant E-88, à la demande du coordinateur, à partir du constat de la clôture de la PR #403. Références et présence des deux règles vérifiées sur `ee8df55c`. Rien n’est corrigé dans E-88.
- 2026-12-27 — Diagnostic puis correction sur `feature/E-95-tailwind-test-only-rules` (base `4da0314e`). Ajout de `@source not './test';` et `@source not './**/*.test.*';` sous `@import 'tailwindcss';` dans `frontend/src/index.css` pour conserver la détection automatique de l’application et de `index.html` tout en écartant le dossier d’aides `src/test/` et les tests colocalisés, sans toucher `vite.config.ts`, `quantity-list` ni les tests Scalar. Sur la base `4da0314e`, 199 fichiers de tests et d’aide fournissaient seuls 9 candidats Tailwind, soit 10 règles CSS (dont les classes `border-r-0` et `pt-12!` produisant les sélecteurs `.border-r-0` et `.pt-12\!` pour 132 o bruts, et 7 autres candidats produisant 8 règles pour 495 o bruts avec l’enveloppe `@supports` vidée). Ces 10 règles sortent de `assets/index-*.css` (`68 094 o` → `67 467 o` bruts, `13 677 o` → `13 551 o` gzip 9 ; `ApiReference-*.css` identique). Test de non-régression dans `frontend/src/tailwindSources.test.ts` (200e fichier de tests/aides sur la branche), repris après relecture intermédiaire pour retirer les interdictions globales de `.border-r-0` et `.pt-12\!`, vérifier une classe partagée entre application et tests dans la fixture, réutiliser `readIndexStylesheet` et aligner le préfixe temporaire `carta.`. En attente de nouvelle relecture locale puis des contrôles après E-114 et E-127 et des parcours Playwright sur pile isolée.
- 2026-12-28 — Fusion locale de `ee72bb1c` (E-114 → `89202746`) puis de `96d34a5a` (C-118 et E-127 / PR #469 → `ff166bb6`) sans conflit ; `frontend/` est identique entre `d29ac570` et `96d34a5a`, et les chemins restent disjoints d’E-95. Sur le build réel à cartes cachées de `ff166bb6` (Node `26.15.0`) : 318 sources scannées, 0 test, 602 candidats valides (contre 520 sources dont 202 tests et aides, 611 candidats et 9 candidats exclusifs / 10 règles sur la base `ee72bb1c` et `d29ac570`), `assets/index-aIyMf1Oq.css` à `67 467 o` bruts / `13 551 o` gzip 9 (`−627 o` bruts / `−126 o` gzip 9, 15 règles `quantity-list` intactes), `ApiReference-33R7np6k.css` (`296 364 o` / `45 489 o` gzip 9) et `manifest.webmanifest` (`422 o`) identiques bit à bit, JS initial à `435 620 o` bruts / `139 984 o` gzip 9 (seuil `140 000 o` respecté, marge `16 o`, aucun code admin/`jszip`/`@scalar/`), précache de 20 entrées (`623,92 KiB` CLI / `664 009 o` disque). `format:check`, `tsc -b`, `lint`, `css-media-ranges`, `tailwindSources.test.ts` (5/5) et 4 suites témoins (228/228, 1 worker) verts. En attente de relecture locale, des parcours Playwright sur pile isolée, de la PR et de `verify.mjs E-95 --full --json`.
- 2026-12-28 — Fusion locale de `3471f631` (C-113 → `2c0a791f`, seul `frontend/src/queries/queryClient.test.ts` modifié côté frontend, exclu du scan avec 0 candidat Tailwind valide), retrait de `force: true` sur `rmSync` dans `frontend/src/tailwindSources.test.ts` (`b4c59284`), puis fusion locale de `2ce17187` (fiches E-128 et E-129 → `4a632d60`). Un build standard à cartes cachées sur `2c0a791f` (sans suppression manuelle, après un écart local antérieur sur `frontend/dist` sans inventaire préalable) a reproduit les 9 empreintes SHA-256 mesurées (6 JS initiaux, 2 CSS, manifeste). Sur `4a632d60`, `verify.mjs E-95 --targeted --json --frontend-workers 3` sur machine isolée passe intégralement : plan (379 tâches), parité Compose et workflows avec `yq`, frontend (`182` fichiers, `3 019` tests), Smoke et 4 profils Playwright (`chromium-main` 32, `chromium-menus` 10, `chromium-public` 22, `mobile` 22 ; 0 HTTP 429, 0 requête sans réponse, ≥ 158 requêtes libres sur 600 par lancement). PR #473 ouverte vers `develop` ; clôture de la fiche dans le dernier commit pour `verify.mjs E-95 --full --json --frontend-workers 4`, CI finale et relecture indépendante.
