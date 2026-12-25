---
id: C-97
title: "Refuser les écritures pendant la restauration et isoler la bascule"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: []
touches: [backend/src/app.ts, backend/src/i18n/, backend/src/middleware/auth.ts, backend/src/middleware/errorHandler.test.ts, backend/src/middleware/errorHandler.ts, backend/src/middleware/maintenance.test.ts, backend/src/middleware/maintenance.ts, backend/src/openapi/document.ts, backend/src/openapi/openapi.test.ts, backend/src/openapi/operations.ts, backend/src/routes/backup.test.ts, backend/src/routes/backup.ts, backend/src/routes/bottles.ts, backend/src/routes/categories.ts, backend/src/routes/cocktails.ts, backend/src/routes/health.ts, backend/src/routes/ingredients.ts, backend/src/routes/menus.ts, backend/src/routes/restoreMaintenance.test.ts, backend/src/routes/restoreReads.test.ts, backend/src/routes/restoreUploads.test.ts, backend/src/routes/units.ts, backend/src/services/apiTokenService.ts, backend/src/services/availabilityService.ts, backend/src/services/backupService.ts, backend/src/services/cocktail/imageVariants.ts, backend/src/services/maintenance.test.ts, backend/src/services/maintenance.ts, backend/src/services/parallelReads.test.ts, backend/src/services/parallelReads.ts, backend/src/services/settingsService.ts, backend/src/test/gate.ts, backend/src/test/restore.ts, docs/operations.md]
sources: ["14-audit.md §BE-01", "14-audit.md §BE-04", "14-audit.md §BE-10", "14-audit.md §Accords"]
branch: feature/C-97-restore-maintenance
pr: 427
---

## Contexte

Le verrou actuel coordonne restaurations et exports. Une écriture ordinaire peut encore chevaucher la fermeture de SQLite et l’échange des photos.

## Problème constaté

Une perte dans le WAL, une mauvaise association de photo ou une écriture dans la nouvelle base sont plausibles, sans course reproduite lors de l’audit.

## Ce qu'il faut faire

Commencer par suspendre la restauration dans les tests. Dès sa prise en charge, refuser les nouvelles écritures et laisser finir celles engagées. Permettre les lectures pendant la préparation. Avant le checkpoint, fermer brièvement tout accès aux données, attendre les opérations restantes puis rouvrir après reconnexion ou retour arrière sûr. Inclure API, MCP, photos et travaux différés.

## Critères d'acceptation

- [x] Aucune écriture acceptée ne traverse la bascule. Le refus temporaire est explicite et traduit. Les conflits existants entre exports et restaurations restent couverts.
- [x] Les lectures publiques et privées sont suspendues pendant la seule bascule. Les données et photos concordent après succès ou échec.
- [x] Les tests démontrent la libération du verrou sur les chemins d’erreur et l’absence d’interblocage.

## Tests à ajouter ou adapter

Utiliser `holdNextRestore` et partager la barrière de test existante. Croiser PUT, photo, lecture et restauration, puis connexion coupée et échec après renommage. Vérifier la copie précédente et le retour arrière. Mesurer séparément la pause maximale sur archive synthétique volumineuse face au délai de santé.

## Points d'attention

