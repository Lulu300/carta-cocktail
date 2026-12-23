---
id: C-88
title: "Importer deux ingrédients dont les noms ne diffèrent que par la casse"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [C-84]
touches: [backend/src/services/cocktail/importReferences.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/routes/cocktails.ts, backend/src/validation/cocktailImport.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/importWizard.ts, frontend/src/components/import/, backend/src/i18n/, frontend/src/i18n/locales/admin/, backend/src/mcp/catalog.ts, backend/src/mcp/__snapshots__/tools.json, docs/plan/tasks/C-92-import-stock-unit-conversion.md]
sources: []
branch: feature/C-88-recipe-ingredient-case-collision
pr: 405
---

## Contexte

Constat fait pendant [C-84](C-84-export-legacy-values.md). Deux ingrédients peuvent s’appeler `Lime` et `lime` : seul le nom exact est unique, règle confirmée par [C-19](C-19-imports-case-insensitive-names.md).

## Problème constaté

**Reproduit par les routes.** Une recette utilise 1 `Lime` et 2 `lime`.

1. L’export donne les deux noms.
2. L’aperçu du fichier ne propose qu’un ingrédient, `lime`, reconnu.
3. La confirmation répond 201. La recette importée contient 1 `lime` et 2 `lime`. `Lime` est perdu sans message.

**Déduit du code.** Cause : `collectImportReferences` range les ingrédients par nom en minuscules, donc le dernier remplace le premier. Les choix envoyés à la confirmation utilisent la même clé, dans l’API et dans l’assistant. Le parcours n’a pas été essayé dans l’interface.

C-84 augmente l’exposition : un fichier avec d’autres langues était refusé et peut maintenant atteindre cette perte. La fréquence n’a pas été mesurée.

**Non essayé.** Deux unités `CL` et `Cl` d’une base antérieure à C-07 passent par le même regroupement. Le facteur de conversion pourrait alors changer.

**Catégories, lu dans le code, non essayé.** `importCategoryCollision` ne refuse le fichier que si les graphies trouvent deux enregistrements existants différents. Sur une base vide, `Rum` et `RUM` n’en trouvent aucun. Elles sont réunies en une seule catégorie, sans refus ni message. [C-07](C-07-schema-integrity.md) interdit deux catégories qui ne diffèrent que par la casse, donc la réunion peut être voulue. Son silence reste à examiner.

## Révisions

- Sonde temporaire par les routes : `640c4cd683394edffb54fb90937e68289dc7fa54` avec des modifications locales, pas un commit propre. Ces modifications ont été enregistrées ensuite. Le code sondé est donc, par déduction, celui de `6ec0555d4b34fc84ddfb6feb455eeb9cc423a2be`.
- Le regroupement est identique dans `110af1df1dcd02dfbb7ca6aea872215f298a7b27` : comparaison du code, pas une mesure.
- `develop` (`0b31d8898e2bd6bf3ef76604630f9104c96391c9`) n’a pas été mesuré. La présence du défaut y est déduite, car [D-72](D-72-closing-front-matter-delimiter.md) ne touche pas ces fichiers.

## Ce qu'il faut faire

1. Garder une référence et un choix par graphie quand deux ingrédients du fichier ne diffèrent que par la casse.
2. Garder les clés actuelles pour les fichiers sans collision, afin que les clients existants fonctionnent.
3. Essayer le cas des unités. Le corriger ici ou refuser le fichier en nommant les lignes.
4. Essayer `Rum` et `RUM` sur une base vide et fixer le résultat par un test. Si la réunion change une donnée, la signaler à l’aperçu.

## Critères d'acceptation

- [x] Une recette qui utilise `Lime` et `lime` est importée avec ses deux ingrédients, existants ou à créer.
- [x] Un client qui n’envoie qu’un choix pour deux graphies reçoit un refus explicite et rien n’est écrit.
- [x] Aucune collision d’unités ou de catégories ne change une donnée sans message.
- [x] Un fichier sans collision garde le même aperçu et la même confirmation.

## Tests à ajouter ou adapter

Tester l’aller-retour par les routes, puis l’assistant avec les deux lignes. Ajouter la collision d’unités et celle de catégories, sur une base vide puis avec deux enregistrements existants. Vérifier les messages en français et en anglais.

## Points d'attention

- Ne pas rendre les noms d’ingrédients uniques à la casse près.
- [C-65](C-65-names-unicode-normalization.md) décrit une limite voisine sur les formes Unicode. Elle ne couvre pas la casse.
- Coordonner avec [C-86](C-86-moved-preference-reimport.md), qui touche les mêmes fichiers.

## Journal

