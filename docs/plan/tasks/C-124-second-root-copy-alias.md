---
id: C-124
title: "Vérifier le second alias racine quand la première copie est impossible à créer"
phase: C
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-116]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts, backend/src/test/volume.ts]
sources: []
branch: fix/C-124-second-root-copy-alias
pr: 486
---

## Contexte

[C-110](C-110-root-case-variant-other-copies.md) et le [guide de restauration](../../operations.md#fichier-de-casse-différente-à-la-place-dune-copie-réduite) imposent un refus avant remplacement si le volume prend un fichier racine sans rôle propre pour une copie absente sous son nom exact que le rattrapage peut recréer. [C-116](C-116-folder-before-unmakeable-copy.md) traite les dossiers. Le cas ci-dessous ne comporte que des fichiers à la racine de `uploads/`.

## Problème constaté

**Observé par lecture.** Sur la base `00f4357edba4cb8df5ba68472859e0e0cc0ff6d9` et la tête relue `1283286380591c56e522b91846243ed10130e5a6`, `requireFreeCopyNames` utilise `findIndex` pour arrêter la vérification au premier alias. Le rattrapage saute les chemins finaux présents et s’arrête au premier encodage impossible. Sans homonyme à remettre en place, le contrôle des dossiers ne s’exécute pas.

**Déduction à reproduire.** Une recette référence `old.jpg`, JPEG de 960 × 17 000. Le ZIP contient aussi deux WebP distincts sans rôle propre, `OLD-960.WEBP` et `OLD-480.WEBP`, et aucune copie sous son nom exact. Sur un volume qui confond les casses, la première copie serait trop haute pour WebP. Le premier alias occupe cependant sa place. Sans le second, le rattrapage pourrait donc produire `old-480.webp` en 480 × 8 500. Avec les deux alias, le contrôle pourrait accepter la restauration et laisser les octets étrangers du second fichier servir de miniature. Ni le statut HTTP ni les octets de ce scénario n’ont été observés.

## Ce qu'il faut faire

1. Rejouer le même export et le même import synthétiques sur les deux révisions ci-dessus. Relever les noms exacts du ZIP, la réponse, les octets après import puis après rattrapage. Comparer à une copie du ZIP dont seul le second alias a été retiré.
2. Si le défaut est confirmé, examiner chaque alias en tenant compte des chemins précédents effectivement occupés et de l’ordre du rattrapage. Appliquer le refus de C-110 dès qu’une source peut recréer la copie concernée.
3. Vérifier la reprise et la coexistence sans changer la priorité des originaux, des copies exactes ni le traitement des fichiers aplatis et des dossiers.

## Critères d'acceptation

- [x] Le comportement avant correction est établi sur la base et la tête relue, avec les octets des deux alias et de la copie témoin.
- [x] Si le volume confond les graphies, le second alias entraîne HTTP 400 `errors.backupPhotoNameCollision` avant bascule. Base, photos, session et jeton d’API restent utilisables, sans copie préalable ni résidu de préparation.
- [x] Sur ce même volume, la reprise après retrait du seul second alias réussit avec `skippedFiles = 0`. Le premier garde ses octets et le WebP de 480 × 8 500 provient de la photo.
- [x] Quand les graphies coexistent, l’import conserve les deux fichiers et leurs octets sans refus. Les copies produites correspondent aux chemins réellement disponibles.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), utiliser des images distinctes et un export réel de la base de test. Vérifier les deux ordres des alias dans le ZIP, puis le refus et la reprise sur la même instance synthétique. Garder le ZIP initial intact.

Sur un volume sensible à la casse, rejouer sans simulation. Avec les deux alias seuls, le chemin exact de 960 px manque, son encodage échoue et le rattrapage n’atteint pas le 480. Dans une seconde copie synthétique, fournir aussi `old-960.webp` sous son nom exact et vérifier que le vrai 480 coexiste avec `OLD-480.WEBP`.

## Points d'attention

Tester la collision sur un volume réellement insensible. Sur volume distinctif, [foldSpelling](../../../backend/src/test/volume.ts) ne simule qu’une paire et certaines opérations. Pour simuler la collision des deux paires ensemble, adapter l’aide et retirer les doublures avant les contrôles de coexistence. Distinguer les résultats physiques et simulés. Ne déduire aucune règle d’une simple comparaison en minuscules.

## Journal

### 2026-12-28 · Signalement pendant la seconde relecture de C-116

Le coordinateur a confirmé l’arrêt au premier alias par lecture des deux révisions. Scénario non exécuté, aucun correctif engagé. Reprise après intégration de C-116.

### 2026-12-29 · Reproduction et correction locales

**Mesure physique sur le Mac.** Node 26.15.0, SQLite de test et images synthétiques. Le volume confond chacune des deux paires de noms. Les fichiers suivis de chaque copie privée ont été comparés aux objets Git de sa révision. Pour chaque ordre, la sonde a rejoué les mêmes octets du ZIP sur les quatre révisions. L’export contient `metadata.json`, `database.db`, `uploads/old.jpg` (JPEG de 960 × 17 000), `uploads/OLD-960.WEBP` et `uploads/OLD-480.WEBP`. Seul ce dernier fichier manque dans la copie de reprise. L’export initial reste intact.

