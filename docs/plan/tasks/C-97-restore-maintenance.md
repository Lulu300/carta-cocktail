---
id: C-97
title: "Refuser les écritures pendant la restauration et isoler la bascule"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: []
touches: [backend/src/app.ts, backend/src/middleware/auth.ts, backend/src/middleware/maintenance.ts, backend/src/middleware/maintenance.test.ts, backend/src/middleware/errorHandler.ts, backend/src/middleware/errorHandler.test.ts, backend/src/services/maintenance.ts, backend/src/services/maintenance.test.ts, backend/src/services/apiTokenService.ts, backend/src/services/settingsService.ts, backend/src/routes/health.ts, backend/src/routes/restoreMaintenance.test.ts, backend/src/openapi/operations.ts, backend/src/openapi/document.ts, backend/src/openapi/openapi.test.ts, backend/src/services/backupService.ts, backend/src/services/cocktail/imageVariants.ts, backend/src/routes/backup.ts, backend/src/routes/backup.test.ts, backend/src/test/gate.ts, backend/src/i18n/, docs/operations.md]
sources: ["14-audit.md §BE-01", "14-audit.md §BE-04", "14-audit.md §BE-10", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Le verrou actuel coordonne restaurations et exports. Une écriture ordinaire peut encore chevaucher la fermeture de SQLite et l’échange des photos.

## Problème constaté

Une perte dans le WAL, une mauvaise association de photo ou une écriture dans la nouvelle base sont plausibles, sans course reproduite lors de l’audit.

## Ce qu'il faut faire

Commencer par suspendre la restauration dans les tests. Dès sa prise en charge, refuser les nouvelles écritures et laisser finir celles engagées. Permettre les lectures pendant la préparation. Avant le checkpoint, fermer brièvement tout accès aux données, attendre les opérations restantes puis rouvrir après reconnexion ou retour arrière sûr. Inclure API, MCP, photos et travaux différés.

## Critères d'acceptation

- [ ] Aucune écriture acceptée ne traverse la bascule. Le refus temporaire est explicite et traduit. Les conflits existants entre exports et restaurations restent couverts.
- [ ] Les lectures publiques et privées sont suspendues pendant la seule bascule. Les données et photos concordent après succès ou échec.
- [ ] Les tests démontrent la libération du verrou sur les chemins d’erreur et l’absence d’interblocage.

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
- Tailles et complexité cyclomatique maximale par fichier (lignes / score ESLint, avant → après). Les seules fonctions de production au-dessus de 10 existaient déjà (`toHttpError` 11, `extractUploads` 11 et `addUploads` 15). `replaceLiveData` passe de 5 à 3, `restoreBackup` de 3 à 2. `installBackup` (5) isole la période critique et le retour arrière. Les fichiers déjà longs conservent les mécanismes de sauvegarde et leurs scénarios historiques. Le suivi des opérations et les scénarios indépendants sont séparés.

| Fichier sous `backend/src` | Avant | Après |
|---|---:|---:|
| `app.ts` (aucune fonction) | 150 / — | 154 / — |
| `middleware/auth.ts` | 164 / 5 | 171 / 5 |
| `middleware/maintenance.ts` | — | 58 / 7 |
| `middleware/errorHandler.ts` | 103 / 11 | 107 / 11 |
| `services/maintenance.ts` | — | 63 / 4 |
| `services/backupService.ts` | 745 / 15 | 755 / 15 |
| `services/cocktail/imageVariants.ts` | 246 / 8 | 254 / 8 |
| `services/apiTokenService.ts` | 134 / 4 | 135 / 4 |
| `services/settingsService.ts` | 17 / 1 | 31 / 3 |
| `routes/backup.ts` | 113 / 4 | 117 / 4 |
| `routes/health.ts` | 39 / 2 | 47 / 3 |
| `openapi/document.ts` | 394 / 10 | 402 / 7 |
| `openapi/operations.ts` | 170 / 5 | 174 / 5 |
| `routes/backup.test.ts` | 2 142 / 9 | 2 294 / 9 |
| `routes/restoreMaintenance.test.ts` | — | 214 / 2 |
| `services/maintenance.test.ts` | — | 41 / 1 |
| `middleware/maintenance.test.ts` | — | 29 / 1 |
| `middleware/errorHandler.test.ts` | 268 / 2 | 271 / 2 |
| `openapi/openapi.test.ts` | 411 / 4 | 425 / 4 |
| `test/gate.ts` | — | 24 / 1 |
