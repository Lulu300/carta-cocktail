---
id: C-100
title: "Signaler les photos orphelines et permettre un nettoyage confirmé"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [C-97]
touches: [backend/src/services/photoInventory.ts, backend/src/utils/describeError.ts, backend/src/scripts/cleanup-photos.test.ts, backend/src/routes/backup.test.ts, backend/src/routes/backup.ts, backend/src/openapi/openapi.test.ts, scripts/quality/report.test.mjs, backend/src/services/uploadsCheck.ts, backend/src/services/backupService.ts, backend/src/services/cocktail/imageVariants.ts, backend/src/services/orphanPhotos.ts, backend/src/scripts/cleanup-photos.ts, scripts/quality/inspect.mjs, docs/agents/quality.md, backend/src/i18n/, backend/src/services/uploadsCheck.test.ts, docs/operations.md, docs/plan/tasks/C-106-restore-root-photo-variants.md]
sources: ["14-audit.md §BE-03", "14-audit.md §Accords", "14-audit.md §Mesures"]
branch: feature/C-100-orphan-photo-cleanup
pr: 433
---

## Contexte

Une suppression partielle ou une génération tardive peut laisser des photos sans référence. Le contrôle existant signale les originaux manquants.

## Problème constaté

Les fichiers en trop peuvent alourdir une sauvegarde et compter dans ses limites. Leur fréquence et leur origine sont inconnues.

## Ce qu'il faut faire

Partager l’inventaire des originaux et variantes avec le contrôle des photos et le parcours d’export. Réduire les imbrications de `addUploads` si elles entravent cette vérification, à couverture constante. Déclarer la nouvelle commande dans les entrées indirectes de l’outil de qualité. Signaler les candidats et leur volume à l’administrateur. Proposer une commande manuelle documentée, en aperçu par défaut, avec sélection et confirmation explicites sur une installation au repos. Revérifier les références avant toute suppression.

## Critères d'acceptation

- [x] Un original orphelin et ses variantes sont distingués des photos utilisées, des fichiers inconnus et des originaux manquants.
- [x] Un démarrage, un export, un aperçu ou une annulation ne suppriment rien. L’export ne masque aucun fichier en silence.
- [x] Seuls les candidats reconnus, confirmés et toujours orphelins sont retirés. Signaler toute impossibilité de contrôle ou suppression partielle.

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

