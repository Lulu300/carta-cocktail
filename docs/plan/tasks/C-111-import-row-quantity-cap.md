---
id: C-111
title: "Ne plus perdre sans avertir les bouteilles d’une ligne de plus de 50 à la réimportation"
phase: C
lane: backend
criticite: moyenne
effort: S
status: review
owner: agent
depends_on: [C-105]
touches: [backend/src/utils/bottlesImport.ts, backend/src/utils/bottlesImport.test.ts, backend/src/utils/bottlesExport.ts, backend/src/routes/bottles.ts, backend/src/routes/bottles.test.ts, backend/src/routes/bottleSelectionExport.test.ts, README.md, backend/src/validation/bottles.ts, backend/src/test/helpers.ts]
sources: []
branch: fix/C-111-import-row-quantity-cap
pr:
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
2. **Refuser au-delà de 2 000.** Additionner les quantités écrites dans le fichier, avant toute réduction. Au-delà de 2 000, refuser le fichier entier avec le message actuel (`tooManyBottles`), avant toute création. Vérifier ce total **avant** de créer les lots, pour qu’une quantité démesurée ne coûte rien.
3. **Découper le `GET`.** Couper à 50 les groupes des futurs exports, sans changer les colonnes, les champs ni la version du format.

Garder à 50 la création par le formulaire, `POST /api/bottles` et chaque ligne de la confirmation directe.

## Critères d'acceptation

- [x] Les trois décisions du propriétaire sont consignées.
- [x] Un fichier JSON, CSV ou ZIP dont une ligne dépasse 50 donne toutes ses bouteilles, à l’aperçu comme à la confirmation, en lots de 50 au plus et dans l’ordre du fichier.
- [x] Le total comparé à 2 000 est celui du fichier, avant toute réduction et avant la création des lots. Au-delà, le fichier entier est refusé, en français et en anglais, et le stock ne change pas.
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

**Limite.** Chaque lot répète les textes de sa ligne. C’est sans effet pour de vrais noms (40 lots d’un nom de 1 000 caractères pèsent 48 Ko), mais l’import ne limite toujours pas la longueur des textes.

**Reste à faire**, sur signal du coordinateur : `verify --targeted` et `--full` (parité Compose, Smoke et Playwright compris), PR et relecture indépendante.

**Notes de version.**

- Un fichier de bouteilles dont une ligne dépasse 50 s’importe en entier, y compris les exports déjà enregistrés. Avant, les bouteilles au-delà de 50 étaient perdues sans avertissement. L’aperçu montre plusieurs lignes de 50 au plus.
- Un fichier de plus de 2 000 bouteilles est refusé en entier. Certains passaient avec une perte, il faut maintenant les répartir en plusieurs imports.
- `GET /api/bottles/export` écrit plusieurs lignes au-delà de 50 bouteilles identiques. Colonnes, champs et version ne changent pas. Un script doit additionner `quantity`, pas compter les lignes.
- Aucune action de mise à niveau.
