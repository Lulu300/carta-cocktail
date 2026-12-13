---
id: C-71
title: "Préserver les bouteilles homonymes lors de l’import d’une recette"
phase: C
lane: backend
criticite: haute
effort: M
status: done
owner: agent
depends_on: [D-54]
touches: [backend/src/routes/cocktails.ts, backend/src/validation/cocktailImport.ts, backend/src/validation/common.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/services/cocktail/importReferences.ts, frontend/src/components/import/, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, frontend/src/types/importWizard.ts, frontend/src/test/factories.ts, backend/src/mcp/__snapshots__/tools.json, backend/src/i18n/, frontend/src/i18n/locales/admin/, e2e/tests/recipe-import.spec.ts]
sources: ["11-fiabilite.md §Q3"]
branch: fix/C-71-recipe-import-identity
pr: 359
---

## Contexte

Une recette contient deux bouteilles Maison, l’une dans Rhum et l’autre dans Sirop. Le fichier exporté conserve cette distinction.

## Problème constaté

La clé par nom fusionne les occurrences et la confirmation peut renvoyer 201 avec les deux lignes liées à la première bouteille.

## Ce qu'il faut faire

Utiliser la catégorie pour distinguer les références et détecter les ambiguïtés résiduelles à l’aperçu et à la confirmation. Permettre un choix explicite par occurrence ou refuser clairement une résolution ambiguë. Garder la lecture du format v1.

## Critères d'acceptation

- [x] Le cycle export, aperçu, confirmation et relecture préserve les deux stocks distincts.
- [x] Deux usages volontaires de la même bouteille restent possibles. Deux préférences ne produisent pas de doublon silencieux.
- [x] Une confirmation ambiguë ne crée aucune recette partielle.

## Tests à ajouter ou adapter

Tester deux catégories, une même catégorie avec homonymes, des variantes de casse et deux préférées. Comparer les identifiants relus depuis l’API. En E2E, accepter les correspondances proposées uniquement si elles sont non ambiguës.

## Points d'attention

Les identifiants internes ne sont pas portables entre bases. Séparer une éventuelle évolution du format d’export. Régénérer les types à partir des schémas.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-13 — PR #359. Le fichier v1 reste inchangé. L’aperçu compare le nom et la catégorie et attribue une clé à chaque ligne de bouteille et à chaque préférence. L’assistant demande un choix lorsque plusieurs bouteilles correspondent ou que plusieurs occurrences sont indiscernables dans le fichier. La confirmation revérifie les propositions dans la transaction et refuse les préférences en double sur une même ligne. Les anciennes clés par nom restent acceptées hors ambiguïté.
- 2026-12-13 — Extension à `frontend/src/types/importWizard.ts` pour garder la position et le choix explicite, à `frontend/src/test/factories.ts` pour les références typées et à `backend/src/mcp/__snapshots__/tools.json` pour le contrat de l’outil d’aperçu. Types régénérés depuis les schémas.
- 2026-12-13 — Les 261 tests backend et 116 tests frontend ciblés passent. La relecture par API retrouve les deux stocks, y compris avec des variations de casse. Les tests vérifient aussi la réutilisation volontaire, les préférées distinctes et l’annulation des écritures si un homonyme apparaît après l’aperçu. Un parcours Playwright associe une bouteille reconnue et une préférence choisie entre deux homonymes. Les résultats des vérifications intégrées seront consignés dans la PR.
- 2026-12-13 — Après relecture, l’assistant recalcule les correspondances dans la catégorie de destination et permet de partager explicitement une création antérieure par sa clé de ligne. Une préférence redondante reste interdite. La confirmation vérifie les deux formats de résolution face à un renommage ou à une apparition de stock. Le bouton d’actualisation relance l’aperçu de la recette courante d’un lot et conserve les autres choix. Extension à `backend/src/validation/common.ts` pour corriger le commentaire généré sur les homonymes exacts. Après intégration de E‑76, les contrôles ciblés couvrent 266 tests backend et 138 tests frontend.
- 2026-12-13 — Le ciblage de `26ee689` s’est arrêté sur le cas suivi en C‑80. Sur macOS arm64 et Node 26.13.1, 2 322 tests backend sur 2 323 ont réussi. L’arrêt des rappels de promesses a renvoyé `wallTime` en 1 510 ms. Le fichier isolé avec `CI=true` a ensuite passé ses 33 tests, dont ce cas en 351 ms. Aucun seuil ni test de la sandbox n’a changé.
- 2026-12-13 — Nouvelle correction de relecture pour les catégories « Rum » et « RUM » qui pouvaient coexister avant C‑07. L’aperçu et la confirmation appliquent le même choix exact. « rum » exige une décision même si une seule bouteille correspond. Le changement manuel de catégorie recalcule le stock proposé. Les 267 tests backend et 139 tests frontend ciblés passent.
- 2026-12-13 — Sur `5ebc2b8`, le ciblage a de nouveau échoué sur C‑80 avec `wallTime` en 1 505 ms, puis le cas isolé a réussi en 354 ms. La vérification complète sur ce commit a réussi, y compris les 35 parcours navigateur avec 590 requêtes API hors santé et aucune réponse 429.
- 2026-12-13 — La relecture a trouvé un fichier qui désigne à la fois « Rum » et « RUM » sur une ancienne base où ces deux catégories existent. L’import conserve désormais chaque graphie des lignes directes, des catégories et des préférées. Si une même clé impose deux identifiants distincts, l’aperçu et la confirmation refusent le fichier par une erreur traduite, même avec une sélection envoyée par le client. Les 272 tests backend ciblés passent, dont les deux ordres, la préférence, l’annulation des écritures et les variantes de casse désignant la même catégorie.
