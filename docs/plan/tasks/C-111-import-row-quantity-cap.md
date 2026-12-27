---
id: C-111
title: "Ne plus perdre sans avertir les bouteilles d’une ligne de plus de 50 à la réimportation"
phase: C
lane: backend
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: [C-105]
touches: [backend/src/utils/bottlesImport.ts, backend/src/utils/bottlesImport.test.ts, backend/src/utils/bottlesExport.ts, backend/src/routes/bottles.ts, backend/src/routes/bottles.test.ts, backend/src/routes/bottleSelectionExport.test.ts, README.md, backend/src/validation/bottles.ts, backend/src/test/helpers.ts, backend/src/validation/bottleImport.ts, backend/src/app.ts, docs/plan/tasks/C-118-import-preview-repeated-duplicates.md, docs/plan/tasks/E-124-bottle-import-row-labels.md]
sources: []
branch: fix/C-111-import-row-quantity-cap
pr: 447
---

## Contexte

Deux routes exportent les bouteilles en JSON ou en CSV.

| Route | Lignes du fichier | Usage |
|---|---|---|
| `GET /api/bottles/export` (historique) | Une ligne par ensemble de bouteilles identiques, quantité sans limite | Scripts et clients de l’API, et tous les fichiers produits par l’écran avant [C-105](C-105-filtered-bottle-export.md) |
| `POST /api/bottles/export` (C-105) | Une ligne par suite de voisines identiques, coupée à 50 | L’écran |

L’import ramène la quantité de chaque ligne entre 1 et 50. [C-10](C-10-bottles-import-robust.md) a conservé ce comportement antérieur, qu’un test unitaire fixe pour le CSV. C-10 a aussi ajouté le plafond global de 2 000 bouteilles par fichier et validé l’aller-retour de 149 bouteilles, sans cas de plus de 50 identiques.

## Problème constaté

Sonde du 2026-12-26 sur le code de C-105 (`7cea2d30`), avec SQLite de test et données synthétiques. Chaque aller-retour enchaîne export, aperçu, suppression du stock puis confirmation.

| Fichier | Aperçu | Confirmation |
|---|---|---|
| `GET`, 50 identiques, JSON et CSV | 50 | 50 créées |
| `GET`, 51 identiques, JSON et CSV | **50**, ni erreur ni avertissement | **50 créées** (201) |
| `GET`, 60 identiques, JSON et CSV, tels quels ou placés dans un ZIP | **50**, ni erreur ni avertissement | **50 créées** (201) |
| `POST`, 51 ou 60 identiques, JSON et CSV | 51 ou 60, en deux lignes | 51 ou 60 créées |

La perte a lieu à la lecture du fichier, dès l’aperçu. La confirmation crée fidèlement ce que l’aperçu lui donne. Appelée directement avec une quantité de 60, elle répond 400.

Le plafond global est calculé **après** cette réduction. Un fichier du `GET` peut donc le dépasser sans être refusé.

| Stock (JSON) | Fichier du `GET` | Fichier du `POST` |
|---|---|---|
| 2 001 identiques | Accepté, 50 créées | Refusé, `tooManyBottles` |
| 40 groupes de 60, soit 2 400 | Accepté, 2 000 créées | Refusé, `tooManyBottles` |
| 41 groupes de 60, soit 2 460 | Refusé, `tooManyBottles` | Refusé, `tooManyBottles` |

Le parcours dans l’assistant d’import n’a pas été sondé.

## Ce qu'il faut faire

Travail sur une branche et une PR séparées, après l’intégration de C-105. Les trois choix viennent du propriétaire (voir le Journal).

1. **Lire toute la ligne.** Répartir une ligne de plus de 50 bouteilles en lots de 50 au plus, à la suite et à sa place : 60 devient 50 + 10. Aucune bouteille n’est perdue, l’ordre du fichier est gardé.
2. **Refuser au-delà de 2 000.** Additionner les quantités des lignes retenues, telles que le fichier les écrit, avant toute réduction et avant les choix de l’assistant. Une ligne écartée pour une erreur ne crée rien et ne compte pas. Au-delà de 2 000, refuser le fichier entier avec le message actuel (`tooManyBottles`), avant toute création. Vérifier ce total **avant** de créer les lots, pour qu’une quantité démesurée ne coûte rien.
3. **Découper le `GET`.** Couper à 50 les groupes des futurs exports, sans changer les colonnes, les champs ni la version du format.

