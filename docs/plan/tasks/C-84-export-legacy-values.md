---
id: C-84
title: "Relire les recettes exportées avec d’anciennes traductions ou conversions"
phase: C
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-73]
touches: [backend/src/validation/cocktailImport.ts, backend/src/services/cocktail/cocktailExport.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/services/cocktail/importReferences.ts, backend/src/mcp/__snapshots__/tools.json, frontend/src/types/generated.ts, frontend/src/utils/validationMessage.test.ts, backend/src/routes/cocktails.ts, frontend/src/components/import/ImportCocktailWizard.test.tsx, docs/agents/backend.md, docs/plan/tasks/C-87-negative-factor-recovery.md, docs/plan/tasks/C-88-recipe-ingredient-case-collision.md, docs/plan/tasks/C-89-bottle-import-category-languages.md, docs/plan/tasks/C-90-forms-keep-other-languages.md, docs/plan/tasks/C-91-export-unreadable-translations.md]
sources: []
branch: feature/C-84-export-legacy-values
pr: 400
---

## Contexte

Constat fait pendant [C-73](C-73-orphan-recipe-roundtrip.md). Les schémas de réponse admettent des valeurs anciennes que les schémas de lecture refusent.

## Problème constaté

Reproduit par les routes d’export et d’aperçu sur une base de test. Le même fichier est exporté avec un 200 puis refusé par un 400 dans deux cas.

- L’unité porte une traduction dans une autre langue que `fr` ou `en`. Le refus vise `unit.nameTranslations` avec `unrecognized_keys`. Le même schéma sert aux catégories et aux ingrédients.
- L’unité a un facteur de conversion négatif, enregistré avant les contrôles actuels. Le refus vise `unit.conversionFactorToMl` avec `too_small`.

## Ce qu'il faut faire

Aligner la lecture ou l’écriture du format v1 pour ces valeurs. Conserver les fichiers existants lisibles et ne pas perdre une donnée sans le dire. Garder les contrôles stricts des formulaires.

## Critères d'acceptation

- [x] Une recette dont une unité, une catégorie ou un ingrédient porte une traduction dans une autre langue peut être exportée puis relue.
- [x] Un facteur de conversion négatif est corrigé ou signalé avec la ligne concernée, sans être écrit.

## Tests à ajouter ou adapter

Tester l’aller-retour export puis aperçu par les routes, avec les valeurs placées directement dans la base de test.

## Points d'attention

Ne pas élargir les langues acceptées par les formulaires.

## Journal