| Révision | 960 puis 480 | 480 puis 960 | Reprise dans les deux ordres |
| --- | --- | --- | --- |
| `00f4357edba4cb8df5ba68472859e0e0cc0ff6d9` | 200 | 200 | 200 |
| `1283286380591c56e522b91846243ed10130e5a6` | 200 | 200 | 200 |
| `dda7bbbf51ed7138728c97cdb2fc9e022c1a7dcf` | 200 | 200 | 200 |
| `e4ed17716943474c7c6cac8e1b7a6e25bf0cc660` | 400 | 400 | 200 |

Avant correction, dès la réponse et après rattrapage, les chemins exacts donnent les octets étrangers des deux alias. La recette active est remplacée et ses anciens accès reçoivent 401. Tous les imports acceptés indiquent `skippedFiles = 0`. À la reprise, le premier fichier garde ses octets. Le 480 absent à la réponse est ensuite recréé en WebP de 480 × 8 500.

| Contenu | Octets | SHA-256 |
| --- | ---: | --- |
| `OLD-960.WEBP` | 86 | `f774ae942d57bac5d5d9619cfb5c3b14cb574d05968a8f04af41ef671f8dac06` |
| `OLD-480.WEBP` | 88 | `91933118c12cdc1c9c8a3a8212962809619cba1c315e7ed225396cd3bc8dfd70` |
| `old-480.webp` recréé | 7 350 | `a73d2703ba00b5ba9c287f21b152539b7e2116df20d0dc755a450cce20e397ff` |

**Correction.** Pour chaque alias racine sans rôle propre, `requireFreeCopyNames` demande à `canMakeVariants` de produire les copies précédentes réellement absentes puis la copie occupée. Le rattrapage saute les chemins précédents occupés, même si leur encodage aurait échoué. Le contrôle lit la source une fois par photo concernée et peut la décoder à nouveau pour un alias suivant. Il garde les alias pour le contrôle des dossiers de C-116. Les deux refus donnent `errors.backupPhotoNameCollision` avant bascule. Recette et photos actives intactes, intégrité SQLite vérifiée, session et jeton à 200, aucune copie préalable ajoutée ni préparation restante. La reprise sur la même instance réussit.

**Tests.** Les quatre nouveaux scénarios recevaient 200 au lieu de 400 sur la base. Après deux dépassements du délai local et un nouvel essai isolé en dépassement, les deux cas concernés passent avec un délai de commande allongé. Après formatage, les 13 cas ciblés de `backup.test.ts` passent ensemble avec les délais habituels et un seul worker. Ils couvrent aussi l’aperçu JPEG après deux WebP impossibles, les chemins manquants, un original prioritaire, un fichier aplati, les dossiers, le partage et une panne d’encodage.

**Limite et reprise.** La collision de casse est physique sur ce Mac. Avec deux noms distincts en `other-`, `foldSpelling` simule les deux rapprochements, puis les doublures sont retirées. Les fichiers coexistent réellement. Sans le 960 exact, aucune copie n’est produite. Avec lui, le 480 attendu et l’aperçu apparaissent à côté des deux fichiers conservés. Le même contrôle sans doublures pour les deux casses reste à exécuter sur un volume Linux sensible. Critères ouverts, aucune PR. Sur signal du coordinateur, poursuivre les contrôles au-delà des simulations de `verify`, puis la publication et la relecture indépendante.

**Notes de version.** Sur un volume qui confond les noms, une restauration jusque-là acceptée peut recevoir HTTP 400 si un second fichier racine occupe la place d’une miniature que le rattrapage peut recréer.

### 2026-12-29 · Validation ciblée et coexistence sur Linux

Sur `8b686324e196d599987e17983e9171d16b5fd33b`, après intégration de `5966eeb12ff6ccc7c894a08247104584da185785`, les deux passages ciblés ont réussi les 3 379 tests backend exécutés sur le Mac. Six cas de C-117 nécessitent un volume sensible à la casse. Les quatre nouveaux tests passent dans les délais ordinaires. Au premier passage, le parcours du thème public a dépassé 30 s sur Chromium malgré l’état attendu dans la trace avant échéance. Le mobile est passé en 1 s. Cause inconnue. La reprise intégrale à l’identique a réussi les 24 commandes et les 86 parcours, dont le thème en 931 ms et 1,3 s.

Le [backend Linux](https://github.com/Lulu300/carta-cocktail/actions/runs/52441011904/job/162223793801) a exécuté les 3 389 tests sans omission sur la fusion de test `dd8288463e2e0f1413684c83fe373ecfa34ccafa` de ces deux révisions. Pour chaque ordre, la collision est simulée. Après retrait des doublures, les deux imports physiques réussissent sans fichier ignoré. Sans le 960 exact, le journal signale l’échec WebP et le test vérifie l’absence de copies. Avec lui, le journal signale deux créations. Les assertions vérifient les deux casses côte à côte, les octets des alias, de l’original, du 960 fourni et du 480 recréé ainsi que la présence de l’aperçu. Le bilan du commit final et la relecture indépendante relèvent de la [PR 486](https://github.com/Lulu300/carta-cocktail/pull/486).