- Vérifications de phase 1 hors Docker. Formatage backend et qualité, lint, contrôle de format, types, compilation et `db:check` backend réussis. 2 641 tests backend réussis sur 105 fichiers, seuls les trois scénarios de `scripts/performance on a tiny menu` écartés pour éviter le banc. Couverture de 99,62 % des lignes, 96,47 % des branches, 99,48 % des fonctions et 99,09 % des instructions. Estimation du diff local avec les nouveaux fichiers et `delta-coverage-lib.mjs`, 180 lignes exécutables couvertes sur 184 (97,8 %). Les 96 tests Node sélectionnés passent (rapport qualité, plan, guides, issues, dépendances et couverture différentielle). Plan valide, `git diff --check` et simulation ciblée sans chemin hors périmètre. Vérification ciblée, parcours isolés et PR réservés à la phase 2.
- 2026-12-25 — Phase 2 ciblée sur le commit propre `1bb242b82cc27476d034ffed0de94a0554a3c899`, base `6701ecc449b503f07a3065be384fe65803b88b9f`. Avec la configuration Compose de production et l’image locale du commit, commande compilée lancée en français dans des conteneurs distincts, backend arrêté, deux volumes synthétiques vierges puis migrés, aucun montage hôte supplémentaire. Le contrôle de démarrage appelé dans l’image indique un original manquant et neuf fichiers possibles (23 748 octets). L’aperçu en reconnaît huit (23 743 octets) et exclut cinq entrées, dont un faux WebP de cinq octets.
- Les inventaires récursifs avant et après (noms, inodes, propriétaires, modes, tailles, empreintes et cibles de liens) concordent pour l’aperçu, l’annulation sans confirmation, l’export et le refus après ajout d’une référence. Le changement de contenu d’une image invalide toute la sélection présentée. Le véritable service ZIP refuse un original manquant, puis garde les huit candidats dans les quatorze entrées attendues. Plafond injecté de quatorze entrées accepté, treize refusé. Les tests backend vérifient les bornes de production et les protections de bascule de C-97.
- Échec partiel réel obtenu avec le bit collant du répertoire synthétique et deux UID. La commande retire le premier fichier, échoue sur le deuxième, signale 1 sur 3 et renvoie le code 2. Après un nouvel aperçu, quatre fichiers choisis sont retirés. Les seize entrées restantes incluent les sept candidats non choisis, dont la photo modifiée, les fichiers utiles, inconnus, lien et deux dossiers de restauration. Seconde demande refusée (1), base absente signalée (2). Les tests automatisés simulent aussi des erreurs de lecture et de suppression.
- Les 2 644 tests backend passent sur 105 fichiers, y compris les trois scénarios du banc de performance synthétique. La mesure complémentaire sur ce commit donne 99,62 % de lignes, 96,47 % de branches, 99,48 % de fonctions et 99,09 % d’instructions. Le delta couvre 180 lignes sur 184 (97,8 %), dont 20 sur 20 dans le service de sauvegarde. Aucun ajout aux exclusions. Le rapport qualité sur les trois paquets passe de 91 à 90 constats de production, 21 dans les tests, aucun nouveau. Aucune action obligatoire de mise à niveau.
- `verify.mjs C-100 --targeted --frontend-workers 3 --json` réussi, 24 commandes, `dirty: false`, `complete: false`, aucun chemin hors périmètre. Les 545 tests Node et les deux passages de Smoke réussissent, y compris avec l’UID 4321. Les 53 parcours Playwright passent, dont la restauration de la photo initiale. En comptant toute requête sans réponse, chromium-main laisse 208 requêtes sur 600 (392 utilisées), chromium-public 400 (200 utilisées) et mobile 399 (201 utilisées). Aucune réponse manquante, aucun HTTP 429. Projet manuel et piles du lanceur retirés, inventaire contrôlé. Vérification complète réservée au signal du coordinateur sur la base actualisée.
- 2026-12-25 — Relecture de la PR #433 sur `fec0836220b7544e907fffa2c3888e02a1a845d4`. Extension à `backend/src/routes/backup.ts` et `backend/src/openapi/openapi.test.ts` pour décrire et contrôler dans le document OpenAPI le conflit HTTP 409 lors de l’export d’un fichier spécial. Aucun changement de schéma, de droit ou de route.
- Les quatre constats sont reproduits localement (11 échecs et 2 témoins réussis). Les fonctions du frontend interpolent le chemin dans `src` et `srcset`. Le nettoyage refuse maintenant les noms ambigus dès l’aperçu et à chaque relecture, y compris si un fragment, une requête ou un encodage apparaît après confirmation. La restauration du nom littéral `<uuid>.webp#old.jpg` reste possible. L’arrêt complet et l’accès exclusif restent nécessaires.
- Avec un JPEG dégradé et un WebP lisible de même radical, le ZIP perdait trois copies. Dans les deux ordres d’insertion, il conserve maintenant les cinq fichiers à l’octet près après restauration et régénération, accepte sept entrées et refuse le même export avec un plafond de six. Une erreur de lecture simulée (`EACCES`) laisse visible une seule alerte de volume non monté si nécessaire, sans bilan fictif.
- Mesures locales par rapport à `fec08362` (lignes / complexité maximale ESLint). `photoInventory.ts` 116 / 7 → 117 / 7, `uploadsCheck.ts` 168 / 5 → 184 / 4 pour séparer le montage de la lecture, `backupService.ts` 754 / 11 et `routes/backup.ts` 118 / 4 inchangés. Seul `extractUploads` reste au-dessus de 10, sans modification. Les scénarios réutilisent les préparations des suites existantes. `routes/backup.test.ts` 2 340 / 9 → 2 389 / 9, `cleanup-photos.test.ts` 221 / 4 → 251 / 4, `uploadsCheck.test.ts` 336 / 2 → 361 / 4 et `openapi.test.ts` 425 / 4 → 434 / 4. Analyse des deux archives backend, 59 constats avant et après, aucun nouveau, sans changement des exclusions.
- Contrôles locaux de relecture, Node 26.15.0. Les 15 scénarios des quatre constats passent, dont deux cas tardifs ajoutés après reproduction. Les 2 656 tests backend exécutés passent sur 105 fichiers, y compris les limites C-69/C-70 et les protections de restauration C-97. Les trois tests de performance restent à reprendre avec les essais isolés. Couverture de 99,62 % des lignes, 96,43 % des branches, 99,48 % des fonctions et 99,09 % des instructions. Estimation sur le diff local, 20 lignes exécutables sur 20 depuis la relecture et 190 sur 194 (97,9 %) depuis la base commune `6701ecc4`. La description OpenAPI ne crée aucune instruction et son test contrôle le document produit. Formatage, lint, types, compilation, schéma Prisma, génération des contrats sans différence, 24 tests Node (guides, plan et qualité) et validation du plan réussis. Simulation ciblée sans chemin hors périmètre. Aucun essai Docker ou navigateur à cette étape.
- 2026-12-25 — Découverte hors périmètre lors de la relecture de #433. Extension de `touches` à la seule fiche [C-106](C-106-restore-root-photo-variants.md) pour suivre une limite préexistante de `extractUploads`, identique à `6817b160`. Sur deux ZIP synthétiques de contenus identiques, la première entrée entre `uploads/sub/U-480.webp` et `uploads/U-480.webp` fournit les octets restaurés. Les deux imports répondent HTTP 200 avec un fichier ignoré. Le rattrapage conserve ces octets, même si la variante racine est écartée. La correction de C-100 conserve les variantes partagées à l’export. La priorité à la racine lors de l’extraction relève de C-106, à signaler dans la PR à la prochaine publication.
