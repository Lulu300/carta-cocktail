---
id: C-118
title: "Mesurer le coût des doublons répétés dans l’aperçu d’import de bouteilles"
phase: C
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-111]
touches: [docs/plan/tasks/C-118-import-preview-repeated-duplicates.md]
sources: []
branch: docs/C-118-import-preview-repeated-duplicates
pr: 470
---

## Contexte

L’aperçu d’un import signale, pour chaque ligne, les bouteilles du stock qui ont le même nom, la même capacité et la même catégorie (`potentialDuplicates`). L’assistant n’en affiche que le nombre.

## Problème constaté

Relevé dans le code le 2026-12-26 pendant la relecture de [C-111](C-111-import-row-quantity-cap.md), avant les mesures du 27 décembre.

Deux lignes identiques reçoivent chacune la liste complète. C’était déjà le cas pour des lignes séparées et pour les fichiers du `POST` d’export. Depuis C-111, c’est aussi le cas des lignes issues d’une même ligne de plus de 50 bouteilles. La taille de la réponse dépend donc du stock autant que du fichier. La limite de poids ajoutée par C-111 ne porte que sur les lignes du fichier.

## Ce qu'il faut faire

Limiter le travail au diagnostic et à sa consignation dans cette fiche.

1. Mesurer la taille de la réponse et la durée de l’aperçu sur des stocks et fichiers synthétiques ordinaires, avec et sans doublons. Distinguer le poids de toutes les correspondances de celui des listes répétées.
2. Identifier les usages de `potentialDuplicates` dans l’assistant, les types générés, la documentation de l’API et MCP.
3. Justifier la conservation de la réponse actuelle dans les cas étudiés. Conformément à la décision du 27 décembre, abandonner la seule optimisation et mener le diagnostic à `done` selon le circuit habituel de PR et de validation complète.

## Critères d'acceptation

- [x] Le Journal décrit les stocks, les fichiers et leurs témoins, les comptes par ligne, le poids des répétitions et la dispersion des durées.
- [x] Les consommateurs de la liste et les exigences du contrat sont identifiés.
- [x] La conclusion motive l’abandon de l’optimisation dans les limites des mesures. Le contrat de l’aperçu et le vérificateur restent inchangés.

## Tests à ajouter ou adapter

Aucun test applicatif à ajouter ou modifier. Recouper les poids et les durées avec les observations de la sonde. Vérifier les identifiants et les comptes de doublons de chaque ligne, notamment pour deux voisines identiques et pour les lots de 50 et 10 issus de la même ligne.

## Points d'attention

- La réponse est un contrat de l’API. Ne pas retirer ni tronquer la liste sans accord.
- Garder des volumes ordinaires. Pas d’essai de surcharge, et aucune description d’un tel essai dans la fiche, la PR ou les notes de version.
- [C-112](C-112-import-confirm-bounded-diagnostics.md), déjà intégrée, limite les détails d’erreurs de la confirmation. Cette limite ne porte pas sur les listes de l’aperçu.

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

### 2026-12-27 · Décision du propriétaire et reprise

Le 27 décembre, le propriétaire a approuvé la recommandation pour C-118. Le diagnostic pourra être clos après validation complète de la fiche. Seule l’optimisation est abandonnée. Le contrat de l’aperçu et le vérificateur restent inchangés.

Sur les six paires étudiées, le poids absolu des répétitions et la dispersion des durées ne justifient pas de modifier la réponse. Cette conclusion se limite aux 72 aperçus observés. Seule la fiche reste dans `touches`. La responsabilité revient à l’agent et la fiche passe en relecture.

Le dernier commit de la PR portera le statut `done` du diagnostic. La PR devra présenter la validation complète de ce SHA propre et sa relecture indépendante avant la fusion dans `develop`.

### 2026-12-28 · Nouvelle campagne sur `da3e10b4` après E-114

La sonde reconstituée a repris les six scénarios et leurs témoins décrits le 27 décembre sur les stocks synthétiques de 36 et 120 bouteilles. Les 72 nouveaux aperçus ont répondu 200, sans erreur ni avertissement. Les tailles, quantités et comptes concordent avec le tableau du 27 sur `a044822a`. Les données brutes du 27 ne sont plus disponibles, la comparaison entre dates se limite donc aux chiffres consignés.

Les voisines retrouvent chacune les mêmes 3 identifiants. Les lots de 50 et 10 retrouvent chacun les mêmes 60 identifiants, soit 11 440 octets de listes dont 5 720 répétés. L’export complet de 120 bouteilles contient 38 lignes. Son aperçu renvoie 180 correspondances pour 120 identifiants distincts. La répétition représente 5 720 des 37 256 octets du corps, soit 15,4 %.

Après exclusion des 12 échauffements, médiane [minimum – maximum] en ms sur cinq mesures séquentielles par fichier, ordre inversé à chaque tour.

| Cas | Témoin | Avec correspondances |
|---|---:|---:|
| CSV, quantité 2 | 2,252 [1,922 – 6,738] | 2,533 [1,782 – 11,106] |
| Deux voisines | 3,535 [2,272 – 4,862] | 4,632 [2,428 – 6,839] |
| Stock de 36 | 5,958 [2,906 – 17,290] | 2,276 [2,002 – 2,576] |
| Ancienne ligne de 60 | 2,511 [1,848 – 3,326] | 1,967 [1,813 – 2,973] |
| Export du `POST`, 50 puis 10 | 1,810 [1,773 – 12,356] | 2,340 [1,946 – 3,116] |
| Stock de 120 | 2,514 [2,290 – 3,236] | 3,595 [2,460 – 5,758] |

Seul le stock de 36, sans liste répétée, présente des plages disjointes. Le témoin y est plus lent. Sur le stock de 120, les plages se recoupent, mais chacun des cinq aperçus avec correspondances est plus lent que le témoin du même tour. L’écart des médianes est de +1,081 ms. Les deux fichiers de 60 produisent des corps identiques avec des écarts de médiane de signes opposés (−0,544 et +0,531 ms avant arrondi des médianes).

E-114 compare les choix avant l’abandon du brouillon. Après une confirmation incertaine, l’assistant relisait déjà le stock sans utiliser le détail des correspondances.

Les témoins suppriment toutes les correspondances. Ces mesures sur machine partagée incluent le client, la boucle locale et le serveur jusqu’à réception du corps entier. Elles n’isolent pas le coût de la répétition et ne permettent pas de conclure pour le navigateur, le réseau distant ou d’autres stocks. Le poids absolu observé et la dispersion confortent la décision du 27 décembre de conserver la liste complète et d’abandonner seulement l’optimisation sur ce périmètre.

### 2026-12-28 · Clôture du diagnostic

Après validation ciblée de `09baf9ba` et ouverture de la PR #470, le diagnostic passe à `done`. Seule l’optimisation est abandonnée. La PR regroupe les preuves de validation complète et la relecture indépendante requises avant fusion.
