---
id: C-89
title: "Garder les traductions d’une catégorie à l’import de bouteilles"
phase: C
lane: backend
criticite: moyenne
effort: S
status: in-progress
owner: agent
depends_on: [C-84]
touches: [backend/src/utils/bottlesImport.ts, backend/src/utils/bottlesImport.test.ts, backend/src/validation/bottleImport.ts, backend/src/routes/bottles.ts, backend/src/routes/bottles.test.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/components/import/, frontend/src/i18n/locales/admin/, docs/agents/backend.md, backend/src/services/importedTranslations.ts, backend/src/validation/common.ts, backend/src/validation/cocktailImport.ts]
sources: []
branch: fix/C-89-bottle-import-category-languages
pr: 408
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
- 2026-12-23 — Perte **reproduite par les routes** sur `8356391fbe0edeed10f75a00e8941b3129c86c43`, commit propre, Node 26.15.0, avec une sonde temporaire non versionnée. Pour une catégorie `fr`, `en` et `de`, l’export JSON donne les trois langues. L’aperçu répond 200 avec `null`, sans avertissement, et la confirmation répond 201 sans aucune traduction. Même résultat pour `categories.csv` dans un ZIP. Une valeur `fr` numérique faisait aussi perdre `en` et `de`. La même sonde sur `c6364bce966470d11db80c9b60c5c81ebe7848ed` donne toutes les langues lisibles, et l’avertissement nomme la ligne et la langue.
- 2026-12-23 — Aperçu : toutes les langues dont la valeur est un texte sont proposées. Une valeur qui n’est pas un texte (nombre, `null`, liste, objet) est écartée seule, sans conversion. Un champ entier illisible donne `null`. Dans les deux cas, l’avertissement `unreadableTranslations` donne la liste, la ligne, le nom de la catégorie et, si elles sont connues, les langues. La catégorie reste importable.
- 2026-12-23 — Confirmation : `importedTranslations` est déplacée de `cocktailImport.ts` vers `services/importedTranslations.ts` et sert aux deux imports. Pour une catégorie à créer, une langue autre que `fr` ou `en` n’est acceptée que si `payload.categories` donne ce même texte pour la catégorie dont le nom en minuscules est la clé du choix. Le nom saisi par l’administrateur ne compte pas, donc renommer garde les langues. Sinon la réponse est 400 et rien n’est écrit, même si une catégorie existante aurait été utilisée.
- 2026-12-23 — **Portée du contrôle.** Le protocole est sans état, comme pour C-84 : rien n’est gardé entre l’aperçu et la confirmation. Le serveur compare donc le choix au reste de la même requête. Il détecte un choix qui contredit ce contenu. Il ne peut pas savoir si ce contenu vient d’un fichier, ni s’il a été modifié après l’aperçu : un client qui écrit la même langue aux deux endroits est accepté. Aucune persistance ni changement de schéma de base.
- 2026-12-23 — Noms qui ne diffèrent que par la casse dans le fichier (`Rum` et `RUM`) : ils partagent une seule clé de choix. Le texte de l’une ou l’autre est accepté, car l’assistant peut construire le choix à partir des deux.
- 2026-12-23 — Assistant : les traductions illisibles ont leur propre avis. L’avis existant dit que les valeurs sont « importées telles quelles », ce qui serait faux ici.
- 2026-12-23 — Extensions de `touches` : `services/importedTranslations.ts` pour partager la règle, `validation/common.ts` et `validation/cocktailImport.ts` pour partager aussi le schéma de lecture `ImportTranslations`, sans changement de l’import de recettes. `contracts/frontendTypes.ts` n’a pas eu besoin de changer. Le catalogue et l’instantané MCP ne changent pas.
- 2026-12-23 — Sans le contrôle de langue, les cinq tests de refus de l’import de bouteilles échouent.
- 2026-12-23 — Phase légère seulement : tests ciblés des deux paquets, réussis. Un contrôle navigateur est écrit mais ni exécuté ni vérifié par le compilateur : français et anglais, 375 et 1280 px. L’affichage de l’avis n’est donc testé que par composants. Restent la dernière base, ce contrôle, la vérification complète et la relecture indépendante.
- Notes de version : une catégorie exportée avec des noms dans une autre langue que le français ou l’anglais garde ces noms à l’import de bouteilles. L’aperçu signale les traductions illisibles. Aucune action requise, pas de `breaking: true`.