- 2026-12-23 — Créée pendant C-84 à partir d’une sonde par les routes. L’assistant a été lu, pas essayé.
- 2026-12-23 — Reproduit par les routes sur `9b6dad2322909aeda93709a7eabc9402559e05c6`, commit propre, avec une sonde temporaire non versionnée. Les choix envoyés sont ceux que l’assistant enverrait sans modification. Chaque cas est essayé dans les deux ordres. Le code de l’import est celui que [C-84](C-84-export-legacy-values.md) a livré.
  - Ingrédients : `Lime` et `lime` deviennent un seul ingrédient, le dernier du fichier, avec un 201. Même résultat sur une base vide, avec les deux en stock, avec `Lime` seul et avec `LIME` seul.
  - Unités : `CL` à 10 ml et `Cl` à 100 ml deviennent une seule unité, avec un 201. 1 `CL` devient 1 `Cl`, donc 100 ml au lieu de 10. Même perte quand les deux unités sont en stock. Avec `CL` seul en stock, c’est `Cl` qui passe à 10 ml.
  - Catégories : sur une base vide, `Rum` et `RUM` deviennent une catégorie avec le type et les traductions de la dernière, sans message. Avec les deux en stock, le fichier est déjà refusé.
- 2026-12-23 — Ingrédients : chaque graphie garde sa référence et son choix. Dans ce seul cas, la référence de l’aperçu porte `key`, le nom exact, à reprendre dans `resolutions.ingredients`. Seule la ligne de stock du même nom exact est proposée. Sinon `Lime` seul en stock absorberait encore `lime`. Un choix manquant pour une des graphies donne un 400 `importIngredientSpellings`, avant toute écriture. L’administrateur peut toujours associer les deux au même ingrédient, par deux choix explicites.
- 2026-12-23 — Unités : le fichier est refusé, à l’aperçu et à la confirmation, avec les lignes et les abréviations, quand les facteurs de conversion diffèrent ou quand chaque graphie a son unité en stock. Raison : [C-07](C-07-schema-integrity.md) interdit d’en créer deux, et en garder une changerait les quantités. Un facteur donné sur une seule des graphies compte comme une différence. Si le facteur est le même et le stock sans conflit, une seule unité sert toutes les lignes et l’aperçu le dit.
- 2026-12-23 — Catégories : la réunion voulue par C-07 est gardée, ainsi que le refus quand les deux sont en stock. L’aperçu donne maintenant les graphies réunies et les champs dont une valeur du fichier n’est pas reprise (`merged`). L’assistant l’affiche, même quand la catégorie est reconnue. Un client de l’API qui confirme sans aperçu ne reçoit pas cet avis.
- 2026-12-23 — Fichiers sans collision : aperçus et confirmations comparés avant et après, identiques hors identifiants et dates, sur une base vide et avec des lignes d’une autre casse en stock.
- 2026-12-23 — Limites. Une même abréviation écrite à l’identique avec deux facteurs garde le dernier, comme avant : ce n’est pas une collision de casse, et un export ne produit pas ce fichier. Les formes Unicode restent celles de [C-65](C-65-names-unicode-normalization.md). C-86 et C-89 ne sont pas touchées.
- 2026-12-23 — Extension de `touches` : `frontend/src/types/importWizard.ts`, la vue de l’assistant sur les références, qui doit connaître `merged`.
- 2026-12-23 — Phase légère seulement : tests ciblés des deux paquets. Restent l’intégration de la dernière base, le contrôle navigateur, la vérification complète et la relecture.
- 2026-12-23 — Relecture de `ba97d1887ae42404e6a25dca2d5ef32fe1c6591c` : changements demandés. Les deux constats ont été reproduits par les routes sur ce commit avant toute correction.
  - Conversion : `CL` et `Cl` valent 10 ml dans le fichier, `cl` vaut 100 ml ou n’a pas de facteur en stock. L’import répondait 201 avec l’unité du stock, sans le dire. Même résultat avec un choix de création, une abréviation modifiée ou une autre unité choisie.
  - Choix contradictoires : deux clés pour une même unité ou catégorie réunie. La dernière envoyée gagnait, donc le résultat dépendait de l’ordre.
