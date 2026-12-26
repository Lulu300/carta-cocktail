---
id: C-108
title: "Répondre 400 à la restauration d’un ZIP contenant deux entrées de même nom"
phase: C
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-107]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts, docs/plan/tasks/C-110-root-case-variant-other-copies.md, docs/plan/tasks/C-114-backup-read-error-invalid.md]
sources: []
branch: fix/C-108-duplicate-zip-entry-names
pr: 443
---

## Contexte

La restauration refuse une archive invalide avec HTTP 400 (`errors.invalidBackup`) et conserve les données en place. `openArchive` traduit les erreurs levées à l’ouverture du ZIP, et `readEntry` celles de la décompression.

## Problème constaté

**Découverte pendant [C-107](C-107-nested-namesake-regenerable-variant.md), le 2026-12-26.** Un ZIP dont deux entrées portent exactement le même nom reçoit HTTP 500. `adm-zip` 0.6 ouvre l’archive, puis lève `ADM-ZIP: Duplicate entry name` au premier `getEntries()`. Cet appel se trouve dans `checkArchive`, hors du traitement d’erreur d’`openArchive`.

Le code est identique avant C-107. L’erreur survient avant toute écriture : la base et les photos ne sont pas remplacées. L’export de l’application ne produit pas de noms en double, le cas demande donc un ZIP fabriqué ou modifié.

## Ce qu'il faut faire

Traiter cette erreur comme les autres archives illisibles : HTTP 400 `errors.invalidBackup`, sans changer la réponse des ZIP valides.

## Critères d'acceptation

- [x] Un ZIP avec deux entrées de même nom reçoit HTTP 400, et la base, les photos et la session en place sont conservées.
- [x] Les archives valides et les trois plafonds de [C-69](C-69-backup-restore-limits.md) ne changent pas.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), construire l’archive en renommant une entrée dans les octets du ZIP, comme le fait `withRawEntryName`. Vérifier le statut et les données en place.

## Points d'attention

Ne pas envelopper toute la restauration dans un `catch` qui transformerait une erreur d’entrée ou de sortie en 400.

## Journal

### 2026-12-26 · Première phase locale

**Correction.** `openArchive` appelle `getEntries()` dans son traitement d'erreur. `adm-zip` ne lit la table des entrées qu'à ce premier appel, depuis les octets déjà en mémoire : aucune erreur d'écriture ni conflit n'entre dans ce `catch`. L'ordre des trois plafonds de C-69 ne change pas.

**Effet voisin.** Un répertoire central illisible passait par le même appel et recevait aussi HTTP 500. Il reçoit maintenant HTTP 400 `errors.invalidBackup`, avec un cas de test.

**Avant et après.** Sur des archives synthétiques, les quatre nouveaux cas (photo, `database.db` et `metadata.json` en double, répertoire central cassé) recevaient 500 avant la correction. Ils reçoivent 400 après. Les cas de doublon vérifient la base, la photo, la session, un jeton d'API, l'absence de copie de secours, de plancher de session et de reste temporaire, puis la restauration de l'archive saine.

**Contrôles locaux (Node 26).** Formatage, lint, types et build du backend réussis. `backup.test.ts` : 197 tests. Suite du backend : 110 fichiers et 2 838 tests. Couverture : 99,11 % des instructions, 96,48 % des branches, 99,50 % des fonctions, 99,63 % des lignes. Lignes modifiées : 3 sur 3. Rapport de maintenabilité : aucun nouveau constat.

**Hors périmètre, à décider par le coordinateur.** Le même `catch` couvre depuis avant cette tâche la lecture du fichier reçu par `new AdmZip(zipPath)` : une erreur d'entrée ou de sortie à ce moment reçoit HTTP 400. Constat par lecture du code, non reproduit et non modifié ici.

**Reste à faire.** Validation complète sous garde (`verify --full`, dont la parité Compose, les images Docker, Smoke et Playwright), PR, relecture indépendante et clôture.

### 2026-12-26 · Décision de C-110 et limite restante

**Extensions de `touches`.** La fiche [C-110](C-110-root-case-variant-other-copies.md) pour y transmettre la réponse du propriétaire, et la nouvelle fiche [C-114](C-114-backup-read-error-invalid.md). Aucun code n’est changé par ces deux ajouts.

**Pas de nouvelle entrée ou sortie.** Lecture d’`adm-zip` 0.6.1 : `getEntries()` analyse le contenu déjà lu en mémoire par le constructeur, et son chemin d’analyse n’appelle pas le système de fichiers. `checkArchive` faisait déjà cet appel en premier. Seul le traitement de ses erreurs change.

**Limite non corrigée ici.** Le `catch` d’`openArchive` couvre toujours la lecture du fichier par le constructeur, comme avant cette tâche : une erreur d’entrée ou de sortie à ce moment reçoit HTTP 400. Une sonde confirme que le constructeur lève `EACCES` sur un fichier sans droit de lecture. La réponse HTTP n’est pas reproduite. Le correctif relève de C-114, identifiant libre au moment de sa création.

La fiche passe en `review` : la validation sous garde, la PR et la relecture restent à faire.

### 2026-12-26 · Retours de la relecture intermédiaire