Garder à 50 la création par le formulaire, `POST /api/bottles` et chaque ligne de la confirmation directe.

## Critères d'acceptation

- [x] Les trois décisions du propriétaire sont consignées.
- [x] Un fichier JSON, CSV ou ZIP dont une ligne dépasse 50 donne toutes ses bouteilles, à l’aperçu comme à la confirmation, en lots de 50 au plus et dans l’ordre du fichier.
- [x] Le total comparé à 2 000 est celui des lignes retenues, avant toute réduction, avant la création des lots et avant les choix de l’assistant. Au-delà, le fichier entier est refusé, en français et en anglais, et le stock ne change pas.
- [x] L’aperçu refuse, avec le 413 traduit existant, un fichier dont les lignes découpées dépasseraient à elles seules la limite de taille de la confirmation. Cette limite ne change pas.
- [x] Le `GET` coupe ses groupes à 50. Colonnes, champs et version du format sont inchangés.
- [x] Les fichiers du `GET` antérieurs à la correction s’importent en entier, et les notes de version le disent.
- [x] Les fichiers du `POST` et les lignes de 1 à 50 donnent le même résultat qu’avant. Le formulaire et la confirmation directe refusent toujours plus de 50 par ligne.

## Tests à ajouter ou adapter

- Aller-retour complet (export, aperçu, confirmation, comparaison du stock) pour 50, 51, 60, 100 et 101 bouteilles identiques, par les deux routes, en JSON et en CSV. Comparer tous les champs, pas seulement le nombre.
- Fichiers anciens figés, en JSON, CSV et ZIP, avec une ligne de 60. Ne pas les produire avec l’export courant, qui peut changer.
- Plafond global à 2 000 et 2 001 bouteilles, réparties en une ligne, en groupes de 60 et en lignes de 50. Une quantité démesurée est refusée sans créer de lots.
- Ligne de plus de 50 avec un choix de catégorie, une ligne ignorée ou un doublon signalé. Les choix de l’assistant visent une ligne par son rang, vérifier qu’ils suivent chaque lot.
- Adapter le test « caps the quantity between 1 and 50 » de `bottlesImport.test.ts` : 60 donne 50 + 10. Le plancher ne change pas.

## Points d'attention

- La quantité a aussi un plancher. L’aperçu lit 0 et −3 comme 1, et 2,9 comme 2, sans avertissement. Ces valeurs ne viennent pas d’un export et restent hors du périmètre, sauf demande du propriétaire.
- Une cellule écrite avec un séparateur de milliers à l’anglaise (`1,000`) est lue comme un nombre décimal, donc 1. L’export n’écrit jamais cette forme. Même famille que le point précédent, hors du périmètre et non modifié. Piste à garder pour une fiche sur les valeurs saisies à la main.
- Aucun nouveau message n’est prévu, les lots apparaissent comme des lignes de l’aperçu. Une erreur doit toujours citer la ligne du fichier, pas le rang du lot.
- Une instance plus ancienne perd encore des bouteilles en lisant un ancien fichier du `GET`. Le découpage du `GET` l’évite pour les nouveaux.
- Les scripts qui comptent les lignes du `GET` en verront davantage au-delà de 50 bouteilles identiques. À mettre dans les notes de version.
- Le plafond de 50 est écrit deux fois, `MAX_BOTTLE_QUANTITY` dans `validation/bottles.ts` (création, confirmation, export par sélection) et `MAX_ROW_QUANTITY` dans `bottlesImport.ts` (lecture d’un fichier). Après C-111 les deux désignent la même limite par ligne, n’en garder qu’un.
- La borne de la confirmation protège les appels directs. Ne pas la supprimer sans autre limite par ligne.

## Journal

### 2026-12-26 · En attente des décisions du propriétaire

