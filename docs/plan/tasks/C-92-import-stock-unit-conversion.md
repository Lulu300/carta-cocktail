---
id: C-92
title: "Signaler à l’import une unité du stock qui ne convertit pas comme le fichier"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [C-88]
touches: [backend/src/services/cocktail/cocktailImport.ts, backend/src/services/cocktail/importReferences.ts, backend/src/routes/cocktails.ts, backend/src/validation/cocktailImport.ts, backend/src/contracts/frontendTypes.ts, backend/src/mcp/catalog.ts, backend/src/mcp/__snapshots__/tools.json, backend/src/i18n/, frontend/src/types/generated.ts, frontend/src/types/importWizard.ts, frontend/src/services/api.ts, frontend/src/components/import/, frontend/src/i18n/locales/admin/]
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

## Décision du propriétaire du 27 décembre 2026

Si le fichier donne un facteur et que celui de l’unité du stock est différent ou absent, montrer l’écart et exiger un choix explicite. Sans facteur dans le fichier, aucune alerte de conversion. Ne convertir aucune quantité automatiquement et ne modifier aucune unité du stock.

## Ce qu'il faut faire

1. Étendre la comparaison de C-88 (`stockConversion`) aux unités de graphie unique. Réutiliser la présentation de l’assistant pour afficher la conversion du fichier et celle du stock ou son absence, y compris pour une unité reconnue d’office.
2. En cas d’écart, suspendre la progression jusqu’au choix explicite de l’unité du stock ou d’une autre unité. Réévaluer l’écart si la destination change.
3. Contrôler la destination effective à la confirmation par API, même sans aperçu. Refuser sans écriture une divergence non acceptée, y compris lorsqu’une création demandée aboutirait à la reprise de l’unité existante.
4. Vérifier la compatibilité des clients existants, les contrats et les usages via MCP et Code Mode. Définir la représentation du choix dans la PR d’implémentation.

## Critères d'acceptation

- [ ] Pour 10 ml dans le fichier et 100 ml ou aucun facteur en stock, l’assistant montre les deux situations et l’API exige un choix explicite. Accepter le stock conserve la quantité de 2 `cl` et le facteur du stock.
- [ ] Un facteur identique ou absent du fichier n’entraîne ni alerte ni choix supplémentaire de conversion, même après regroupement de graphies.
- [ ] Les autres contrôles de C-88 restent en vigueur. Aucune unité existante n’est modifiée et aucune quantité n’est recalculée.
- [ ] Les confirmations des clients existants sans divergence restent compatibles. La PR documente les adaptations nécessaires en cas de divergence.

## Tests à ajouter ou adapter

Croiser graphie unique ou regroupée, unité reconnue ou choisie, facteurs égaux, différents, absents d’un côté ou des deux. Tester l’assistant en français et en anglais, puis les routes avec et sans aperçu, un ancien corps de confirmation, un choix explicite et une création qui reprendrait le stock. Vérifier l’absence d’écriture au refus, les quantités et l’unité enregistrées au succès, ainsi que l’intégrité du stock.

## Points d'attention

- Distinguer la comparaison au stock des conflits internes au fichier. C-88 signalait aussi un facteur absent du fichier face à un facteur du stock pour les graphies réunies. La décision du 27 décembre remplace cette alerte.
- Un ancien client peut confirmer aujourd’hui sans expliciter son choix. Évaluer la rupture dans la PR d’implémentation. En cas d’action ou de rupture, renseigner « Required actions » en anglais, les étapes avant et après mise à niveau, l’épinglage recommandé et « Notes de version » au Journal, avec `breaking: true` si nécessaire.

## Journal

- 2026-12-23 — Créée pendant C-88. Questions au propriétaire : avertir, exiger un choix ou garder le comportement actuel, et sens d’un facteur absent du fichier. Condition de reprise : les deux réponses consignées ici.
- 2026-12-27 — Le propriétaire exige un choix explicite dans l’assistant et à la confirmation par API si le facteur fourni diffère ou manque en stock. Aucune alerte sans facteur dans le fichier. C-88 terminée, reprise autonome. Ajout des références d’import, des contrats, du catalogue MCP et du client à `touches` pour vérifier la compatibilité et documenter les adaptations éventuelles.