Ne pas compter la restauration parmi les écritures qu’elle attend. Une réponse HTTP terminée ne garantit pas la fin du travail. Aucune réécriture asynchrone sur la seule hypothèse BE-04.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (BE-01, BE-04, BE-10, Accords).
- 2026-12-25 — Phase 1, base `0af5664c`, Node 26.15.0. Sur SQLite de test en WAL, `holdNextRestore` suspend la fermeture de Prisma. Avant correction, le PUT des paramètres et le remplacement d’une photo répondent tous deux 200. Après correction, tous deux répondent 503. Le test démontre le chevauchement, sans établir de corruption du WAL.
- Périmètre étendu au service de maintenance commun à HTTP et aux travaux en arrière-plan, à la gestion des erreurs pour libérer les admissions interrompues avant le gestionnaire, aux services des paramètres et des jetons pour éviter les écritures implicites en lecture et à la santé pour suspendre son SELECT. La collecte et le document OpenAPI décrivent le 503, les tests associés vérifient ces chemins et isolent le double échec de reconnexion.
- Accord 6. Le processus unique attend les écritures admises, y compris les générations de miniatures en file. Les requêtes MCP accèdent aux données par les routes qui contrôlent chaque opération. Avant le checkpoint, la bascule attend aussi les lectures. L’import cède son admission avant de prendre le verrou. Les tests couvrent les clients déconnectés, la copie précédente et le retour arrière après renommage. Si le retour arrière échoue à son tour, la maintenance persiste jusqu’à intervention.
- Mesure BE-04 séparée hors Docker, sur stockage local. ZIP de 189 308 720 octets produit par le service avec 480 JPEG synthétiques de 1 Mio chacun (image de test, 384 Kio aléatoires et remplissage nul), base de 208 896 octets. Trois restaurations, sonde HTTP indépendante toutes les 20 ms sur le port de test. Latences maximales de 1 770, 1 598 et 1 865 ms, écart maximal de 1 882 ms entre deux réponses 200, sous les 5 s du contrôle de santé. Aucun 503 échantillonné dans cette série, le test avec barrière vérifie le refus pendant la bascule. Ces mesures n’engagent ni les volumes réseau ni les machines plus lentes. Extraction synchrone conservée.
- Vérifications locales de phase 1. `db:check`, types, compilation, lint, formatage et génération des contrats réussis, sans changement des types frontend. Sur 99 fichiers backend, 2 589 tests réussis, les 3 scénarios de `scripts/performance on a tiny menu` exclus pour éviter le banc. Couverture de 99,70 % des lignes, 96,56 % des branches, 99,55 % des fonctions et 99,18 % des instructions. Estimation sur le diff local incluant les fichiers nouveaux avec `delta-coverage-lib.mjs`, 107 lignes exécutables couvertes sur 107. Les 245 tests Node des scripts GitHub, du plan, des guides, des issues, des dépendances et des étiquettes passent. Plan valide, `git diff --check` et simulation ciblée sans chemin hors périmètre. Les validations ciblée et complète sur moteur privé restent à faire.
- Limites du verrou en mémoire. Un seul processus doit gérer la base et les photos. Un téléchargement lent ou une opération bloquée peut prolonger l’attente. Le suivi des promesses repose sur les routeurs Express montés directement, comme la collecte OpenAPI. Un travail lancé sans attendre sa promesse doit s’enregistrer séparément, comme les miniatures.
- 2026-12-25 — Extension à `middleware/auth.ts`. Express répond directement à `OPTIONS` sans exécuter le gestionnaire qui libère les opérations. Reproduit avant correction (restauration en attente après un `OPTIONS` public). Seule l’authentification peut alors accéder aux données, elle enregistre sa propre lecture jusqu’à la fin de la vérification. Les tests après correction confirment que la bascule attend cette lecture, puis reprend. Les 120 tests ciblés d’authentification, de sauvegarde et de maintenance passent.
- Les trois tests de performance écartés en phase 1 passent séparément avec Node 26.15.0 sur données synthétiques. Le premier vérifie la stabilité de la réponse et le nombre de lectures pour 1 et 10 recettes, avec 0 puis 5 puis 0 bouteilles supplémentaires, sans préchauffage et avec un seul échantillon. Les deux autres interrompent des séries prévues pour 5 000 échantillons (10 recettes, 0 bouteille supplémentaire) par SIGINT et SIGKILL et vérifient l’arrêt et le nettoyage. Ces tests ne mesurent pas la pause de santé.
- Tailles et complexité cyclomatique maximale par fichier (lignes / score ESLint, depuis la base `ac171bc1`). Les seules fonctions de production au-dessus de 10 existaient déjà (`toHttpError` 11, `extractUploads` 11 et `addUploads` 15). `replaceLiveData` passe de 5 à 3, `restoreBackup` de 3 à 2. `installBackup` (5) isole la période critique et le retour arrière. Les fichiers déjà longs conservent les mécanismes de sauvegarde et leurs scénarios historiques. Le suivi des opérations et les scénarios indépendants sont séparés.

