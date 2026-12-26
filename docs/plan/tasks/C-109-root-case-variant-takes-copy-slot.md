---
id: C-109
title: "Empêcher un fichier racine de casse différente de prendre la place d’une copie régénérable"
phase: C
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-107]
touches: [backend/src/services/backupService.ts, backend/src/routes/backup.test.ts, docs/operations.md, docs/agents/backend.md, docs/plan/tasks/C-110-root-case-variant-other-copies.md]
sources: []
branch: fix/C-109-root-case-variant-takes-copy-slot
pr: 441
---

## Contexte

Depuis [C-100](C-100-orphan-photo-cleanup.md), l’export omet les copies réduites d’un original moderne qui en est le seul propriétaire. [C-106](C-106-restore-root-photo-variants.md) compare les noms du ZIP à l’identique et laisse la création exclusive refuser les collisions du volume. [C-107](C-107-nested-namesake-regenerable-variant.md) refuse la restauration quand un fichier occupe la place d’une copie à recréer **et** qu’un fichier de sous-dossier porte le nom de cette copie.

## Problème constaté

**Sonde du 2026-12-26**, sur un volume insensible à la casse (APFS), avec une base de test et des images synthétiques.

- un original moderne `U.webp` référencé, sans ses copies dans le ZIP ;
- un autre fichier à la racine nommé comme la copie `U-480.webp` en majuscules ;
- aucun fichier de sous-dossier de ce nom.

L’import répond 200 avec `skippedFiles = 0`. Le rattrapage tient la copie pour présente et ne la recrée pas. Le fichier à la racine est servi à sa place. Le résultat est le même sur le service d’avant C-107 et après.

Sur un volume sensible à la casse, les deux fichiers coexistent et la copie est recréée.

## Ce qu'il faut faire

**Décision du propriétaire (2026-12-26).** Refuser aussi ce cas, même si certaines sauvegardes acceptées jusqu’ici ne le sont alors plus. Une instance dont le volume ne distingue pas la casse peut exporter un tel fichier s’il a été renommé à la main.

Une copie à régénérer s’entend comme dans C-107 : absente de la racine du ZIP sous son nom exact, avec un seul original moderne qui se décode et tient dans 5 Mio.

- Si un fichier à la racine, sans homonyme en sous-dossier, entre en collision avec cette copie selon les règles du volume cible, refuser toute la restauration (HTTP 400) avant toute bascule. La base, les photos et les accès sont conservés.
- Si les deux noms peuvent coexister sur le volume, autoriser la restauration : conserver le fichier et régénérer la copie.
- Retirer alors la « limite connue » de [docs/operations.md](../../operations.md) et y décrire le refus.

## Critères d'acceptation

- [x] La décision du propriétaire est consignée.
- [x] Sur un volume où les deux noms entrent en collision, la restauration est refusée en 400 avant toute bascule, pour les trois suffixes, et la base, les photos et les accès sont inchangés.
- [x] Sur un volume où les deux noms coexistent, la restauration réussit pour les trois suffixes, le fichier est conservé et la copie régénérée.
- [x] `docs/operations.md` décrit le refus à la place de la limite connue.

## Tests à ajouter ou adapter

Dans [backup.test.ts](../../../backend/src/routes/backup.test.ts), couvrir les trois suffixes sur les deux types de volumes. Réutiliser la simulation d’un volume insensible à la casse des cas de C-107.

## Points d'attention

Ne pas écrire de fichier à partir d’un nom lu dans la base. La comparaison doit suivre les règles du volume cible.

## Journal

### 2026-12-26 · En attente de la décision du propriétaire

**Question posée au propriétaire.** Un fichier à la racine du ZIP, seul, qui ne diffère d’une copie réduite à recréer que par la casse, sans homonyme dans un sous-dossier : sur un volume où les deux noms entrent en collision, faut-il refuser la restauration (HTTP 400) avant toute bascule, ou garder le comportement actuel ?

Aucune réponse à ce jour. Rien n’est mis en œuvre.

**Reprise.** Quand le propriétaire a choisi entre ces deux comportements, puis que [C-107](C-107-nested-namesake-regenerable-variant.md) est intégrée.

### 2026-12-26 · Décision reçue

