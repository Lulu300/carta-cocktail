---
id: C-89
title: "Garder les traductions d’une catégorie à l’import de bouteilles"
phase: C
lane: backend
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: [C-84]
touches: [backend/src/utils/bottlesImport.ts, backend/src/utils/bottlesImport.test.ts, backend/src/validation/bottleImport.ts, backend/src/routes/bottles.ts, backend/src/routes/bottles.test.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/components/import/, frontend/src/i18n/locales/admin/, docs/agents/backend.md, backend/src/services/importedTranslations.ts, backend/src/validation/common.ts, backend/src/validation/cocktailImport.ts, docs/plan/tasks/C-93-bottle-import-category-case-collision.md, docs/plan/tasks/C-94-bottle-export-unreadable-translations.md, docs/plan/tasks/E-101-bottle-import-long-names.md]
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

- [x] Une catégorie exportée avec une langue supplémentaire est recréée avec toutes ses langues.
- [x] Une traduction illisible est signalée avec sa ligne et la catégorie reste importable.
- [x] L’import de recettes garde les résultats de C-84.
- [x] Les formulaires refusent toujours les autres langues.

Limites du premier critère. Il est tenu pour une catégorie dont le nom est unique dans le fichier, sans tenir compte de la casse ni de la forme Unicode. Trois cas restent hors de cette fiche :

- Si le fichier contient `Rum` et `RUM`, une seule catégorie est créée et les valeurs de l’autre sont perdues sans avertissement. Ce défaut est antérieur. Il n’est ni corrigé ni accepté ici : [C-93](C-93-bottle-import-category-case-collision.md) attend une décision du propriétaire.
- Si le fichier contient deux noms qui ne diffèrent que par la forme Unicode, comme `Crème` composé et `Crème` décomposé, la même perte est possible. C’est une hypothèse déduite du code, qu’aucune sonde n’a reproduite. Elle n’est ni corrigée ni acceptée ici : elle fait partie des questions de [C-93](C-93-bottle-import-category-case-collision.md).
- Si la colonne des traductions est entièrement illisible en base, l’export écrit `null`. Le fichier ne contient plus rien à signaler. Ce défaut est antérieur et n’est ni corrigé ni accepté ici : [C-94](C-94-bottle-export-unreadable-translations.md) attend une décision du propriétaire. [C-91](C-91-export-unreadable-translations.md) ne traite que l’export des recettes.

