---
id: C-100
title: "Signaler les photos orphelines et permettre un nettoyage confirmé"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [C-97]
touches: [backend/src/services/photoInventory.ts, backend/src/utils/describeError.ts, backend/src/scripts/cleanup-photos.test.ts, backend/src/routes/backup.test.ts, scripts/quality/report.test.mjs, backend/src/services/uploadsCheck.ts, backend/src/services/backupService.ts, backend/src/services/cocktail/imageVariants.ts, backend/src/services/orphanPhotos.ts, backend/src/scripts/cleanup-photos.ts, scripts/quality/inspect.mjs, docs/agents/quality.md, backend/src/i18n/, backend/src/services/uploadsCheck.test.ts, docs/operations.md]
sources: ["14-audit.md §BE-03", "14-audit.md §Accords", "14-audit.md §Mesures"]
branch:
pr:
---

## Contexte

Une suppression partielle ou une génération tardive peut laisser des photos sans référence. Le contrôle existant signale les originaux manquants.

## Problème constaté

Les fichiers en trop peuvent alourdir une sauvegarde et compter dans ses limites. Leur fréquence et leur origine sont inconnues.

## Ce qu'il faut faire

Partager l’inventaire des originaux et variantes avec le contrôle des photos et le parcours d’export. Réduire les imbrications de `addUploads` si elles entravent cette vérification, à couverture constante. Déclarer la nouvelle commande dans les entrées indirectes de l’outil de qualité. Signaler les candidats et leur volume à l’administrateur. Proposer une commande manuelle documentée, en aperçu par défaut, avec sélection et confirmation explicites sur une installation au repos. Revérifier les références avant toute suppression.

## Critères d'acceptation

- [ ] Un original orphelin et ses variantes sont distingués des photos utilisées, des fichiers inconnus et des originaux manquants.
- [ ] Un démarrage, un export, un aperçu ou une annulation ne suppriment rien. L’export ne masque aucun fichier en silence.
- [ ] Seuls les candidats reconnus, confirmés et toujours orphelins sont retirés. Signaler toute impossibilité de contrôle ou suppression partielle.

## Tests à ajouter ou adapter

Dans un répertoire isolé, mêler original référencé, copies utiles, orphelin et ses trois variantes, fichier manuel, lien et dossier de restauration. Tester refus, confirmation, référence ajoutée entre les étapes, seconde exécution et limites d’export C-69/C-70.

## Points d'attention

Le nettoyage manuel proposé ne requiert aucun accès public ni nouveau droit MCP. Éviter les courses avec envoi de photos, régénération, export et bascule. Ne jamais déduire du seul nom qu’un fichier est jetable.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (BE-03, Accords).
- 2026-12-25 — Phase 1, base `6701ecc4`, Node 26.15.0. Extension à `photoInventory.ts` pour réunir la lecture des références, le calcul des copies et le parcours de la racine. Déplacement de `describeError` à l’identique dans `utils/` pour éviter le cycle entre contrôle au démarrage, inventaire et variantes. Tests associés de la commande, des limites d’export et de la déclaration de l’entrée indirecte.
- BE-03 et accord 7. Le démarrage compte les fichiers possibles et leur taille sans décodage. La commande locale exige une base existante et le dossier des photos explicite. Elle distingue les fichiers inconnus, vérifie le contenu des candidats et lie chaque sélection à la base, au dossier, au fichier, à ses dates et à ses octets. L’export continue de partir du cliché SQLite et d’inclure les orphelins. Un fichier spécial bloque désormais l’export au lieu d’être ignoré. Aucun accès HTTP ou MCP ajouté.
- Mesure locale sur SQLite dédiée, images synthétiques de 1 920 × 1 440, une photo utilisée et ses copies, une photo orpheline et ses copies, un fichier manuel. À données identiques, le contrôle de la base Git ne signale rien, le nouveau signale quatre fichiers pour 11 896 octets sans donner les noms. La commande compilée en français retrouve ce volume. Après ajout d’une référence, elle refuse les quatre sélections (code 1, neuf fichiers conservés). Référence retirée, nouvel aperçu et confirmation des quatre fichiers, il reste cinq fichiers, aucun candidat. Ces chiffres ne mesurent pas la fréquence des orphelins sur les installations.
- Limites. Le nom, le format et les pixels ne prouvent pas la provenance. L’administrateur doit examiner la copie à froid et confirmer chaque fichier retenu sur une installation arrêtée. Aucune exclusion interprocessus ne protège un remplacement concurrent entre la dernière vérification et la suppression. Le contrôle relit l’inventaire par fichier sélectionné, à réserver à de petits lots. Une interruption ou un échec peut laisser une suppression partielle, sans retour arrière automatique.
- Tailles et complexité cyclomatique maximale ESLint (lignes / score, avant → après). `addUploads` passe de 15 à 8 en isolant les liens et la décision sur les copies à différer. Le seul dépassement de 10 dans le code backend modifié reste `extractUploads` (11, inchangé). Les fichiers historiques longs gardent leurs scénarios de sauvegarde et leurs règles d’encodage. Le test de commande regroupe les refus et les essais en processus séparé avec la même base de test. L’analyse qualité locale sur deux archives backend, dont une avec les changements non commités, passe de 60 à 59 constats, aucun nouveau.

  | Fichier | Avant | Après |
  | --- | ---: | ---: |
  | `backupService.ts` | 765 / 15 | 754 / 11 |
  | `cocktail/imageVariants.ts` | 254 / 8 | 270 / 9 |
  | `uploadsCheck.ts` | 202 / 4 | 168 / 5 |
  | `photoInventory.ts` | — | 116 / 7 |
  | `orphanPhotos.ts` | — | 106 / 7 |
  | `utils/describeError.ts` | — | 18 / 4 |
  | `scripts/cleanup-photos.ts` | — | 79 / 9 |
  | `scripts/cleanup-photos.test.ts` | — | 221 / 4 |
  | `uploadsCheck.test.ts` | 287 / 2 | 336 / 2 |
  | `routes/backup.test.ts` | 2 312 / 9 | 2 340 / 9 |

- Vérifications de phase 1 hors Docker. Formatage backend et qualité, lint, contrôle de format, types, compilation et `db:check` backend réussis. 2 641 tests backend réussis sur 105 fichiers, seuls les trois scénarios de `scripts/performance on a tiny menu` écartés pour éviter le banc. Couverture de 99,62 % des lignes, 96,47 % des branches, 99,48 % des fonctions et 99,09 % des instructions. Estimation du diff local avec les nouveaux fichiers et `delta-coverage-lib.mjs`, 180 lignes exécutables couvertes sur 184 (97,8 %). Les 96 tests Node sélectionnés passent (rapport qualité, plan, guides, issues, dépendances et couverture différentielle). Plan valide, `git diff --check` et simulation ciblée sans chemin hors périmètre. Vérifications ciblée et complète, parcours isolés et PR réservés à la phase 2.