- 2026-12-23 — Conversion : l’aperçu donne `merged.stockConversion` quand l’unité reconnue ne convertit pas comme le fichier. L’assistant montre les deux conversions et suit le choix de l’administrateur, y compris une autre unité ou une abréviation modifiée qui existe déjà. C’est un avertissement, pas un refus. Un facteur absent compte comme « aucune conversion », donc il diffère d’un facteur en stock.
- 2026-12-23 — Choix contradictoires : 400 `importConflictingChoices`, avant toute écriture, quand les clés d’une unité ou catégorie réunie ne demandent pas la même chose. Des choix identiques sont acceptés. Deux créations sont comparées telles qu’envoyées : deux abréviations qui ne diffèrent que par la casse sont donc refusées. Sans collision dans le fichier, la dernière clé gagne toujours, comme avant. `bottleChoiceReader` refuse déjà deux clés pour une même bouteille, même identiques. Il reste inchangé.
- 2026-12-23 — Documentation : la route de confirmation cite le refus des unités et des choix contradictoires. Elle dit que sa réponse ne signale ni les réunions ni l’écart de conversion, donc qu’il faut passer par l’aperçu. L’aperçu explique `key` et `merged`.
- 2026-12-23 — Extensions de `touches` : `backend/src/mcp/catalog.ts`, car l’outil d’aperçu laissait croire que l’import pouvait se terminer par un outil, alors que la confirmation passe par l’API ou le Code Mode ; [C-92](C-92-import-stock-unit-conversion.md), créée pour le même écart de conversion sans collision, antérieur à cette tâche et laissé inchangé.
- 2026-12-23 — Un contrôle navigateur est écrit mais pas exécuté : anglais et français, 375 et 1280 px. Environ 44 requêtes, d’après la lecture du code. La visibilité des avis dans la zone défilante n’est donc pas encore constatée. Restent aussi la dernière base, la vérification complète et une nouvelle relecture.
- 2026-12-23 — Deuxième relecture, favorable sur le code de `66aa25ef073d6d16247575a2641a722b0bfe2d39`. Deux limites, **lues dans le code, non essayées**. Elles existent déjà dans `9b6dad2322909aeda93709a7eabc9402559e05c6` et ne sont pas changées ici.
  - Unité renommée comme une autre du même import. `CL` et `Cl` sont réunis à 10 ml et `oz`, à 30 ml, est aussi à créer. Si l’administrateur renomme la première en `oz`, elle est créée avec 10 ml, puis les lignes `oz` la réutilisent : 1 `oz` vaut 10 ml au lieu de 30. Si `oz` vient d’abord dans le fichier, ce sont les lignes `CL` et `Cl` qui prennent 30 ml. Aucun avis, car l’assistant ne compare qu’avec le stock. La limite vaut pour deux unités quelconques, sans collision de casse.
  - Création par l’API avec des champs absents. Le nom et l’abréviation absents viennent du fichier, pas les autres champs. Sans `conversionFactorToMl`, l’unité est créée sans conversion. Sans `type`, la catégorie est `SPIRIT`. Sans `desiredStock`, elle prend la valeur par défaut de la base, 1. Sans `nameTranslations`, rien n’est repris. L’assistant envoie toujours ces champs, préremplis avec ceux du fichier. Il n’a pas de champ pour le facteur d’une unité à créer : seul un client de l’API peut en envoyer un autre que celui du fichier, sans avis.
- 2026-12-23 — Avis de l’assistant corrigé. **Reproduit par un test du composant** sur `66aa25ef073d6d16247575a2641a722b0bfe2d39`, pas dans un navigateur : après un clic sur « Créer » pour `RUM` alors que `Rum` est en stock, l’avis disait que les valeurs de `RUM` sont importées et le champ disait que la ligne existante est utilisée telle quelle. Même contradiction pour une unité, en français et en anglais. L’avis suit maintenant la règle du champ (`existingRowFor`) et ne parle des valeurs du fichier que si une ligne est créée. L’import et le contrat ne changent pas.
- 2026-12-23 — Limites de cet avis, fixées par des tests. Tant que les listes ne sont pas chargées, l’assistant ne sait pas si le nom existe : l’avis annonce encore les valeurs du fichier et le champ ne dit rien. Quand plusieurs lignes du stock portent le nom à la casse près, l’avis reste aussi, mais le champ est en erreur et l’import est bloqué.
- 2026-12-23 — `develop` intégrée jusqu’à `cf84aac36f2b8c5759bbd6fd73ae27ca17045ea6`, fusion `4d79733da99c191ddb29f89a995b146a77e7b8b5`, sans conflit.
- 2026-12-23 — Contrôle navigateur **mesuré sur cette fusion**, un seul lancement, Chromium, anglais et français, 375 × 812 et 1280 × 720. Connexion et deux parcours réussis, import enregistré comme attendu, aucune violation axe sur 32 analyses.
  - Quota : 51 requêtes sur 600, aucun 429. L’estimation de départ était de 44, puis de 47 après un nouveau comptage avec la connexion.
  - **Alerte** : en français à 375 px, l’avis de conversion est entièrement caché à l’ouverture de l’étape, alors que « Suivant » est actif et qu’un message vert dit que tout est résolu. Il est visible en entier dans les trois autres cas. Le nom d’unité du test, long et aléatoire, occupe 10 lignes à côté du badge et aggrave le cas. Un autre nom long, un écran plus bas ou une unité plus loin dans la liste peut aussi cacher l’avis.
