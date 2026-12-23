---
id: C-92
title: "Signaler à l’import une unité du stock qui ne convertit pas comme le fichier"
phase: C
lane: backend
criticite: moyenne
effort: M
status: blocked
owner: mixed
depends_on: [C-88]
touches: [backend/src/services/cocktail/cocktailImport.ts, backend/src/routes/cocktails.ts, backend/src/validation/cocktailImport.ts, backend/src/mcp/__snapshots__/tools.json, backend/src/i18n/, frontend/src/types/generated.ts, frontend/src/types/importWizard.ts, frontend/src/components/import/, frontend/src/i18n/locales/admin/]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [C-88](C-88-recipe-ingredient-case-collision.md), à la suite de sa relecture. C-88 signale cet écart seulement quand le fichier écrit une unité de plusieurs façons qui ne diffèrent que par la casse. Le même écart existe pour tout autre fichier. Il est antérieur à C-88, qui ne le change pas.

## Problème constaté

**Reproduit par les routes.** Le fichier utilise une seule graphie, `cl`, avec un facteur de 10 ml. Le stock contient `cl` avec un facteur de 100 ml, ou sans facteur.

1. L’aperçu répond que l’unité est reconnue, sans signaler l’écart.
2. La confirmation répond 201, que le choix soit d’utiliser l’unité existante ou d’en créer une. Dans le second cas, l’unité du stock est reprise.
3. La recette garde ses quantités avec l’unité du stock. 2 `cl` valent donc 200 ml au lieu de 20, ou n’ont plus de conversion.

Un client de l’API peut voir l’écart en comparant lui-même `ref.conversionFactorToMl` et `existingMatch.conversionFactorToMl` dans l’aperçu.

**Déduit du code, non essayé dans l’interface.** L’assistant n’affiche pas cet écart. Une unité reconnue y est repliée et ne montre que son nom. L’administrateur peut donc confirmer sans le savoir.

**Non mesuré.** La fréquence, et l’effet sur les disponibilités et les doses affichées aux invités.

## Révisions

Même sonde temporaire, non versionnée, sur deux commits propres avec le même résultat :

- `9b6dad2322909aeda93709a7eabc9402559e05c6`, `develop` avant C-88.
- `ba97d1887ae42404e6a25dca2d5ef32fe1c6591c`, première phase de C-88.

## Décision à soumettre au propriétaire

Quand l’unité du stock ne convertit pas comme celle du fichier, que doit faire l’import ?

1. **Avertir.** L’aperçu et l’assistant montrent les deux conversions. L’import reste possible sans autre action.
2. **Exiger un choix.** L’unité n’est plus reconnue d’office. L’administrateur confirme celle du stock ou en choisit une autre. Un client de l’API qui n’envoie pas ce choix serait refusé, ce qui change le contrat.
3. **Garder le comportement actuel.**

Préciser aussi si un facteur absent du fichier compte comme un écart. Les fichiers écrits à la main l’omettent souvent, donc les avertissements seraient plus nombreux. C-88 le compte comme un écart pour les graphies réunies.

Avis de l’auteur, à confirmer : avertir, sans avertissement quand le fichier ne donne aucun facteur. Convertir les quantités n’est pas proposé, car l’import garde les quantités telles qu’elles sont écrites.

Reprise après les deux réponses, avec `status: todo` et `owner: agent`.

## Ce qu'il faut faire

Appliquer la réponse à toutes les unités du fichier. Réutiliser `stockConversion` et le texte de l’assistant ajoutés par C-88, sans second mécanisme.

## Critères d'acceptation

- [ ] Le comportement choisi s’applique à une unité écrite d’une seule façon, reconnue ou choisie par l’administrateur.
- [ ] Des facteurs égaux ne donnent aucun message.
- [ ] La règle est la même pour des graphies réunies, ou la différence est justifiée.

## Tests à ajouter ou adapter

Tests de routes avec des facteurs égaux, différents et absents d’un côté ou de l’autre, et contrôle de la recette enregistrée. Tests de l’assistant en français et en anglais.

## Points d'attention

- Ne pas modifier l’unité du stock pendant un import : d’autres recettes l’utilisent.
- Les clients de l’API qui confirment sans aperçu ne reçoivent aucun avertissement.

## Journal

- 2026-12-23 — Créée pendant C-88. Questions au propriétaire : avertir, exiger un choix ou garder le comportement actuel, et sens d’un facteur absent du fichier. Condition de reprise : les deux réponses consignées ici.