| Fichier sous `backend/src` | Avant C-97 | Revue `cd474ddf` | Après corrections |
|---|---:|---:|---:|
| `app.ts` | 150 / — | 154 / — | 154 / — |
| `middleware/auth.ts` | 164 / 5 | 171 / 5 | 171 / 5 |
| `middleware/errorHandler.test.ts` | 268 / 2 | 271 / 2 | 271 / 2 |
| `middleware/errorHandler.ts` | 103 / 11 | 107 / 11 | 107 / 11 |
| `middleware/maintenance.test.ts` | — | 29 / 1 | 29 / 1 |
| `middleware/maintenance.ts` | — | 58 / 7 | 75 / 7 |
| `openapi/document.ts` | 394 / 10 | 402 / 7 | 402 / 7 |
| `openapi/openapi.test.ts` | 411 / 4 | 425 / 4 | 425 / 4 |
| `openapi/operations.ts` | 170 / 5 | 174 / 5 | 174 / 5 |
| `routes/backup.test.ts` | 2 142 / 9 | 2 294 / 9 | 2 312 / 9 |
| `routes/backup.ts` | 113 / 4 | 117 / 4 | 118 / 4 |
| `routes/bottles.ts` | 380 / 10 | 380 / 10 | 382 / 10 |
| `routes/categories.ts` | 177 / 5 | 177 / 5 | 178 / 5 |
| `routes/cocktails.ts` | 283 / 2 | 283 / 2 | 285 / 2 |
| `routes/health.ts` | 39 / 2 | 47 / 3 | 47 / 3 |
| `routes/ingredients.ts` | 193 / 3 | 193 / 3 | 194 / 3 |
| `routes/menus.ts` | 289 / 8 | 289 / 8 | 290 / 8 |
| `routes/restoreMaintenance.test.ts` | — | 214 / 2 | 194 / 2 |
| `routes/restoreReads.test.ts` | — | — | 165 / 6 |
| `routes/restoreUploads.test.ts` | — | — | 147 / 7 |
| `routes/units.ts` | 182 / 5 | 182 / 5 | 183 / 5 |
| `services/apiTokenService.ts` | 134 / 4 | 135 / 4 | 135 / 4 |
| `services/availabilityService.ts` | 571 / 10 | 571 / 10 | 572 / 10 |
| `services/backupService.ts` | 745 / 15 | 755 / 15 | 765 / 15 |
| `services/cocktail/imageVariants.ts` | 246 / 8 | 254 / 8 | 254 / 8 |
| `services/maintenance.test.ts` | — | 41 / 1 | 41 / 1 |
| `services/maintenance.ts` | — | 63 / 4 | 63 / 4 |
| `services/parallelReads.test.ts` | — | — | 31 / 1 |
| `services/parallelReads.ts` | — | — | 20 / 2 |
| `services/settingsService.ts` | 17 / 1 | 31 / 3 | 31 / 3 |
| `test/gate.ts` | — | 24 / 1 | 24 / 1 |
| `test/restore.ts` | — | — | 46 / 1 |