Constat fait pendant [C-105](C-105-filtered-bottle-export.md). La première sonde s’arrêtait à l’aperçu d’un fichier JSON de 60 bouteilles. Celle décrite plus haut ajoute le CSV, le ZIP, la confirmation, le `POST` et le plafond global. Son témoin synthétique est conservé hors dépôt avec les preuves de C-105.

**Questions posées.** Les trois décisions de « Ce qu’il faut faire ».

**Reprise.** Quand le propriétaire a répondu et que C-105 est intégrée. La fiche repasse alors en `todo`, `owner: agent`, et `touches` est ajusté aux choix retenus.

### 2026-12-26 · Décisions du propriétaire

Les questions posées et les réponses, dans les mots du propriétaire :

1. Une ligne de plus de 50 bouteilles, la lire entièrement, l’écarter avec une erreur ou garder la réduction en l’annonçant ? « Importer les 60 en répartissant la ligne en lots de 50 maximum ».
2. Des fichiers acceptés aujourd’hui avec une perte silencieuse dépasseraient 2 000 bouteilles une fois bien comptés, les refuser ou revoir le plafond ? « Oui, refuser le fichier entier au-delà de 2 000 avant toute création ».
3. Garder une ligne par ensemble dans le fichier du `GET` ou couper aussi à 50 ? « Oui, découper les groupes à 50 sans changer les colonnes », pour les futurs exports.

La fiche repasse en `todo`, `owner: agent`. Consignes, critères, tests et `touches` suivent ces choix. Le travail commence quand C-105 est intégrée. Aucun code de C-111 n’entre dans la PR de C-105.

### 2026-12-26 · Correction, en attente de relecture

Base `02538bc1` (C-105 intégrée), Node 26.15.0, données synthétiques. Travail local, ni poussé ni validé par `verify`.

- **Lecture d’un fichier.** Une ligne de 60 donne 50 puis 10, à sa place, en JSON, CSV et ZIP. Seule la quantité change d’un lot à l’autre. Les erreurs et avertissements sont établis avant le découpage : ils citent la ligne du fichier, une seule fois.
- **Plafond de 2 000.** Le total est vérifié avant de créer le moindre lot. Une quantité démesurée, ou lue comme infinie, est donc refusée tout de suite. Le message ne change pas.
- **Règles conservées.** 0 et −3 donnent toujours 1, et 2,9 donne 2. Le total additionne ces valeurs. Comme avant, une ligne écartée pour une erreur ne crée rien et ne compte pas dans le total, même si sa quantité est grande.
- **`GET`.** Les bouteilles identiques restent réunies où qu’elles soient dans le stock, puis leur ensemble est coupé à 50, en lignes voisines. Le test compare le nouveau fichier à l’ancien : seules les lignes du grand ensemble diffèrent. Le `POST` n’est pas modifié.
- **Une seule limite.** `MAX_ROW_QUANTITY` disparaît, `MAX_BOTTLE_QUANTITY` sert partout. L’import et le `GET` partagent le même découpage (`splitRow`).
- **Assistant.** L’écran ne change pas, un lot y est une ligne comme une autre. Ignorer un lot, lui donner une catégorie ou signaler un doublon ne touche que ce lot. Les compteurs « à ignorer », doublons et sans catégorie comptent donc des lots. Vérifié par l’API, pas dans un navigateur.

**Avant et après.** Les nouveaux tests, lancés sur l’ancien code, donnaient 42 échecs sur 187 : anciens fichiers de 60, allers-retours du `GET` au-delà de 50, plafond. Les cas à 50 et ceux du `POST` passaient déjà. Tous passent après la correction.

**Tests.** `bottleImportQuantities.test.ts` contient les anciens fichiers, figés avant la correction, et les allers-retours par les deux routes et dans les deux formats pour 50, 51, 60, 100, 101 et 1 997 bouteilles identiques (2 000 avec leurs trois voisines). Il couvre aussi 2 000, 2 001 et 2 400 bouteilles, les refus en français et en anglais sans changement du stock, et les choix par ligne. Le fichier est distinct car `bottles.test.ts` dépasse déjà 2 900 lignes.

