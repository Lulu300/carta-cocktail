---
id: C-118
title: "Mesurer le coût des doublons répétés dans l’aperçu d’import de bouteilles"
phase: C
lane: backend
criticite: basse
effort: S
status: blocked
owner: mixed
depends_on: [C-111]
touches: [backend/src/routes/bottles.ts, backend/src/routes/bottles.test.ts]
sources: []
branch: docs/C-118-import-preview-repeated-duplicates
pr:
---

## Contexte

L’aperçu d’un import signale, pour chaque ligne, les bouteilles du stock qui ont le même nom, la même capacité et la même catégorie (`potentialDuplicates`). L’assistant n’en affiche que le nombre.

## Problème constaté

Relevé dans le code le 2026-12-26 pendant la relecture de [C-111](C-111-import-row-quantity-cap.md), avant les mesures du 27 décembre.

Deux lignes identiques reçoivent chacune la liste complète. C’était déjà le cas pour des lignes séparées et pour les fichiers du `POST` d’export. Depuis C-111, c’est aussi le cas des lignes issues d’une même ligne de plus de 50 bouteilles. La taille de la réponse dépend donc du stock autant que du fichier. La limite de poids ajoutée par C-111 ne porte que sur les lignes du fichier.

## Ce qu'il faut faire

Commencer par un diagnostic.

1. Mesurer la taille de la réponse et la durée de l’aperçu pour des stocks et des fichiers ordinaires, données synthétiques.
2. Relever qui lit `potentialDuplicates` : écran, types générés, documentation de l’API, MCP.
3. Conclure. Si le coût reste négligeable, consigner les mesures et classer la fiche (`dropped`). Sinon, comparer les corrections possibles et proposer la plus simple.

## Critères d'acceptation

- [ ] Les mesures sont consignées, avec le stock et le fichier utilisés.
- [ ] Les consommateurs de la liste sont identifiés.
- [ ] La conclusion est motivée. Une correction qui change la réponse de l’API est soumise au propriétaire avant tout code.

## Tests à ajouter ou adapter

Aucun pour le diagnostic. En cas de correction, comparer pour chaque ligne le nombre de doublons annoncé avant et après, y compris pour des lignes voisines identiques.

## Points d'attention

- La réponse est un contrat de l’API. Ne pas retirer ni tronquer la liste sans accord.
- Garder des volumes ordinaires. Pas d’essai de surcharge, et aucune description d’un tel essai dans la fiche, la PR ou les notes de version.
- [C-112](C-112-import-confirm-bounded-diagnostics.md) modifie aussi `routes/bottles.ts`. Ne pas les traiter en parallèle.

## Journal

- 2026-12-26 — Fiche issue de la relecture intermédiaire de [C-111](C-111-import-row-quantity-cap.md). Aucune mesure ni choix d’API à ce stade.

### 2026-12-27 · Diagnostic sur `a044822a`

Avec Node 26.15.0 et SQLite de test, la sonde a appelé `POST /api/bottles/import/preview` en session authentifiée sur la boucle locale. Le premier stock synthétique compte 12 références de 700 ml en quatre catégories, trois exemplaires chacune. Le second ajoute 24 références de 750 ml à l’unité et 60 tonics identiques de 200 ml. Pour chaque fichier, le témoin remplace l’initiale des produits par X à poids égal. Il ne trouve aucun doublon.

Poids en octets UTF-8 du corps JSON brut, sans en-têtes ni compression. Les listes comptent pour l’écart entre les deux corps, virgules internes comprises et crochets exclus. La dernière colonne isole dans cet écart le contenu déjà envoyé sur une ligne précédente.