- 2026-12-25 — Mesure complémentaire BE-04 sur la même archive avant et après correction. Sonde HTTP indépendante sur la boucle locale, 20 ms après chaque réponse. Même stockage local, Node 26.15.0, SQLite de test en WAL de 208 896 octets, même ZIP de 189 307 110 octets (480 JPEG synthétiques de 1 Mio chacun, dont 384 Kio aléatoires). Les modules modifiés ont été lus en mémoire depuis les deux commits, sans changer de worktree. Les trois restaurations sur `0af5664c` donnent des latences maximales de 2 259, 1 380 et 1 726 ms et un intervalle maximal de 2 279 ms entre deux réponses 200. Sur `f1262377`, 2 068, 1 577 et 1 497 ms, intervalle maximal de 2 090 ms. Les 54 sondes répondent 200. Les intervalles observés restent sous 5 s. Série courte, ordre fixe, cache et charge de la machine partagée non maîtrisés. On ne peut en déduire ni un gain de vitesse ni une garantie sur un autre support.
- 2026-12-25 — Premier ciblé sur `f1262377`, 24 commandes réussies. La référence `origin/develop` avait avancé à `ac171bc1` (#424) au moment du relevé de `verify`, mais l’ancêtre commun était encore `0af5664c`. Après fusion locale de #424, reprise pour valider le code réuni. Premier relevé de la suite principale, marges de 99 requêtes sur ordinateur (501 sur 600, dont une sans réponse) et 399 sur mobile (201 sur 600). Aucun parcours ajouté, aucun 429 ni incohérence. Marge inférieure à 100 suivie par D-83 (#425), sans répétition pour améliorer le chiffre.
- 2026-12-25 — Sur `8782c63a4dab82079c4c163c676adece9ddc4c42`, base `ac171bc1004cd7102d0a37771ab70bf73f22b442`, `verify.mjs C-97 --targeted --frontend-workers 3 --json` réussit les 24 commandes, arborescence propre, aucun chemin hors périmètre, `complete: false`. Les 465 tests Node (dont 10 sur le lancement E2E), les 2 600 tests backend, les deux passages Smoke et les 31 parcours Chromium sur ordinateur et 14 sur mobile passent. Marges de 99 sur ordinateur (499 réponses et 2 requêtes sans réponse, 501 comptées) et 400 sur mobile (200 comptées), sans 429 ni incohérence. Suivi D-83 (#425). Les couvertures globale et différentielle ne font pas partie du mode ciblé.
- Aucun changement de schéma, de volume ou de paramétrage. Aucune action de mise à niveau requise pour le déploiement à un seul processus backend. La vérification complète et la relecture indépendante restent à réaliser sur la base intégrant #425.

- 2026-12-25 — Reprise locale après la revue de `cd474ddf`. Sur les trois routes multipart, une coupure pendant l’authentification laisse la restauration suivante en attente au-delà des 2 s du test. Multer démarrait après l’événement de fermeture. Extension aux routes des cocktails et bouteilles pour placer le même contrôle juste avant chaque analyse, comme pour les sauvegardes. Une coupure pendant la réception était déjà gérée par Multer. Les six cas sur socket locale passent après correction, y compris le contrôle de fin d’authentification, de suppression du ZIP partiel avant le checkpoint et de reprise de la santé.
- Pendant la préparation, les POST d’export groupé de cocktails et d’aperçu d’import de cocktails et de bouteilles passent de 503 à 200 avec une session autorisée. Les confirmations restent à 503, les conflits de sauvegardes à 409. Les tests reproduisent le refus MCP de l’aperçu, vérifient ensuite cet outil et l’export par Code Mode, le maintien des restrictions des jetons et les 503 pendant la bascule. Tout nouveau POST sans écriture devra aussi être identifié comme lecture pour la maintenance.
- Extension aux routes des catégories, ingrédients, menus, unités et au service de disponibilité. Sur chacun des cinq chemins, avant correction, le checkpoint précède une lecture retardée quand une autre échoue. Le nouvel auxiliaire `parallelReads` lance les requêtes une seule fois en parallèle, attend les autres en cas d’erreur et conserve la première erreur. Après correction, la lecture SQL se termine avant le checkpoint dans les cinq cas. Même défaut reproduit dans l’export de sauvegarde annulé pendant une ouverture de photo. Une restauration concurrente répondait 200, elle répond désormais 409 jusqu’à la fin de la lecture, puis 200.
- Les tests des envois de fichiers interrompus, des lectures et des requêtes différées sont séparés des anciens scénarios de sauvegarde. `test/restore.ts` mutualise la préparation SQLite en WAL, le nettoyage et la suspension d’authentification. Aucun nouveau score de complexité supérieur à 10. Les modifications des longues routes se limitent à l’admission multipart ou à l’attente des lectures. Les mesures de santé précédentes concernent les commits indiqués, pas cette reprise.
- Contrôles locaux sur Node 26.15.0, sans Docker. Les 115 tests ciblés passent, puis 2 612 tests du paquet backend sur 103 fichiers. Les 3 tests de la commande de performance sur petit menu restent exclus de cette reprise sans banc. Couverture de 99,70 % des lignes, 96,56 % des branches, 99,55 % des fonctions et 99,18 % des instructions. Estimation locale par `delta-coverage-lib.mjs`, nouveaux fichiers inclus, 29 lignes couvertes sur 29 depuis `cd474ddf` et 143 sur 143 depuis `ac171bc1`. Schéma, types, compilation, contrats, lint, formatage et plan valides. Aucune modification du frontend. Les vérifications ciblée et complète ainsi que la relecture restent à refaire sur la base actualisée après #426.
- 2026-12-25 — Corrections dans `75f56f35`, puis intégration locale de #425 et #426. Les 244 tests de régression réussissent, y compris les trois scénarios de performance sur menu synthétique. Les six interruptions multipart, les cinq lectures sœurs, les POST de lecture et les accès MCP, l’annulation de l’export, la santé et les retours arrière passent sur la base actualisée.
- Nouvelle sonde BE-04, même protocole et même archive pour les deux versions de cette série (189 307 297 octets, 480 JPEG synthétiques de 1 Mio, SQLite en WAL de 208 896 octets). Sur `cdb71509`, les trois latences maximales sont de 1 374, 1 306 et 1 293 ms, avec un écart maximal de 1 397 ms entre réponses 200. Sur `6c8d28d8`, elles sont de 1 741, 1 318 et 1 310 ms, avec un écart maximal de 1 763 ms. Les 54 sondes répondent 200 sous le délai de 5 s. Le test avec barrière vérifie séparément le 503. La série courte, l’ordre fixe, le cache et la charge partagée ne permettent pas d’attribuer cet écart au correctif ni de garantir ce délai sur un autre stockage.
- Clôture sur `6c8d28d8bae9bfd1bd557d5fc8f8b077dfdf8267`, base `cdb71509cf35ec08eafa913fccf633601e58acd4`. Les 24 commandes de `verify.mjs C-97 --targeted --frontend-workers 3 --json` réussissent sur l’arborescence propre, sans chemin hors périmètre, `complete: false`. Les 496 tests Node, les 2 615 tests backend sans exclusion et les deux passages Smoke réussissent. Les trois profils de D-83 passent avec 302 requêtes libres sur 600 pour `chromium-main` (18 tests), 400 pour `chromium-public` (14) et 399 pour `mobile` (14), sans requête sans réponse, 429 ni incohérence. Le bilan complet sur le dernier commit et la nouvelle relecture relèvent de la PR #427.
