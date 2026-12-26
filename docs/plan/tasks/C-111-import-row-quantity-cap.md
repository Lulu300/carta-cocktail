---
id: C-111
title: "Ne plus perdre sans avertir les bouteilles d’une ligne de plus de 50 à la réimportation"
phase: C
lane: backend
criticite: moyenne
effort: S
status: blocked
owner: mixed
depends_on: [C-105]
touches: [backend/src/utils/bottlesImport.ts, backend/src/utils/bottlesImport.test.ts, backend/src/utils/bottlesExport.ts, backend/src/validation/bottleImport.ts, backend/src/routes/bottles.test.ts, backend/src/i18n/]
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

Aucun code ni format ne change avant les réponses du propriétaire.

**Décisions attendues.**

1. **Ligne de plus de 50 bouteilles dans un fichier.** La lire entièrement, l’écarter avec une erreur qui la nomme, ou garder la réduction à 50 en l’annonçant dans l’aperçu.
2. **Plafond global de 2 000.** Une fois les vraies quantités comptées, des fichiers acceptés aujourd’hui avec une perte silencieuse le dépasseraient. Les refuser avec le message actuel, ou revoir ce plafond. Il borne la durée de la transaction de confirmation, le relever demanderait de nouvelles mesures.
3. **Fichier du `GET`.** Garder une ligne par ensemble, ou couper aussi à 50.

**Ce que les choix impliquent.** Modifier le seul `GET` ne répare pas les fichiers déjà enregistrés. Modifier le seul import les répare, mais une instance plus ancienne qui lit un nouveau fichier du `GET` continuera à en perdre. Couper le `GET` change le nombre de lignes que voient les scripts, sans changer les colonnes ni la version du format.

**Dans tous les cas.** Ne plus perdre de bouteille sans le dire. Garder à 50 la création par le formulaire et `POST /api/bottles`, qui partage la même borne `BottleQuantity`.

## Critères d'acceptation

- [ ] Les trois décisions du propriétaire sont consignées.
- [ ] Un fichier dont une ligne dépasse 50 suit la décision en JSON, CSV et ZIP, à l’aperçu comme à la confirmation. Aucune bouteille ne disparaît sans message, en français et en anglais.
- [ ] Le total comparé au plafond global est celui du fichier, avant toute réduction.
- [ ] Les fichiers du `GET` antérieurs à la correction ont un comportement testé et décrit dans les notes de version.
- [ ] Les fichiers du `POST` et les lignes de 1 à 50 donnent le même résultat qu’avant.

## Tests à ajouter ou adapter

- Aller-retour complet (export, aperçu, confirmation, comparaison du stock) pour 50, 51, 60, 100 et 101 bouteilles identiques, par les deux routes, en JSON et en CSV. Comparer tous les champs, pas seulement le nombre.
- Fichiers anciens figés, en JSON, CSV et ZIP, avec une ligne de 60. Ne pas les produire avec l’export courant, qui peut changer.
- Plafond global à 2 000 et 2 001 bouteilles, réparties en une ligne, en groupes de 60 et en lignes de 50.
- Ligne de plus de 50 avec un choix de catégorie, une ligne ignorée ou un doublon signalé. Les choix de l’assistant visent une ligne par son rang, le vérifier si la lecture en crée plusieurs.
- Adapter le test « caps the quantity between 1 and 50 » de `bottlesImport.test.ts` selon la décision 1.

## Points d'attention

- La quantité a aussi un plancher. L’aperçu lit 0 et −3 comme 1, et 2,9 comme 2, sans avertissement. Ces valeurs ne viennent pas d’un export et restent hors du périmètre, sauf demande du propriétaire.
- Un nouveau message d’aperçu demanderait d’étendre `touches` aux types générés, à l’assistant d’import et à ses traductions.
- Le plafond de 50 est écrit deux fois, `MAX_BOTTLE_QUANTITY` dans `validation/bottles.ts` (création, confirmation, export par sélection) et `MAX_ROW_QUANTITY` dans `bottlesImport.ts` (lecture d’un fichier). Les rapprocher ou les séparer explicitement selon la décision 1.
- La borne de la confirmation protège les appels directs. Ne pas la supprimer sans autre limite par ligne.

## Journal

### 2026-12-26 · En attente des décisions du propriétaire

Constat fait pendant [C-105](C-105-filtered-bottle-export.md). La première sonde s’arrêtait à l’aperçu d’un fichier JSON de 60 bouteilles. Celle décrite plus haut ajoute le CSV, le ZIP, la confirmation, le `POST` et le plafond global. Son témoin synthétique est conservé hors dépôt avec les preuves de C-105.

**Questions posées.** Les trois décisions de « Ce qu’il faut faire ».

**Reprise.** Quand le propriétaire a répondu et que C-105 est intégrée. La fiche repasse alors en `todo`, `owner: agent`, et `touches` est ajusté aux choix retenus.