| Stock | Fichier (octets) | Lignes fichier → aperçu | Doublons par ligne | Corps témoin / avec doublons | Dont répétition |
|---:|---|---:|---|---:|---:|
| 36 | CSV, quantité 2 (58) | 1 → 1 | 3 | 858 / 1 124 | 0 |
| 36 | CSV, voisines identiques (78) | 2 → 2 | 3 et 3 | 1 329 / 1 861 | 266 |
| 36 | Export JSON complet (3 017) | 12 → 12 | 12 × 3 | 7 039 / 10 453 | 0 |
| 120 | JSON ancien reconstitué, quantité 60 (386) | 1 → 2 | 60 et 60 | 1 353 / 12 793 | 5 720 |
| 120 | Export JSON du `POST`, 50 puis 10 (600) | 2 → 2 | 60 et 60 | 1 353 / 12 793 | 5 720 |
| 120 | Export JSON complet (8 754) | 38 → 38 | 12 × 3, 24 × 1, 2 × 60 | 20 041 / 37 256 | 5 720 |

Les 72 aperçus ont répondu 200, sans erreur ni avertissement. Quantités, ordre des lignes et cinq champs de chaque correspondance vérifiés. Les deux voisines retrouvent les trois mêmes identifiants. Les deux fichiers de 60 donnent des réponses identiques à l’octet près. Chaque lot retrouve les mêmes 60 tonics. Sur le stock complet de 120, les 180 entrées représentent 120 identifiants distincts et pèsent 17 215 octets, dont 5 720 répétés.

**Durées.** Par fichier, un échauffement exclu puis cinq mesures séquentielles, ordre inversé à chaque tour. Médiane [minimum – maximum] en ms, de l’envoi à la réception du corps entier.

| Cas | Témoin | Avec doublons |
|---|---:|---:|
| CSV, quantité 2 | 1,24 [1,07 – 1,48] | 1,12 [1,01 – 1,29] |
| Deux voisines | 1,14 [1,04 – 1,20] | 1,18 [0,95 – 2,17] |
| Stock de 36 | 1,13 [1,06 – 1,35] | 1,06 [1,04 – 1,55] |
| Ancienne ligne de 60 | 1,26 [1,13 – 1,35] | 1,24 [1,09 – 2,34] |
| Export du `POST`, 50 puis 10 | 1,37 [1,16 – 1,51] | 1,35 [1,20 – 1,50] |
| Stock de 120 | 1,47 [1,43 – 2,74] | 1,66 [1,39 – 1,76] |

**Consommateurs.** Dans l’assistant, `bottleImportResponses.ts` valide chaque entrée. `BottleImportRowsStep` affiche le nombre par ligne retenue. `BottleImportConfirmStep` compte les lignes retenues ayant au moins une correspondance. La confirmation reçoit seulement `payload` et les choix, puis recalcule les doublons créés selon les destinations et quantités.

Le schéma strict, les types générés et le document OpenAPI complet affiché par Scalar exigent `BottleRowPreview.potentialDuplicates` et les champs `id`, `name`, `capacityMl`, `categoryName` et `remainingPercent`. La route est absente du document public. Les usages des clients REST externes sont inconnus. Le catalogue MCP expose l’aperçu des cocktails seulement. Code Mode exclut les envois de fichiers, même en écriture.

**Conclusion.** Conserver la liste complète sans optimisation sur ce périmètre. La répétition atteint 44,7 % du corps pour les deux lots seuls, soit 5 720 octets. Sur les six paires, les étendues se recoupent et les écarts absolus de médiane restent sous 0,19 ms. Ce petit échantillon sur machine partagée inclut le client local et toute la requête. Il n’isole ni le coût de la répétition ni le temps serveur et ne mesure pas le réseau distant ou le navigateur.

### 2026-12-27 · Clôture en attente du propriétaire

La fiche prévoit `dropped` si le coût est négligeable. Or `scripts/workflow/verify.mjs` (ligne 133) refuse ce statut avant les contrôles. Le plan exige une vérification complète du SHA final propre.

**Question posée.** Le propriétaire accepte-t-il de déclarer le diagnostic terminé (`done`) et d’abandonner seulement l’optimisation, ou maintient-il le classement `dropped` ?

**Reprise.** Consigner la décision explicite. Dans le premier cas, adapter la consigne de clôture et vérifier intégralement le SHA final. Dans le second, attendre qu’une tâche distincte permette la vérification complète d’une fiche `dropped` avant de reprendre C-118. Aucune simulation ne vaut preuve de validation.