- 2026-12-22 — Créée pendant C-73 à partir d’un essai par les routes.
- 2026-12-23 — Reproduit par les routes sur `110af1df`, avec des valeurs placées directement dans la base de test : l’export répond 200, puis l’aperçu répond 400 `unrecognized_keys` pour l’unité, la catégorie d’une ligne, la catégorie d’une bouteille et l’ingrédient.
- 2026-12-23 — Traductions : la lecture du format v1 accepte et garde toutes les langues, comme l’écriture. L’aperçu les propose, la confirmation les enregistre et un second export est identique. À la confirmation, une langue autre que `fr` ou `en` n’est acceptée que si le fichier donne ce même texte pour l’entité. Sinon la réponse est 400 et rien n’est écrit. Les formulaires et leurs routes gardent leurs limites.
- 2026-12-23 — Facteur négatif : signalé, jamais corrigé. L’aperçu et la confirmation répondaient déjà 400 avec le chemin de chaque ligne, et l’assistant affiche « Ligne 2, Facteur de conversion (ml) : valeur trop petite ». Le code ne change pas pour ce point. Des tests fixent désormais ce refus, l’absence d’écriture en base et la reprise une fois l’unité corrigée. L’export répond toujours 200 et donne la valeur enregistrée telle quelle.
- 2026-12-23 — Limite soumise au coordinateur, tranchée plus bas : le fichier entier est refusé, même quand une unité de même abréviation existe déjà. Prévenir dès l’export (409, comme C-73) ou corriger le facteur dans l’assistant (comme C-72) demanderait une extension du contrat et de l’interface. Aucun de ces choix n’est fait ici.
- 2026-12-23 — Extensions de `touches` : `cocktailImport.ts` et `importReferences.ts` pour la confirmation, l’instantané MCP et les types régénérés depuis le schéma, un test du message de ligne et une phrase du guide backend. `cocktailExport.ts` n’a pas eu besoin de changer. C-86 et E-86 restent intactes.
- 2026-12-23 — Relecture intermédiaire de `640c4cd6` : pas de défaut bloquant dans le code, tests et documentation à compléter.
- 2026-12-23 — Décision de périmètre du coordinateur sur le facteur négatif. Le critère admet un signalement à la ligne sans écriture. Le refus du fichier entier est donc conservé à l’aperçu et à la confirmation, même si une unité valide a la même abréviation, et l’export ne change pas. Raison : une correction implicite modifierait une donnée sans le dire. Limite : l’administrateur n’est pas prévenu à l’export. Il doit corriger l’unité puis exporter de nouveau, ou corriger le fichier s’il n’a plus l’instance d’origine.
- 2026-12-23 — Vérifié par les tests. Par les routes : deux lignes fautives sur trois sont toutes deux signalées, à l’aperçu et à la confirmation, sans écriture. Dans l’assistant, avec une API simulée : « Ligne 1 » et « Ligne 3 », puis « Row 1 » et « Row 3 », pour les mêmes chemins. Le numéro est la position dans les ingrédients du fichier. Le message ne nomme pas l’ingrédient. Vérifié par lecture seulement : le même message sert au refus de la confirmation. Aucun navigateur utilisé.
- 2026-12-23 — Tests renforcés : import confirmé avec des entités existantes dont les traductions locales diffèrent, relues en base pour les trois types. Refus d’une langue absente ou changée sur les trois listes, y compris si l’entité existe déjà, avec les mêmes nombres de lignes avant et après. Sans le contrôle de langue, ces neuf refus échouent.
- 2026-12-23 — Règle précisée sur la route de confirmation et dans le guide. Les textes suivent la normalisation habituelle : espaces de bord retirés, forme composée (NFC), traductions vides omises. Le second export est donc identique pour des valeurs déjà sous cette forme. Une entité à créer est contrôlée même si une ligne existante est finalement utilisée. Les données jointes à `use_existing` sont ignorées. Le type local des traductions est remplacé par `StoredTranslations`, déjà partagé.
- 2026-12-23 — Extensions de `touches` : la route de confirmation pour sa documentation et le test de l’assistant pour le refus à l’aperçu.
- 2026-12-23 — Extension de `touches` : les cinq fiches de suivi C-87 à C-91. Motif : la relecture demande de consigner des limites constatées pendant C-84 mais hors de ses critères. Les fiches sont créées ici pour que le Journal et la PR y renvoient. Identifiants libres dans les branches distantes et les PR ouvertes, contrôle refait le jour même.
- 2026-12-23 — Deuxième relecture intermédiaire, sur `6ec0555d4b34fc84ddfb6feb455eeb9cc423a2be` contre `110af1df1dcd02dfbb7ca6aea872215f298a7b27` : favorable sur le code. Restent l’intégration de `develop`, la vérification complète, le contrôle navigateur, une CI verte et une nouvelle relecture.
- 2026-12-23 — C-84 change la lecture du fichier et la confirmation de l’import de recettes. Cinq fiches de suivi sont créées en plus. Ces fiches n’apportent elles-mêmes aucun changement au produit : [C-87](C-87-negative-factor-recovery.md) pour récupérer une recette au facteur négatif, [C-88](C-88-recipe-ingredient-case-collision.md) pour les noms d’ingrédients qui ne diffèrent que par la casse, [C-89](C-89-bottle-import-category-languages.md) pour les traductions perdues quand l’import de bouteilles crée une catégorie, [C-90](C-90-forms-keep-other-languages.md) pour les langues effacées à la modification, [C-91](C-91-export-unreadable-translations.md) pour les traductions illisibles. C-87, C-90 et C-91 attendent le propriétaire.
- 2026-12-23 — Trois pertes déjà présentes dans le code touchent plus de cas depuis C-84. Avant, un fichier avec d’autres langues était refusé. Maintenant, il est importé.
  - C-88 : si ce fichier contient aussi `Lime` et `lime`, l’import répond 201 et l’un des deux ingrédients est remplacé par l’autre.
  - C-89 : une recette importée peut créer une catégorie avec d’autres langues. Si un export de bouteilles est ensuite importé là où cette catégorie n’existe pas, l’import la crée sans aucune traduction. S’il garde une catégorie locale, les traductions de celle-ci ne changent pas.
  - C-90 : une modification qui envoie seulement `fr` efface les autres langues de l’unité, de la catégorie ou de l’ingrédient importé.
- 2026-12-23 — Ces trois pertes ont été reproduites par les routes, sur `640c4cd683394edffb54fb90937e68289dc7fa54` avec les modifications enregistrées ensuite dans `6ec0555d4b34fc84ddfb6feb455eeb9cc423a2be`. Pour C-89, la perte à la création est reproduite. Le cas d’une catégorie locale gardée est lu dans le code. Leur effet dans l’interface est déduit du code. Leur présence sur `develop` est aussi déduite, pas mesurée. Aucune base réelle n’a été examinée.
- 2026-12-23 — `develop` intégré par fusion à `bce340d98733076d9e7b7dcef72d5ea9d4754ee1`, sans conflit. Il n’a changé aucun fichier de code de l’import ni de l’export.
- 2026-12-23 — Contrôle navigateur sur `05f4ecef20a9197e68e00d6b7d7030fc79ade18c`, avec une pile isolée et un parcours temporaire, non versionné. Neuf résultats sur neuf : la connexion et huit parcours, en français et en anglais, à 375 × 812 et 1280 × 720. Une recette avec d’autres langues est importée, exportée à l’identique, puis réimportée sans nouvelle ligne de stock. Un invité n’obtient ni les notes ni les bouteilles préférées. Avec un facteur négatif, les lignes 1 et 3 sont nommées et lisibles, et rien n’est écrit, ni à l’aperçu ni à la confirmation. Huit captures regardées. 377 requêtes sur 600, aucun 429.
- 2026-12-23 — Limites de ce contrôle : Chromium de bureau aux deux tailles, sans tactile ni mode mobile, ni Safari ni Firefox. Le refus de la confirmation est vérifié par la route, l’assistant s’arrêtant déjà à l’aperçu.
- 2026-12-23 — `verify.mjs C-84 --targeted` réussi sur `05f4ecef20a9197e68e00d6b7d7030fc79ade18c` : 29 commandes, aucun test ignoré, profils ordinateur et téléphone. La vérification complète porte sur le commit qui clôt cette fiche. Son résultat est dans la [PR 400](https://github.com/Lulu300/carta-cocktail/pull/400).
- Notes de version : une recette exportée avec des noms traduits dans une autre langue que le français ou l’anglais peut être réimportée sans perdre ces noms. Aucune action requise, pas de `breaking: true`.