Limite de la confirmation. Le serveur compare une langue hors formulaire au contenu de la même requête, pas au fichier d’origine ni à l’aperçu. Un client qui écrit la même langue aux deux endroits est accepté.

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
- 2026-12-23 — Premier essai de mutation (contrôle de langue retiré) fait sans journal ni SHA. Il ne compte pas comme preuve. Voir la reprise plus bas.
- 2026-12-23 — Phase légère seulement : tests ciblés des deux paquets, lancés avant le commit et sans SHA dans leurs journaux. Ils ne prouvent donc pas l’état du commit. Un contrôle navigateur est écrit mais ni exécuté ni vérifié par le compilateur : français et anglais, 375 et 1280 px. L’affichage de l’avis n’est donc testé que par composants. Restent la dernière base, ce contrôle, la vérification complète et la relecture indépendante.
- 2026-12-23 — Relecture intermédiaire de `c4907dbc9cdcfab49744094ebbf09b40a3e5b433` : favorable sur le fond, sans défaut bloquant ni régression. Suites ci-dessous.
- 2026-12-23 — Catégories `Rum` et `RUM` dans un même fichier : **mesuré par les routes** sur `8356391fbe0edeed10f75a00e8941b3129c86c43` et `c4907dbc9cdcfab49744094ebbf09b40a3e5b433`, en JSON et en ZIP, dans les deux ordres. Réunion, catégorie gardée et destination des bouteilles sont identiques avant et après C-89. La catégorie gardée conserve maintenant ses autres langues. Aucun cas ne régresse. La règle n’est pas modifiée ici.
- 2026-12-23 — Export de bouteilles : **mesuré par les routes**. Une colonne qui n’est pas du JSON, ou qui contient une liste, est exportée en `null` avec un 200. Seul le journal du serveur le dit. Une langue non textuelle dans un objet est écrite telle quelle, puis signalée à l’import. Comportement antérieur, inchangé.
- 2026-12-23 — Avis de l’assistant : un nom ou une langue sans espace se replie en entier (`wrap-anywhere`, comme l’import de recettes). Dans un ZIP qui contient `bottles.json` et `categories.csv`, deux avertissements peuvent avoir la même liste, la même ligne, le même champ et le même code. Reproduit par les routes. Leur clé React était donc la même : la liste utilise maintenant la position. Les deux restent affichés « Catégories, ligne 2 », avec le nom de la catégorie. La priorité de `categories.csv` ne change pas.
- 2026-12-23 — `translationsByCategory` ajoute au tableau au lieu de le recopier. Test de route ajouté : `Rhum` et `RHUM` en stock, `rhum` dans le fichier, création sous un autre nom avec toutes les langues.
- 2026-12-23 — Mutations reprises avec journaux, sur une copie du commit : sans le contrôle de langue, cinq refus échouent. Avec une recherche par le nouveau nom au lieu de la clé, trois tests échouent. Avec l’ancienne clé React ou sans le repli, le test correspondant échoue.
- 2026-12-23 — Extension de `touches` : la fiche C-93, demandée par la relecture pour suivre une limite hors des critères. Elle n’apporte aucun changement au produit. `responseContracts.test.ts` est un test associé.
- 2026-12-23 — Contrôle navigateur réécrit hors dépôt et vérifié par le compilateur, **pas exécuté** : français et anglais, 375 × 812 et 1280 × 720, avis seul puis après quatre lignes en erreur. La visibilité avant défilement n’est pas encore mesurée. Constat à la lecture du code : l’avis suit la liste des erreurs dans une zone défilante, il peut donc commencer sous la partie visible.
- 2026-12-23 — Base `692e9c20097b88c589e789277eb962b88596775a` (E-89) intégrée par un commit de fusion. Aucun fichier n’est modifié des deux côtés et les changements de C-89 sont les mêmes qu’avant.
- 2026-12-23 — **Portée.** C-89 corrige la perte à l’import, pour une catégorie dont le nom est unique dans le fichier. C-93 reçoit les questions sur les deux formes Unicode d’un nom et sur la confirmation directe par l’API sans aperçu. C-94, identifiant réservé par le coordinateur, reçoit la perte à l’export des bouteilles, mesurée pendant C-89. Les deux fiches sont bloquées et ne changent rien au produit.
- 2026-12-23 — Extension de `touches` : la fiche C-94, demandée par la relecture pour suivre une limite qui n’appartient ni à cette fiche ni à C-91.
- 2026-12-23 — Le contrôle navigateur privé a été réécrit hors dépôt : il mesure la visibilité avant défilement et la distingue d’une erreur de l’import. Il n’a toujours pas été exécuté.
- 2026-12-23 — Base `e493f7bc9f6cc08077f52768b5f56f88c278c7d3` (C-85) intégrée par un commit de fusion, sans fichier modifié des deux côtés.
- 2026-12-23 — **Contrôle navigateur en échec** sur `e7f5fecaccdca4171624ffe02610375bfbf874cc`, pour la visibilité seule. Un seul lancement, Chromium 159, français et anglais, 375 × 812 et 1280 × 720. Le résultat reste un échec, sans relance.
  - Après quatre lignes en erreur, avant tout défilement : à 375 px, aucune des deux lignes de l’avis n’est visible, et le titre français l’est à 75 %. À 1280 px en français, la première ligne est visible à 81,3 % et la seconde pas du tout. À 1280 px en anglais, tout est visible.
  - En français à 375 px, l’étape s’ouvre avec le dialogue défilé de 9 px, avec ou sans erreurs. Le défilement vaut 0 avant le clic sur « Suivant » et 9 au moment du clic.
  - « Suivant » est visible et actif sans défiler, et l’étape de confirmation ne répète pas l’avis. L’administrateur peut donc continuer sans voir les pertes. Non validé par le coordinateur.
  - Le reste est conforme dans les huit cas : avis lisible en entier après défilement, 12 contrôles axe, import, puis export avec le nouveau nom, le type, les quatre langues et la bonne catégorie pour chaque bouteille. 97 requêtes sur 600, aucun 429.
