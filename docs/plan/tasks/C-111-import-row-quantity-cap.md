---
id: C-111
title: "Ne plus perdre sans avertir les bouteilles d’une ligne de plus de 50 à la réimportation"
phase: C
lane: backend
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: [C-105]
touches: [backend/src/utils/bottlesImport.ts, backend/src/utils/bottlesImport.test.ts, backend/src/utils/bottlesExport.ts, backend/src/routes/bottles.ts, backend/src/routes/bottles.test.ts, backend/src/routes/bottleSelectionExport.test.ts, README.md]
sources: []
branch:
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
- [ ] Un fichier JSON, CSV ou ZIP dont une ligne dépasse 50 donne toutes ses bouteilles, à l’aperçu comme à la confirmation, en lots de 50 au plus et dans l’ordre du fichier.
- [ ] Le total comparé à 2 000 est celui du fichier, avant toute réduction et avant la création des lots. Au-delà, le fichier entier est refusé, en français et en anglais, et le stock ne change pas.
- [ ] Le `GET` coupe ses groupes à 50. Colonnes, champs et version du format sont inchangés.
- [ ] Les fichiers du `GET` antérieurs à la correction s’importent en entier, et les notes de version le disent.
- [ ] Les fichiers du `POST` et les lignes de 1 à 50 donnent le même résultat qu’avant. Le formulaire et la confirmation directe refusent toujours plus de 50 par ligne.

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
