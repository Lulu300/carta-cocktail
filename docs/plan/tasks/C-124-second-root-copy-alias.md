---
id: C-124
title: "Vérifier le second alias racine quand la première copie est impossible à créer"
phase: C
lane: backend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-116]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts, backend/src/test/volume.ts]
sources: []
branch:
pr:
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

- [ ] Le comportement avant correction est établi sur la base et la tête relue, avec les octets des deux alias et de la copie témoin.
- [ ] Si le volume confond les graphies, le second alias entraîne HTTP 400 `errors.backupPhotoNameCollision` avant bascule. Base, photos, session et jeton d’API restent utilisables, sans copie préalable ni résidu de préparation.
- [ ] Sur ce même volume, la reprise après retrait du seul second alias réussit avec `skippedFiles = 0`. Le premier garde ses octets et le WebP de 480 × 8 500 provient de la photo.
- [ ] Quand les graphies coexistent, l’import conserve les deux fichiers et leurs octets sans refus. Les copies produites correspondent aux chemins réellement disponibles.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), utiliser des images distinctes et un export réel de la base de test. Vérifier les deux ordres des alias dans le ZIP, puis le refus et la reprise sur la même instance synthétique. Garder le ZIP initial intact.

Sur un volume sensible à la casse, rejouer sans simulation. Avec les deux alias seuls, le chemin exact de 960 px manque, son encodage échoue et le rattrapage n’atteint pas le 480. Dans une seconde copie synthétique, fournir aussi `old-960.webp` sous son nom exact et vérifier que le vrai 480 coexiste avec `OLD-480.WEBP`.

## Points d'attention

Tester la collision sur un volume réellement insensible. Sur volume distinctif, [foldSpelling](../../../backend/src/test/volume.ts) ne simule qu’une paire et certaines opérations. Pour simuler la collision des deux paires ensemble, adapter l’aide et retirer les doublures avant les contrôles de coexistence. Distinguer les résultats physiques et simulés. Ne déduire aucune règle d’une simple comparaison en minuscules.

## Journal

### 2026-12-28 · Signalement pendant la seconde relecture de C-116

Le coordinateur a confirmé l’arrêt au premier alias par lecture des deux révisions. Scénario non exécuté, aucun correctif engagé. Reprise après intégration de C-116.
