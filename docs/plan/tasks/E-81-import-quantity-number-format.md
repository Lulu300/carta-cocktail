---
id: E-81
title: "Écrire en français la quantité négative signalée à l’import"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-72]
touches: [frontend/src/components/import/ImportQuantityCorrections.tsx, frontend/src/i18n/locales/admin/]
sources: []
branch: feature/E-81-import-quantity-number-format
pr: 401
---

## Contexte

Constat fait pendant [C-73](C-73-orphan-recipe-roundtrip.md) sur les textes ajoutés par [C-72](C-72-import-quantity.md).

## Problème constaté

En français, l’assistant d’import affiche « Le fichier indique 1.5. » au lieu de « 1,5 ». i18next transmet toutes les variables du message à `Intl.NumberFormat`. La variable `unit` y vaut `cl`, une unité que `Intl` refuse, et le nombre reste brut.

## Ce qu'il faut faire

Renommer la variable `unit` dans les messages concernés, comme dans `MissingSourcesList.tsx`.

## Critères d'acceptation

- [x] Une quantité décimale négative s’affiche avec une virgule en français et un point en anglais.

## Tests à ajouter ou adapter

Tester le message en français avec une quantité décimale et une unité.

## Points d'attention

Chercher d’autres messages qui mêlent une variable `unit` et le format `number`.

## Journal

- 2026-12-22 — Créée pendant C-73.
- 2026-12-23 — Base `0b31d88`. La variable `unit` du message devient `abbreviation`, comme dans `MissingSourcesList.tsx`. Inventaire des messages : seul `ImportQuantityCorrections` passait `unit` à un message au format `number` (`fileQuantity`, avec `correctedQuantityWithUnit`). Premier test direct du composant (commit `ea17aef`) : en anglais et en français, description de la ligne avec unité et libellés avec et sans unité ; il ne vérifiait pas la description de la ligne sans unité. Sur la base, son cas français échouait (« -1.5 »). Format, types, lint, 279 tests ciblés (import et i18n), `build.mjs --check` et les tests du plan et des guides passent. La vérification complète reste à faire sur le commit final.
- 2026-12-23 — Après l’avis intermédiaire sur `ea17aef` : quatre cas indépendants vérifient le nom et la description accessible de chaque ligne (-1,5 avec `cl`, -2,5 sans unité) en anglais et en français. Sur la base, les deux cas anglais passent et les deux cas français échouent (« -1.5 » et « -2.5 ») : `unit: null` empêchait aussi le format. Avec le correctif, les quatre passent. Commentaire ajouté au composant sur la variable `unit`. Les contrôles sur le commit sont consignés dans la PR.
- 2026-12-23 — Les essais ci-dessus portent sur la base `0b31d88`. PR [#401](https://github.com/Lulu300/carta-cocktail/pull/401) : `develop` (`32e19cf`, avec C-84) intégré par la fusion `511f10f`. Sur cette tête, les quatre cas du composant et les tests de l’assistant d’import passent sans modifier ceux de C-84, puis `verify.mjs E-81 --targeted` réussit : 23 commandes, 2 222 tests frontend, 43 parcours, aucun test ignoré. Le résultat de `--full` sur le commit final est consigné dans la PR.