**Question posée au propriétaire, mot pour mot.** « Pour C‑109, la fiche demande ton arbitrage sur les archives sans homonyme en sous-dossier. Sur un disque qui ne distingue pas les majuscules, un fichier renommé à la racine comme “U-480.WEBP” peut remplacer silencieusement la miniature “U-480.webp”. Faut-il étendre le refus HTTP 400 à ce cas, même si certaines sauvegardes auparavant acceptées seront refusées ? Sur un disque où les deux noms peuvent coexister, la restauration resterait autorisée. »

**Réponse.** « Oui ».

L’attente consignée ci-dessus est levée. La fiche passe en `todo`, `owner: agent`. Elle reste dépendante de C-107 : l’implémentation se fera sur sa propre branche après son intégration. `docs/operations.md` est ajouté à `touches` pour la limite connue à remplacer. Aucun code n’est changé ici.

### 2026-12-26 · Première phase, locale et sans Docker

Base `a0449fbf5275a760bff66cc45642a7aac4dfae79`, code au commit local `a86e29927ae30f459fb00948c0903f2a6884cf20`, Node 26.15.0. Données synthétiques seulement. Ni Docker, ni navigateur, ni banc, ni publication. Les critères restent décochés jusqu’à la vérification réelle.

**Correction.** Une fois tous les fichiers à plat écrits dans le dossier de préparation, `requireFreeCopyNames` demande au volume si un fichier répond au nom de chaque copie régénérable absente de la racine du ZIP. Si oui, et si la photo tient dans 5 Mio et se décode encore, la restauration est refusée avec le message existant `errors.backupPhotoNameCollision`. Ce contrôle remplace celui de `putNamesakesBack`, réservé aux archives avec un homonyme en sous-dossier. Les noms cherchés dérivent d’un UUID v4 validé, présent à la racine du ZIP. Ils servent à une lecture dans le dossier de préparation, jamais à une écriture, et ce dossier ne contient aucun lien.

L’ordre du ZIP, les plafonds, les compteurs, la priorité de la copie racine (C-106) et l’aplatissement des photos illisibles, trop grandes ou partagées ne changent pas. Si une archive cumule cette collision et un chemin de sous-dossier impossible pour une autre photo, le 400 porte maintenant le message de la collision.

**Avant et après.** `backup.test.ts` et `imageVariants.test.ts`, 216 cas, sur l’APFS ordinaire et sur un volume APFS sensible à la casse :

| Service | Volume insensible | Volume sensible |
| --- | ---: | ---: |
| base | 3 échecs (200 au lieu de 400, un par suffixe) | 3 échecs (idem, collision simulée) |
| corrigé | 216 réussites | 216 réussites |

Chaque cas part d’un export réel après renommage de la copie. Le refus vérifie la base, les octets des photos, la session, le jeton d’API et l’absence de reste. Sur le volume sensible, le même ZIP est ensuite restauré sans simulation : 200, `skippedFiles = 0`, fichier renommé intact, et les trois copies identiques aux octets d’origine après rattrapage.

Sept mutations du contrôle sont détectées sur le volume sensible, six sur l’insensible. La survivante compare les noms en minuscules au lieu d’interroger le volume, ce qui y revient au même.

**Outil de test corrigé.** `foldSpelling` sondait le volume dans `uploads/`, où le fichier renommé existait déjà. Sur un volume sensible, elle ne simulait alors rien et le test échouait. Elle sonde maintenant un dossier vide.

**Cas distinct confirmé.** Pour une photo ancienne, partagée ou de plus de 5 Mio, le fichier renommé prend aussi la place de la copie sur un volume insensible. Ces photos sont hors de la décision du propriétaire : le code ne change pas pour elles. Le cas et la question à lui poser sont dans [C-110](C-110-root-case-variant-other-copies.md), seule extension de `touches`. `docs/operations.md` décrit cette limite restante.

**Contrôles backend.** Typecheck, lint, format, build, `db:check` et `contracts:generate` sans différence. 2 831 tests sur 110 fichiers passent, les trois cas `scripts/performance` écartés. Couverture : lignes 99,63 % (4406/4422), branches 96,48 % (2527/2619), fonctions 99,50 % (1213/1219), instructions 99,10 % (5010/5055). Lignes modifiées : 8/8. Rapport qualité : production 92 → 92, tests 24 → 24, aucun nouveau constat. 78 tests Node hors Docker et `build.mjs --check` passent. Frontend inchangé, sans mesure.

