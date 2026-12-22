---
id: C-83
title: "Simplifier les choix de bouteilles à l’import d’une recette"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [C-71]
touches: [backend/src/services/cocktail/cocktailImport.ts, backend/src/services/cocktail/importReferences.ts, frontend/src/components/import/, e2e/tests/recipe-import.spec.ts, docs/plan/tasks/E-86-folded-row-required-choice.md, docs/plan/tasks/E-87-wizard-step-focus.md]
sources: []
branch: feature/C-83-recipe-import-bottle-resolution
pr: 389
---

## Contexte

La [PR #359](https://github.com/Lulu300/carta-cocktail/pull/359) de [C-71](C-71-recipe-import-identity.md) distingue les bouteilles homonymes par catégorie et par occurrence. Un choix explicite peut réutiliser un stock ou une création antérieure. La confirmation relit les correspondances dans la transaction car le stock a pu changer depuis l’aperçu.

## Problème constaté

La fonction `resolveBottles` vérifie les anciennes clés, lève les ambiguïtés, contrôle les catégories et exécute les actions sur le stock. Côté assistant, l’état de sélection, les suggestions et les conditions de rendu se recoupent. Cette concentration de règles complique la comparaison entre ce qui est proposé à l’administrateur et ce que la confirmation accepte.

Entre `2f5ad777f6f7cb58169bb455330bb38901af1741` et `8c5ee3b7b0d524b117b56f1c71eb3fbfd2e31026`, la mesure de complexité sur l’arbre syntaxique donne les résultats suivants.

| Fonction | Avant | Après |
| --- | ---: | ---: |
| `resolveBottles` | absente | 35 |
| `ImportEntityRow` | 25 | 35 |
| `importCocktailReducer` | 17 | 24 |

Les deux scores de 35 sont les plus élevés relevés dans le dépôt. Ces mesures orientent la relecture. Elles ne fixent aucun seuil de validation.

## Ce qu'il faut faire

1. Décrire les cas de correspondance et les sorties observées avant la modification. Prioriser la séparation des validations de choix et des actions de `resolveBottles`. Garder la relecture groupée des stocks et des catégories, les créations et les contrôles de confirmation dans la même transaction.
2. Examiner les conditions de sélection et de rendu de `ImportEntityRow` et les transitions de `importCocktailReducer`. Réutiliser les règles existantes lorsque cela clarifie les décisions. Justifier les parties laissées intactes et éviter de déplacer toute la complexité dans une seule fonction auxiliaire.
3. Rejouer les mêmes cas et comparer les résultats, le nombre de lectures et le [rapport de maintenabilité](../../agents/quality.md) entre la base et la tête. Consigner au Journal le gain de lisibilité constaté et les écarts éventuels.

## Cas observés sur la base

Relevés sur `75682280` avant toute modification, puis rejoués à l’identique. « Automatique » désigne un choix envoyé sans `explicit`.

| Cas | Aperçu | Confirmation |
| --- | --- | --- |
| Une bouteille du même nom dans la catégorie | Correspondance | Accepte cette bouteille. Une autre bouteille de la catégorie demande un choix explicite. |
| Homonymes dans deux catégories | Une correspondance par ligne | Accepte les clés de ligne. L’ancienne clé par nom est refusée comme ambiguë. |
| Homonymes dans la même catégorie, ou même nom sur plusieurs lignes | Ambigu | Exige un choix explicite par occurrence, y compris pour réutiliser la même bouteille. |
| « Rum » et « RUM » en base, fichier « rum » | Ambigu | Refuse toute bouteille tant que la catégorie n’est pas choisie, même un choix explicite ou une omission. |
| Fichier qui désigne à la fois « Rum » et « RUM » | Refus `importCategoryCollision` | Même refus, quels que soient les choix. |
| Aucune bouteille du même nom | À créer | Crée la bouteille. Une ligne suivante de la même catégorie peut la réutiliser. |
| Bouteille ajoutée ou renommée après l’aperçu | — | Un choix automatique périmé est refusé comme ambigu. |
| Bouteille supprimée, choix absent ou incomplet | — | Refus `importUnresolved` avec la ligne et le nom. |
| Omission explicite | — | La ligne se rabat sur sa catégorie, la préférence est retirée. |
| Deux préférences identiques sur une ligne | Ambigu | Refus `importDuplicatePreference`. |
| Deux formats de clés à la fois, ou deux anciennes clés égales à la casse près | — | Refus comme ambigu, même pour une omission. |

Les lignes sont vérifiées et appliquées dans l’ordre du fichier. La première en défaut donne l’erreur, que le refus vienne d’un contrôle ou de la base de données.

## Critères d'acceptation

- [x] Les validations et les actions sont identifiables séparément. La confirmation reste atomique et ne fait aucune requête de recherche par ligne.
- [x] À données et choix identiques, l’aperçu, les identifiants relus, les créations et les erreurs traduites gardent le comportement de C-71. Les fichiers v1 et les anciennes clés non ambiguës restent acceptés.
- [x] L’assistant conserve les choix explicites et recalcule les suggestions après changement de catégorie. L’actualisation de la recette courante préserve les autres choix du lot, les libellés accessibles, le focus et la navigation au clavier. Coché comme une non-régression : le focus perdu après « Actualiser » l’était déjà avant et n’est pas rétabli ici (voir le Journal et [E-87](E-87-wizard-step-focus.md)).
- [x] La comparaison avant et après couvre les cas ci-dessous et explique l’effet des changements sur la complexité des fonctions concernées.

## Tests à ajouter ou adapter

- Backend sur SQLite et relecture par API. Comparer les homonymes de catégories identiques ou distinctes, les anciennes catégories « Rum » et « RUM » et la forme ambiguë « rum ». Couvrir les usages répétés volontaires, la réutilisation d’une création, l’omission explicite et le refus d’une préférence en double. Un stock ajouté ou renommé après l’aperçu doit être revérifié. Une erreur tardive doit annuler toutes les écritures. Comparer les lectures pour une puis plusieurs lignes.
- Frontend et parcours d’import. Vérifier les choix proposés ou obligatoires, un changement manuel de catégorie, l’actualisation d’une recette dans un lot et la conservation des autres sélections. Vérifier les états accessibles et rejouer le parcours Playwright avec le lanceur isolé.

## Points d'attention

Conserver le format d’export v1, les contrats et l’ordre des erreurs. Ne pas déduire une identité d’un identifiant interne provenant d’une autre base. Éviter les changements de comportement et les corrections fonctionnelles sans fiche distincte.

## Journal

- 2026-12-13 · Fiche ouverte pendant la validation du lot de D-65. Le rapport global signale huit fonctions nouvelles ou modifiées dans l’import, dont les trois fonctions ci-dessus. La relecture a comparé les scores sur les deux commits. Aucune modification du code d’import dans D-65.
- 2026-12-22 — PR #389, phase légère. Mesures faites sur `75682280` avant toute modification, puis sur `ff1738e8` avec les mêmes scripts. Les sorties sont identiques octet pour octet : 91 aperçus et 20 020 confirmations sur SQLite (réponses, bases relues, nombre de requêtes), 20 000 actualisations de recette et 1 408 rendus de ligne avec 8 231 actions. Aucun refus n’a laissé d’écriture. Les lectures ne dépendent pas du nombre de lignes : 6 à l’aperçu et 20 à la confirmation pour 1, 2, 10 ou 40 lignes, avant comme après.
- 2026-12-22 — Serveur. `resolveBottles` relit les stocks une fois, puis demande pour chaque occurrence une action à `checkBottleChoice`, qui ne lit et n’écrit rien, et l’applique. Les contrôles restent ligne par ligne. Tout vérifier avant la première écriture changerait l’erreur renvoyée quand la base refuse une création sur une ligne antérieure. Un nouveau test fixe cet ordre.
- 2026-12-22 — Assistant. Les règles de sélection passent dans `entitySelection.ts` et le formulaire de création dans `ImportCreateFields.tsx`. Dans le réducteur, l’actualisation d’un aperçu a sa propre fonction. Le HTML, les libellés, le focus et les choix émis sont inchangés.
- 2026-12-22 — Complexité avec la règle du [rapport](../../agents/quality.md) : `resolveBottles` de 35 à 5, `ImportEntityRow` de 35 à 14, `importCocktailReducer` de 25 à 18. Les fonctions extraites restent à 10 ou moins (`checkBottleChoice` 10, `checkNewBottle` 8, `ImportCreateFields` 7). Le rapport passe de 93 à 92 constats en production, sans nouveau doublon. Les scores restants viennent de l’affichage conditionnel et des douze actions du réducteur, que d’autres découpages disperseraient. La fiche annonçait 24 pour le réducteur, la base actuelle donne 25.
- 2026-12-22 — Laissés intacts. `matchBottles` et la collecte dans `importReferences.ts`, déjà partagés par l’aperçu et la confirmation. `recipeBottleChoices.ts` et `ImportStepResolve.tsx`, qui recalculent les suggestions après un changement de catégorie : [C-86](C-86-moved-preference-reimport.md) devra sans doute y revenir. La préférence déplacée garde le refus actuel, en attente du propriétaire.
- 2026-12-22 — Les nouveaux tests passent aussi sur le code de la base, sauf ceux du nouveau module. Quatorze altérations volontaires du code sont toutes détectées, dont une après l’ajout d’un cas. Le parcours Playwright ajouté (lot ZIP, changement de catégorie, homonyme apparu, actualisation, clavier) est écrit et typé, mais pas encore exécuté.
- 2026-12-22 — Constat hors périmètre, déjà présent sur la base et non corrigé : une ligne repliée car reconnue reste repliée si elle devient ambiguë, par exemple quand la liste des bouteilles arrive après l’aperçu actualisé. Son badge « Choix requis » reste visible et le bouton Suivant est bloqué. Suivi dans E-86.
- 2026-12-22 — Relecture favorable sur le fond pour `45621873`, transcrite dans la PR et caduque depuis les commits suivants. Sur ce commit, la CI est verte et le parcours ajouté est passé en 2,4 s (run 51175408619) : 29/29 sur ordinateur et 14/14 sur téléphone, 467 et 228 requêtes sur 600, aucun 429. Le coût propre à ce parcours reste à lire dans le rapport par parcours.
- 2026-12-22 — Tests ajoutés après la relecture, sans changement de l’application : création envoyée sous une autre catégorie de la recette, bouteille choisie alors que la catégorie du fichier n’existe pas en stock, fichier sans catégorie, choix incomplets acceptés par le contrat (`use_existing` sans identifiant, `create` sans données). Quand le fichier nomme une catégorie absente du stock, la comparaison des noms ne peut que refuser : une bouteille d’une catégorie de ce nom l’aurait fait reconnaître.
- 2026-12-22 — Preuve pour les tests ajoutés ou complétés par C-83 : les cinq fichiers applicables à la base, lancés tels qu’en `00b247a3` sur les sources extraites de `75682280` puis de `00b247a3`, donnent les mêmes 152 tests réussis (80 backend, 72 frontend). Les tests de `entitySelection.ts` ne s’appliquent pas à la base. Dix-huit altérations volontaires sont désormais détectées.
- 2026-12-22 — Portée du troisième critère. Il est vérifié comme une non-régression : le focus et la navigation au clavier sont les mêmes qu’avant. Le focus reste sur le contrôle utilisé dans une ligne. **Il ne survit pas à « Actualiser les correspondances »** : dans jsdom, il passe sur `BODY`, avant comme après C-83. Le parcours relève désormais l’élément actif après l’actualisation sans imposer de résultat. Il échoue si un arrêt de Tab sort de la fenêtre, et vérifie Entrée et Espace sur la ligne. La bouteille y est choisie par `selectOption`, pas au clavier. Ce nouveau parcours attend la CI.
- 2026-12-22 — Extension des `touches` à deux fiches, pour suivre sans les corriger ici deux constats antérieurs à C-83 : [E-86](E-86-folded-row-required-choice.md) pour la ligne qui reste repliée, en attente du propriétaire, et [E-87](E-87-wizard-step-focus.md) pour le focus lors des changements d’étape.
- 2026-12-22 — Reste à faire dans le créneau : intégrer la dernière base, exécuter les parcours avec le lanceur isolé et lire le coût du nouveau, lancer la vérification complète, puis cocher les critères.
- 2026-12-23 — Phase finale. `develop` intégré à `1c0f973f` par le commit de fusion `2d2a1039`, sans conflit. Le backend est identique entre l’ancienne et la nouvelle base, et le code applicatif de C-83 n’a pas changé depuis `ff1738e8` : les comparaisons du serveur restent valables. E-83 a modifié `api.ts`, `refusalDetails.ts` et les textes de l’administration, utilisés par l’assistant. Les sondes de l’assistant (lignes, actualisations, focus, lignes repliées) ont donc été rejouées sur `1c0f973f` et sur `2d2a1039`. Leurs sorties sont identiques entre elles et à celles de `75682280`.
- 2026-12-23 — Focus dans Chromium. Le parcours durci est passé dans la CI sur `f4bee8ab` (run 51177607461, job 158063429203), au format ordinateur, puis dans la vérification ciblée. Dans les deux cas, l’élément actif est `BODY`, hors de la fenêtre, après la confirmation refusée et après « Actualiser les correspondances ». Les arrêts de Tab contrôlés ensuite restent tous dans la fenêtre. C-83 garde donc le comportement antérieur, sans le corriger. Rétablir le focus relève d’E-87.
- 2026-12-23 — Vérification ciblée réussie sur `2d2a1039` avec Node 26.13.1 : 2 402 tests backend, 2 116 tests frontend, 342 tests de scripts sans aucun ignoré, Smoke, Playwright 29/29 sur ordinateur et 14/14 sur téléphone, sans 429. Il reste au moins 127 et 376 requêtes sur 600, au-dessus des 100 de réserve. Quatre lectures du menu public sans réponse sont comptées dans ce reste.
- 2026-12-23 — Coût propre du nouveau parcours, lu dans le rapport du lanceur : 32 requêtes, dont 28 du navigateur et 4 de préparation ou de contrôle. Il ne tourne qu’au format ordinateur.
- 2026-12-23 — Précisions reportées dans E-86, qui reste bloquée et à proposer au propriétaire avant la prochaine publication, et dans E-87. C-86 n’est ni tranchée ni modifiée. Le bilan complet de la tête finale et la couverture figurent dans la PR.