**`touches` étendu**, sans fichier commun avec C-101, C-110 ni les autres branches locales.

- `validation/bottles.ts` : le commentaire de la limite partagée devenait faux.
- `test/helpers.ts` : lecture des octets d’un export, jusque-là copiée dans chaque fichier de test.

[C-112](C-112-import-confirm-bounded-diagnostics.md) partage `routes/bottles.ts` et `bottles.test.ts` : l’enchaîner après C-111. Rien de son périmètre n’est modifié ici.

**Contrôles** sur `b85ad0d4`, dernier commit qui touche le code de l’application. 2 981 tests backend réussis, les 3 scénarios de performance écartés. 99,64 % des lignes, 96,54 % des branches, 99,51 % des fonctions, 99,11 % des instructions. Lignes modifiées couvertes, 8 sur 8. Lint, formatage, types, compilation et `db:check` réussis. Types du frontend régénérés sans différence. Rapport de qualité sans nouveau constat en production, aucune fonction modifiée au-dessus de 10. `routes/bottles.ts` passe de 421 à 420 lignes, `bottlesImport.ts` de 859 à 862, `bottlesExport.ts` de 222 à 237.

**Reste à faire**, sur signal du coordinateur : `verify --targeted` et `--full` (parité Compose, Smoke et Playwright compris), PR et relecture indépendante.

**Notes de version.**

- Un fichier de bouteilles dont une ligne dépasse 50 s’importe en entier, y compris les exports déjà enregistrés. Avant, les bouteilles au-delà de 50 étaient perdues sans avertissement. L’aperçu montre plusieurs lignes de 50 au plus.
- Un fichier dont les lignes à importer dépassent 2 000 bouteilles est refusé en entier. Certains passaient avec une perte, il faut maintenant les répartir en plusieurs imports.
- `GET /api/bottles/export` écrit plusieurs lignes au-delà de 50 bouteilles identiques. Colonnes, champs et version ne changent pas. Un script doit additionner `quantity`, pas compter les lignes.
- Un fichier dont les lignes sont trop lourdes pour être confirmées est refusé dès l’aperçu, et non plus à la confirmation.
- Aucune action de mise à niveau.

### 2026-12-26 · Suite de la relecture intermédiaire de `be0cf574`

Relecture sans perte de bouteille ni défaut bloquant relevé. Toujours en local, sans `verify` réel.

- **Poids des lignes découpées.** Les lots répètent les textes de leur ligne et l’assistant renvoie toutes les lignes, même ignorées. L’aperçu pouvait donc accepter un fichier que la confirmation refusait ensuite pour sa taille, une fois les choix faits. Il répond maintenant lui-même le 413 existant, traduit, quand les lignes à elles seules dépassent la limite de la confirmation.
- **Mesure.** Taille exacte, en octets, du JSON de la liste des lignes découpées. Chaque ligne du fichier est pesée une ou deux fois, sans créer les lots. Le corps envoyé par l’assistant contient cette liste entière, donc aucun fichier qu’il aurait pu confirmer n’est refusé.
- **Ordre.** Nombre de lignes, puis total des bouteilles, puis poids, puis découpage.
- **Limite inchangée.** Toujours 5 Mio (`MAX_IMPORT_CONFIRM_BYTES`), définie une fois pour `app.ts` et l’aperçu. La limite d’envoi de 10 Mio, le format des fichiers et les formulaires ne changent pas. Un fichier sous 10 Mio peut en revanche être refusé à l’aperçu pour le poids de ses lignes. Aucune longueur maximale de nom.
- **Clients de l’API.** Un client qui réduisait lui-même le `payload` entre l’aperçu et la confirmation reçoit maintenant le refus dès l’aperçu. Il doit réduire son fichier avant.
- **Limite restante.** Les catégories et les choix s’ajoutent aux lignes et ne sont pas connus à l’aperçu. Une confirmation peut donc encore être refusée pour sa taille, sans rien écrire.
- **Total de 2 000.** Précisé dans la fiche, le README et l’API : il compte les lignes retenues, telles que le fichier les écrit, avant les choix. Une ligne écartée pour une erreur ne compte pas, comme avant C-111. Le propriétaire en a été informé.
- **Tests.** Poids comparé au JSON réel pour 13 quantités et pour les caractères accentués, sur quatre octets ou échappés. Limite exacte acceptée et un octet de plus refusé, pour 50, 51, 60 et 101 bouteilles. Par l’API, 413 en français et en anglais sans changement du stock, et confirmation réussie juste sous la limite. Les confirmations envoient maintenant un choix par ligne, comme l’assistant. Un ZIP réunit `categories.csv` et une ligne de 60. Sans la protection, avec un calcul multipliant la ligne d’origine ou avec les contrôles inversés, des tests échouent.
- **Suites hors périmètre**, sans correction ici. [E-124](E-124-bottle-import-row-labels.md) pour les lignes appelées « bouteilles » à l’écran, à coordonner avec E-112. [C-118](C-118-import-preview-repeated-duplicates.md) pour le coût des doublons répétés dans l’aperçu. Les séparateurs de milliers sont notés dans les points d’attention.