**Tailles et scores ESLint (lignes / score).** `backupService.ts` passe de 995 / 10 à 1 011 / 10, `backup.test.ts` de 3 339 / 9 à 3 401 / 9. `requireFreeCopyNames` 13 / 3, `putNamesakesBack` de 14 / 3 à 10 / 2, `extractUploads` de 57 / 9 à 58 / 9.

**Limites.** Une sauvegarde acceptée jusqu’ici peut recevoir 400, comme décidé. Une photo dont un fichier occupe la place d’une copie est décodée deux fois quand un homonyme de sous-dossier existe aussi. Seul `verify --targeted --dry-run` a été lancé.

**Reprise.** Sur signal du coordinateur : `verify --targeted`, publication, puis `verify --full` et relecture indépendante.

### 2026-12-26 · Relecture intermédiaire

La relecture de `8fc11d55b7ab48cfc6d51b0930c4436e4ad6236a` ne trouve aucun défaut dans le code. Quatre points de documentation sont corrigés, sans changer le code ni les tests.

1. **Conseil de récupération.** Le guide proposait sans condition de rendre au fichier le nom exact de la copie. Si c’était une autre image, l’export suivant l’aurait omise sans avertissement. Le nom exact est maintenant réservé à la vraie copie réduite. Une image à garder reçoit un nom entièrement distinct.
2. **Portée dans `docs/agents/backend.md`**, ajouté à `touches`. Le contrôle du fichier racine vaut pour toute archive, mais pour les seules copies de C-107. Celui des dossiers ne s’applique qu’aux homonymes remis en place et couvre aussi les copies anciennes et partagées.
3. **Lignes modifiées.** Le 8/8 annoncé plus haut avait été affiché sans être enregistré. La mesure est refaite après intégration et son journal conservé.
4. **Titre de C-110.** Il cite maintenant les photos de plus de 5 Mio. La fiche attend toujours la réponse du propriétaire.

Le Journal limitait le second décodage aux photos illisibles : il concerne toute photo dont la place d’une copie est occupée, avec un homonyme en sous-dossier. La phrase est rectifiée.

### 2026-12-26 · Intégration de D-80, vérification ciblée et clôture

Commit de fusion `218209048ff033c6feb4fc2573b16f623e28590e`, avec `origin/develop` `61505cffb758af817d5b040098c9b269ecd5ed11` (D-80), sans réécriture ni conflit. D-80 ne touche ni le backend ni les fichiers de cette fiche. `backend/`, `frontend/` et `e2e/` sont identiques au commit `a86e29927ae30f459fb00948c0903f2a6884cf20`, sur lequel portent les preuves des deux volumes APFS : elles restent valables.

`verify --targeted --json --frontend-workers 3` passe sur ce commit propre, sans chemin hors périmètre, avec le moteur Docker privé du lot : 2 834 tests backend sur 110 fichiers, Smoke et les 80 parcours des quatre profils.

| Pile E2E | Tests réussis | Requêtes (dont sans réponse) | Libres au pire sur 600 | HTTP 429 |
| --- | ---: | ---: | ---: | ---: |
| `chromium-main` | 26 | 321 (0) | 279 | 0 |
| `chromium-menus` | 10 | 188 (0) | 412 | 0 |
| `chromium-public` | 22 | 347 (3) | 253 | 0 |
| `mobile` | 22 | 346 (2) | 254 | 0 |

PR [#441](https://github.com/Lulu300/carta-cocktail/pull/441) vers `develop`, label `fix`. Aucune action de mise à niveau.

**Pour les notes de version.** Sur un volume insensible à la casse, une sauvegarde acceptée jusqu’ici peut recevoir HTTP 400 si un fichier à la racine de `uploads/` ne diffère que par la casse d’une copie réduite à recréer. Les données en place sont conservées.

**Reste ouvert.** [C-110](C-110-root-case-variant-other-copies.md) attend la réponse du propriétaire pour les photos anciennes, partagées ou de plus de 5 Mio. [C-108](C-108-duplicate-zip-entry-names.md) ne change pas.

La vérification complète porte sur la tête qui contient cette entrée. Son résultat, dont la couverture des lignes modifiées, est dans la PR avec la CI. La relecture indépendante de cette tête reste à faire.