La relecture de `506322ca4532dc36f80cf359ddc6c38eea6e4048` ne trouve aucun défaut dans le code. Ses trois remarques mineures sont traitées au commit `5b7ac5e49a4d2c7a08f9201688afdf3c8a47aec0`, sans changement de production : C-110 cite les sessions et les jetons d'API, les espions du bloc de validation sont restaurés même après un échec, et les cas de doublon vérifient la suppression du ZIP reçu.

**Trois situations à distinguer.**

| Situation | Avant C-108 | Après | Preuve |
| --- | --- | --- | --- |
| Nom d'entrée en double (photo, `database.db`, `metadata.json`) | 500 | 400 | trois tests |
| Répertoire central corrompu | 500 | 400 | un test |
| Échec de lecture du ZIP reçu, défaut préexistant | 400 | 400, voir C-114 | code et sonde du constructeur, réponse HTTP non reproduite |

**Avant et après, sur les tests de `5b7ac5e4`.** `backup.test.ts`, `backupService.test.ts` et `imageVariants.test.ts` : 226 réussites avec le service corrigé. Avec le `backupService.ts` de `f7149b56`, les quatre nouveaux cas échouent (500 au lieu de 400) et les 222 autres réussissent.

**Rattrapage.** Un premier passage après correction avait un échec venant du test : le rattrapage lancé par la restauration saine d'un cas ajoutait des copies pendant le suivant. Chaque cas de doublon attend maintenant la fin de ce rattrapage.

**Ce que couvrent les refus.**

- Doublons : statut, message en anglais ou en français, aucune déconnexion de Prisma, base, photo et ses octets, session, jeton d'API, absence de copie de secours, de plancher de session, de dossier de préparation et de base temporaire, suppression du ZIP reçu, puis restauration de l'archive saine.
- Répertoire central : statut, message, noms des cocktails, noms des fichiers de `uploads/` et absence de reste de préparation. La session, le jeton d'API, la copie de secours et le ZIP reçu ne sont pas vérifiés pour ce cas.
- Le « reste temporaire » cité dans la première phase désignait les dossiers et la base de préparation, pas le ZIP reçu.
- Le retrait du ZIP reçu après un échec de lecture reste à tester dans [C-114](C-114-backup-read-error-invalid.md).

Le test retrouve son seul fichier par l'appel qui en lit la taille, sans lister de répertoire partagé. Deux fautes temporaires, retirées ensuite, le confirment : sans la suppression dans la route, les trois cas de doublon échouent. Après un échec forcé du premier cas, les deux suivants ne trouvent plus d'espion.

**Tailles et scores ESLint (lignes / score maximal).** `backupService.ts` passe de 1 011 / 10 à 1 014 / 10, et `openArchive` reste à 2. `backup.test.ts` passe de 3 401 / 9 à 3 465 / 9. Les deux fichiers dépassaient déjà les repères de taille. Les trois lignes du service sont au seul point d'ouverture de l'archive : une extraction n'apporterait rien, et l'import de bouteilles protège le même appel avec sa propre erreur. Les cas de test restent avec les aides de restauration dont ils dépendent.

La couverture n'est pas remesurée : le code de production est identique à `27f0b4b71adcdbdc4682a6e32455484abfda0efe`, et le nombre de tests ne change pas. La fiche reste en `review`.

### 2026-12-26 · Intégration de #442, vérification ciblée et clôture

Commit de fusion `7b194be713c36166f2698dac690bf2e7fe925310`, avec `origin/develop` `4b39bec93dbd9463cd2b1abe6faa6d957e71d936` (#442), sans réécriture ni conflit. #442 touche trois fichiers du frontend et deux fiches. `backend/` est identique au commit `5b7ac5e49a4d2c7a08f9201688afdf3c8a47aec0`, sur lequel portent les tests avant et après : ils restent valables. Le formatage ne change rien.

`verify --targeted --json --frontend-workers 3` passe sur ce commit propre, sans chemin hors périmètre, avec le moteur Docker privé du lot : 2 838 tests backend sur 110 fichiers, Smoke et les 80 parcours des quatre profils.

| Pile E2E | Tests réussis | Requêtes (dont sans réponse) | Libres au pire sur 600 | HTTP 429 |
| --- | ---: | ---: | ---: | ---: |
| `chromium-main` | 26 | 321 (0) | 279 | 0 |
| `chromium-menus` | 10 | 186 (0) | 414 | 0 |
| `chromium-public` | 22 | 345 (0) | 255 | 0 |
| `mobile` | 22 | 346 (0) | 254 | 0 |

PR [#443](https://github.com/Lulu300/carta-cocktail/pull/443) vers `develop`, label `fix`. Aucune action de mise à niveau.

**Pour les notes de version.** La restauration d’un ZIP contenant deux entrées de même nom, ou dont le répertoire central est corrompu, répond maintenant HTTP 400 « sauvegarde invalide » au lieu de 500. Les données en place étaient déjà conservées.

**Reste ouvert.** [C-110](C-110-root-case-variant-other-copies.md), documentaire dans cette PR, et [C-114](C-114-backup-read-error-invalid.md).

La vérification complète porte sur la tête qui contient cette entrée. Son résultat, dont la couverture des lignes modifiées, est dans la PR avec la CI. La relecture indépendante de cette tête reste à faire.