**`touches` étendu**, sans fichier commun avec C-101, C-110, E-100 et E-123.

- `app.ts` : la limite de la confirmation y était écrite en dur.
- `validation/bottleImport.ts` : limite partagée, à côté des autres plafonds de l’import et sans cycle d’imports, et deux commentaires qui prenaient un lot pour une ligne du fichier.
- Fiches C-118 et E-124, créées ici. `app.test.ts` est un test associé.

**Contrôles** sur `68893897`, dernier commit de code. Ils remplacent ceux de `b85ad0d4`. 3 007 tests backend réussis, les 3 scénarios de performance écartés. 99,64 % des lignes, 96,59 % des branches, 99,51 % des fonctions, 99,14 % des instructions. Lignes modifiées couvertes, 23 sur 23. Lint, formatage, types, compilation et `db:check` réussis. Types du frontend régénérés, identiques à ceux du dépôt. Rapport de qualité sans nouveau constat, tests compris. `routes/bottles.ts` compte 422 lignes, `bottlesImport.ts` 873 et `bottlesExport.ts` 256.

### 2026-12-26 · Relecture de `a98a73dd`

Le refus dès l’aperçu est validé, sans défaut relevé dans le code de l’application, qui ne change pas ici.

- Le test de confirmation proche de la limite ignore les deux lots au long texte et ne crée que la petite bouteille de la ligne suivante. Il pèse le corps réellement envoyé, lignes ignorées et choix compris. La création de 60 bouteilles reste couverte avec des textes courts.
- Textes corrigés : limite d’envoi ci-dessus, et cas où `unresolvedWarning` peut s’afficher dans [E-124](E-124-bottle-import-row-labels.md).

### 2026-12-27 · Intégration et [PR #447](https://github.com/Lulu300/carta-cocktail/pull/447)

Fusion de `develop` (`4826d218`) sans conflit. Les trois décisions du propriétaire et le test allégé de confirmation sont conservés. Une ligne invalide reste signalée à son rang dans le fichier et ne compte pas dans les 2 000. L’aperçu pèse les lots seuls. Les catégories et les choix, même ceux des lots ignorés, peuvent encore porter la confirmation au-delà de 5 Mio.

Sur `9c38b494` propre, la validation ciblée réussit avec Node 26.15.0 et des données synthétiques. Le plan compte 368 fiches valides. Les 3 050 tests backend, les deux passages Smoke et les 82 tests Playwright des quatre profils passent. Sur 600 requêtes par profil, il en reste 239, 413, 258 et 252 dans l’ordre du lanceur, requêtes sans réponse comprises, sans erreur 429.

Les trois chemins signalés hors de `touches` sont des tests associés. Ils vérifient la limite du corps JSON (`app.test.ts`), le regroupement et la mesure des lots (`bottlesExport.test.ts`) et les allers-retours (`bottleImportQuantities.test.ts`). La PR consigne les résultats de la validation complète et de la CI pour le dernier commit.