- 2026-12-23 — **Correctif, pas encore mesuré dans un navigateur** (`e8f152f251fa292c657b1cb6a35041bded8c8594`). L’avis des traductions illisibles passe avant la liste des erreurs. Si le fichier a les deux, le résumé en haut de la liste dit aussi combien de lignes sont écartées, avec le texte et le décompte de l’avis d’erreur. C’est un texte simple : l’alerte reste la seule annonce. Les raisons détaillées, les autres avertissements et ce qui bloque l’import gardent leur place. L’étape s’ouvre en haut du dialogue, dans cet assistant seulement et sans toucher au focus, qui relève d’[E-87](E-87-wizard-step-focus.md). Sans traduction illisible, le résumé et les avis restent les mêmes.
- 2026-12-23 — Tests de l’assistant en français et en anglais : traductions et erreurs ensemble, erreurs seules, traductions seules, fichier sans défaut, import bloqué. Joués sur les sources de `e7f5fecaccdca4171624ffe02610375bfbf874cc`, cinq échouent : l’ordre et l’import bloqué dans les deux langues, et le défilement. Ils passent avec le correctif. jsdom ne calcule pas la mise en page : la visibilité réelle reste à mesurer.
- 2026-12-23 — Extension de `touches` : la fiche [E-101](E-101-bottle-import-long-names.md), demandée par le coordinateur. Un nom de catégorie sans espace fait dépasser les cartes sous les avis. C’est un sujet distinct, sans changement ici.
- 2026-12-23 — Test ajouté dans `69a3567ae49fc3e16cd73503f72783fc3fe5b883` : revenir de la confirmation aux lignes ouvre aussi l’étape en haut du dialogue. L’aller était déjà testé.
- 2026-12-23 — **Contrôle navigateur réussi** sur `69a3567ae49fc3e16cd73503f72783fc3fe5b883`, base `e493f7bc9f6cc08077f52768b5f56f88c278c7d3`. Un seul lancement, avec le même contrôle et les mêmes seuils que pour `e7f5fecaccdca4171624ffe02610375bfbf874cc`, dont l’échec reste un échec. Chromium 159, français et anglais, 375 × 812 et 1280 × 720, avis seul ou avec quatre lignes en erreur.
  - **Mesuré à l’ouverture, avant tout défilement, dans les huit cas.** L’avis, son titre, ses deux lignes et « Suivant » sont visibles à 100 %, sans recouvrement. Avec les erreurs, l’avis n’était visible qu’à 34,7 % en anglais et 15,5 % en français à 375 px, et à 74,1 % en français à 1280 px.
  - En français à 375 px, le défilement du dialogue vaut 0 avant le clic, 9 au clic et 0 à l’ouverture. Il restait à 9 avant le correctif.
  - 12 analyses axe réussies. Les quatre imports, puis leurs exports, gardent le nouveau nom, le type, les quatre langues et la bonne catégorie pour chaque bouteille. 97 requêtes sur 600, aucun 429.
  - **Lu sur les captures, à part de la mesure.** Le rappel « 4 lignes écartées de l’import » du résumé est présent, lisible et entier dans les quatre cas avec erreurs, absent des quatre autres. Ce n’est pas le titre de l’alerte, qui porte le même texte sous l’avis des traductions.
  - **Limite [E-101](E-101-bottle-import-long-names.md), toujours présente sur ce commit.** Avec un nom de 80 caractères sans espace, les cartes dépassent en largeur. Avec puis sans erreurs, à 375 px : 377 et 379 px en anglais, 367 et 379 px en français. À 1280 px : 53 et 50 px en anglais, 44 et 45 px en français.
  - **Réserves visuelles, vues sur les captures seulement, cause et ancienneté non cherchées.** À 375 px, le champ ne montre que la fin du nouveau nom. L’écran final annonce trois bouteilles importées sans rappeler les quatre lignes écartées. En français à 1280 px, un retour à la ligne sépare parfois « : » ou le guillemet ouvrant de sa valeur dans les erreurs.
  - **Limites de la mesure.** Chromium de bureau seulement, sans écran tactile, ni Safari ni Firefox. Recouvrement testé en cinq points par élément. axe ne retient que les défauts sérieux et critiques.
- 2026-12-23 — `verify.mjs C-89 --targeted` réussi sur `69a3567ae49fc3e16cd73503f72783fc3fe5b883`, même base, Node 26.15.0 : 2 532 tests backend, 2 326 tests frontend, 384 tests de scripts et de support, aucun ignoré, Smoke, 30 parcours Chromium et 14 Pixel 7. Pics de 497 requêtes, dont une sans réponse, et de 225, sur 600 par minute, aucun 429. Pour Chromium, la marge n’est que de 3 sous le plafond de 500 fixé pour garder 100 requêtes libres. C-89 ne change aucun parcours : leur économie de requêtes relève d’[E-94](E-94-hidden-menu-row-contrast.md).
- 2026-12-23 — **Clôture.** Preuves des critères, par les tests de routes : une catégorie exportée en JSON est recréée avec toutes ses langues, une traduction illisible est signalée avec sa ligne en JSON et dans `categories.csv` et la catégorie est importée, les tests de C-84 sur l’import de recettes passent sans modification, et les formulaires refusent toujours les autres langues. Ce commit ne modifie que cette fiche. La vérification complète porte sur lui, pas sur le commit du contrôle ciblé. Son bilan, la CI et la relecture indépendante de la tête finale sont consignés dans la [PR #408](https://github.com/Lulu300/carta-cocktail/pull/408).
- Notes de version : une catégorie exportée avec des noms dans une autre langue que le français ou l’anglais garde ces noms à l’import de bouteilles. L’aperçu signale les traductions illisibles. Aucune action requise, pas de `breaking: true`.
