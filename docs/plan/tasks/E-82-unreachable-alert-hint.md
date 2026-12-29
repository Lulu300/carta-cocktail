---
id: E-82
title: "Ne pas annoncer une alerte impossible dans le formulaire de catégorie"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [E-74]
touches: [frontend/src/components/admin/shortages/useStockWording.ts, frontend/src/components/admin/shortages/useStockWording.test.ts, frontend/src/components/admin/categories/CategoryFormModal.tsx, frontend/src/pages/admin/CategoriesPage.test.tsx, frontend/src/i18n/locales/admin/]
sources: ["13-produit.md §Le résumé de pénurie"]
branch: fix/E-82-unreachable-alert-hint
pr: 503
---

## Contexte

Le formulaire de catégorie explique, avant enregistrement, quand l'alerte de stock se déclenche.

## Problème constaté

Avec un stock souhaité de 1 et un seuil de 0 %, il annonce une alerte quand le stock passe « sous 0 bouteille ». Le stock ne peut pas être négatif : cette alerte ne se déclenche jamais. Constat préexistant, relevé pendant la relecture de E-74.

## Ce qu'il faut faire

Dire en français et en anglais qu'aucune alerte n'est possible avec ce réglage, sans changer la règle serveur.

## Critères d'acceptation

- [x] Pour un stock souhaité de 1 et un seuil de 0 %, le formulaire n'annonce aucun déclenchement.
- [x] Un seuil supérieur à 0 % ou un stock souhaité d'au moins 2 garde l'explication actuelle.

## Tests à ajouter ou adapter

Couvrir les deux langues, le cas 1 et 0 %, le cas 2 et 0 % et un stock souhaité de 0.

## Points d'attention

La règle de `GET /api/shortages` reste inchangée.

## Journal

- 2026-12-22 — Créée depuis la relecture indépendante de la PR #376 (E-74).
- 2026-12-29 — Avec une bouteille souhaitée et un seuil de 0 %, même un stock vide atteint le seuil. Le formulaire explique désormais en français et en anglais pourquoi aucune alerte ne se déclenche. La règle de `GET /api/shortages` reste inchangée. Les tests reproduisent le défaut dans les deux textes associés au curseur et couvrent aussi le stock souhaité nul, une bouteille à 1 % et deux ou trois bouteilles à 0 %.
- 2026-12-29 — Vérification ciblée réussie sur `e2afd548`, base `70f93268`. Les 23 commandes passent, dont 557 tests Node, 3 328 tests Vitest et deux séries de 21 contrôles Smoke. Vitest vérifie la description accessible du curseur en français et en anglais pour une bouteille à 0 % puis à 1 % et pour deux bouteilles à 0 %. Chromium couvre la création de catégorie et les pénuries sans vérifier ces formulations.
  - Playwright a réussi 84 parcours et quatre étapes de connexion initiale, une par profil. Les journaux comptent neuf appels de connexion, huit réussis et un refusé.
  - Les 1 359 requêtes envoyées incluent 1 353 réponses, dont 269 HTTP 304, et six appels sans réponse. Les compteurs API concordent au total. Sur 600 requêtes par lancement, il en reste 134 pour `chromium-main`, 395 pour `chromium-menus`, 255 pour `chromium-public` et 257 pour `mobile` (Pixel 7). Aucun HTTP 429 ni appel hors fenêtre. La validation complète et la relecture restent à effectuer sur la tête finale.
- 2026-12-29 — Les 23 commandes du ciblé passent sur `0c782e39e2fe977ecfab5b8578056672d83c4573` face à `5c9094ae4f0e8180226afb9116d1ff2d3ade1af4`. Vitest vérifie les descriptions accessibles du curseur en français et en anglais. Chromium conserve les valeurs par défaut à la création et ne vérifie pas ces textes.
  - Playwright a réussi 84 parcours et quatre préparations initiales, une par profil. Les 1 362 requêtes envoyées incluent neuf appels de connexion (huit succès et un HTTP 401 attendu) et deux GET sans réponse. Aucun HTTP 429. Il reste au moins 135 requêtes sur 600 par lancement.
- 2026-12-29 — Après #502, les 23 commandes du ciblé passent sur `edab34a04b355eb8d996aaedbccade24e09a48ea` face à `ba821b357f908be485b0fd6468906a153c0b83aa`. Les 3 345 tests Vitest incluent les descriptions bilingues du curseur. Chromium a réussi 84 parcours et quatre préparations sans vérifier ces textes.
  - Les 1 364 départs incluent neuf connexions (huit succès et un HTTP 401 attendu) et un GET sans réponse. Les compteurs API totalisent 1 363 requêtes. Il reste au moins 134 requêtes sur 600 par lancement, sans HTTP 429. La [PR #503](https://github.com/Lulu300/carta-cocktail/pull/503) rassemble les résultats de la tête finale et la relecture.