- 2026-12-23 — Avis rendu visible. La conversion passe avant les graphies réunies. Quand l’import peut continuer malgré un écart sur une unité réunie, un avertissement court remplace le message vert au-dessus de la liste. Il suit la même règle que la ligne (`mergedConversionGap`), donc aussi un changement de choix. Un choix incomplet, une quantité à corriger ou une bouteille en double passent avant lui. Le contrat, l’action de « Suivant », le résumé final et les fichiers sans collision ne changent pas.
- 2026-12-23 — Ce nouveau code est testé par composants, **pas encore mesuré dans un navigateur** : les mesures ci-dessus portent sur la fusion, avant ce correctif. Le prochain contrôle garde les mêmes noms longs et ajoute une unité plus loin dans la liste et un changement de choix. Prévision : 57 requêtes. Restent aussi la vérification complète et une nouvelle relecture.
- 2026-12-23 — Avertissement **mesuré dans un navigateur** sur `45e841be46e0808d839ba13701d51acb0a0c6f8e` : un seul lancement, Chromium, anglais et français, 375 × 812 et 1280 × 720. Connexion et deux parcours réussis, import enregistré comme attendu, aucune violation axe sur 36 analyses. Quota : 57 requêtes sur 600 pour tout le lancement, comme prévu, aucun 429.
  - À l’ouverture de l’étape, avant tout défilement, l’avertissement au-dessus de la liste est visible en entier dans les huit cas, sans message vert, avec « Suivant » actif.
  - Unité réunie en tête de liste : l’avis de conversion est visible en entier dans les quatre cas. En français à 375 px, il l’est sur ses 5 lignes, mais la phrase sur les graphies réunies ne montre que 2 lignes sur 6. Le reste demande un défilement.
  - Unité réunie après deux unités à créer : l’avis de détail est entièrement hors de la vue dans les quatre cas, de 298 à 520 px plus bas. Seul l’avertissement au-dessus de la liste prévient alors.
  - Changement de choix : avec une unité de même conversion, les deux avertissements partent et le message vert revient. Avec l’unité d’origine, l’avertissement revient.
- 2026-12-23 — Limites de ce contrôle : un seul moteur, deux tailles, une exécution. Les ouvertures n’ont pas eu d’analyse axe séparée, mais l’avertissement était affiché pendant celles de l’étape. Il ne nomme pas l’unité et le résumé final ne le répète pas.
- 2026-12-23 — Limite de l’API, inchangée : un client qui confirme directement, sans aperçu, ne reçoit aucun avis sur une réunion ou un écart de conversion. La route de confirmation le dit et renvoie à l’aperçu. Les refus, eux, valent aussi à la confirmation. L’écart de conversion sans collision de casse reste dans [C-92](C-92-import-stock-unit-conversion.md), en attente d’une décision.
- 2026-12-23 — Phase finale. `develop` est toujours à `cf84aac36f2b8c5759bbd6fd73ae27ca17045ea6`, déjà intégrée : aucune autre fusion, et le code contrôlé dans le navigateur est celui de la tête finale. Moteur Docker privé (Colima, `colima-carta` `1a492a2c-72cd-4056-9e92-6b548bd3cb3e`). Relevé depuis un enfant de Node avant `verify` : socket privé, Node 26.15.0, yq 4.55.1, actionlint 1.7.12, shellcheck 0.12.0, Compose 5.5.0, Buildx 0.37.2.
- 2026-12-23 — `verify --targeted` réussi sur `45e841be46e0808d839ba13701d51acb0a0c6f8e`, arbre propre : 29 commandes, 2 508 tests du backend, 2 303 du frontend, Smoke, parcours `chromium` (29) et `mobile` (14), aucun test ignoré. Requêtes par lancement, sur 600 : 473 et 227, aucun 429.
- 2026-12-23 — Le `verify --full` porte sur la tête qui contient cette entrée : son bilan est reporté dans la PR.
- Notes de version : importing a recipe that uses two ingredients whose names differ only by case (`Lime` and `lime`) keeps both, instead of silently replacing one with the other. A file with two units that differ only by case is refused, naming the rows, when their conversions differ or when both exist in stock. When units or categories are merged for that reason, the import says so, and warns when the stock unit does not convert like the file. An API or Code Mode client that sends one choice for both ingredients now gets a 400 and must use the `key` given by the preview. One that sends different choices for merged units or categories gets a 400 too. Aucune action requise, pas de `breaking: true`.
