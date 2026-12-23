---
id: C-89
title: "Garder les traductions d’une catégorie à l’import de bouteilles"
phase: C
lane: backend
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: [C-84]
touches: [backend/src/utils/bottlesImport.ts, backend/src/utils/bottlesImport.test.ts, backend/src/validation/bottleImport.ts, backend/src/routes/bottles.ts, backend/src/routes/bottles.test.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/components/import/, frontend/src/i18n/locales/admin/, docs/agents/backend.md]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [C-84](C-84-export-legacy-values.md). C-84 règle ce cas pour les recettes seulement.

## Problème constaté

**Reproduit par les routes.** Une catégorie porte `fr`, `en` et `de`.

1. L’export JSON des bouteilles donne les trois langues.
2. L’aperçu du fichier répond 200 avec `nameTranslations: null`, sans erreur ni avertissement.
3. La confirmation crée la catégorie sans aucune traduction. Le français et l’anglais sont perdus aussi.

**Lu dans le code et les tests.** La règle est volontaire. [C-10](C-10-bottles-import-robust.md) écarte des traductions que la confirmation refuserait, et un test la fixe pour une langue inconnue et pour une valeur non textuelle. Le défaut est la perte silencieuse.

Si la catégorie existe déjà et que l’administrateur la garde, ses traductions locales ne changent pas. L’assistant n’a pas été essayé.

C-84 augmente l’exposition : l’import d’une recette peut maintenant créer une catégorie avec d’autres langues. Un export puis un import de bouteilles peut ensuite les perdre. La fréquence n’a pas été mesurée.

## Révisions

- Sonde temporaire par les routes : `640c4cd683394edffb54fb90937e68289dc7fa54` avec des modifications locales, pas un commit propre. Ces modifications ont été enregistrées ensuite. Le code sondé est donc, par déduction, celui de `6ec0555d4b34fc84ddfb6feb455eeb9cc423a2be`.
- L’import de bouteilles est identique dans `110af1df1dcd02dfbb7ca6aea872215f298a7b27` : comparaison du code, pas une mesure.
- `develop` (`0b31d8898e2bd6bf3ef76604630f9104c96391c9`) n’a pas été mesuré. La présence du défaut y est déduite, car [D-72](D-72-closing-front-matter-delimiter.md) ne touche pas ces fichiers.

## Ce qu'il faut faire

1. Lire toutes les langues textuelles du fichier et les proposer à l’aperçu.
2. À la confirmation, reprendre la règle de C-84 : une langue hors formulaire n’est acceptée que si le fichier la donne. Partager `importedTranslations`, aujourd’hui privée dans `cocktailImport.ts`, au lieu de la copier. Le comportement de l’import de recettes ne change pas.
3. Signaler sur la ligne une traduction illisible au lieu de l’écarter sans le dire.

## Critères d'acceptation

- [ ] Une catégorie exportée avec une langue supplémentaire est recréée avec toutes ses langues.
- [ ] Une traduction illisible est signalée avec sa ligne et la catégorie reste importable.
- [ ] L’import de recettes garde les résultats de C-84.
- [ ] Les formulaires refusent toujours les autres langues.

## Tests à ajouter ou adapter

Aller-retour par les routes. Remplacer le test « drops translations the confirmation would refuse, and keeps the category ». Couvrir le JSON et la liste des catégories en CSV.

## Points d'attention

- Le fichier CSV des bouteilles ne contient pas de traductions : rien à changer pour lui.
- La confirmation reçoit le contenu de l’aperçu, pas le fichier d’origine. Définir sur quoi porte le contrôle du point 2.

## Journal

- 2026-12-23 — Créée pendant C-84 à partir d’une sonde par les routes. L’assistant n’a pas été essayé.
