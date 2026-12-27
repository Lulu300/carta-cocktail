---
id: C-115
title: "Diagnostiquer l’affichage de photos différentes qui partagent les mêmes copies réduites"
phase: C
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-110]
touches: [docs/plan/tasks/C-115-photos-sharing-reduced-copies.md, docs/plan/tasks/D-84-plan-relative-links.md]
sources: []
branch: docs/C-115-photos-sharing-reduced-copies
pr: 461
---

## Contexte

Le nom des copies réduites vient du nom de la photo sans son extension (`derivedVariantNames`). Deux photos référencées de même radical ont donc les mêmes copies : `photo.jpg` et `photo.webp` partout, `A.jpg` et `a.png` sur un volume insensible à la casse.

[C-106](C-106-restore-root-photo-variants.md), [C-107](C-107-nested-namesake-regenerable-variant.md) et [C-110](C-110-root-case-variant-other-copies.md) protègent ces copies à la restauration. Cette fiche suit le fait qu’elles montrent la mauvaise image.

La **perte d’une photo principale** encore référencée, plus grave, est suivie par [C-117](C-117-keep-referenced-photos.md). Elle n’est pas traitée ici.

## Problème constaté

**Prouvé par une sonde du 2026-12-26**, pendant C-110, avec une photo rouge et une photo bleue synthétiques, sur un APFS insensible à la casse et sur un APFS sensible. `photo.jpg` et `photo.webp` se comportent de même sur les deux. `A.jpg` et `a.png` ne partagent leurs copies que sur le volume insensible.

- Le rattrapage ne fait qu’un jeu de copies, celui de la première photo dans l’ordre de lecture de la base. Les noms des copies `-480.webp` et `-og.jpg` de l’autre photo désignent alors la mauvaise image.
- Un export suivi d’une restauration garde ces copies telles quelles.
- `removeImageFile` d’une des deux photos supprime les copies communes. Le rattrapage suivant refait celles de la photo restante.

**Déduit de la lecture du code, non exécuté.**

- La carte affiche la mauvaise miniature : le frontend construit les mêmes noms dans `srcset`. Aucun navigateur n’a été lancé.
- La suppression d’une recette et le remplacement de sa photo passent par `removeImageFile`, donc retirent les copies communes jusqu’au prochain rattrapage. Les routes n’ont pas été appelées.
- L’application n’a jamais produit de tels noms en pratique. La première version écrivait `<horodatage>-<aléa>.<extension>`, puis les envois ont reçu un UUID. Il faut une base ou des fichiers modifiés à la main, ou une coïncidence très improbable.

Aucune installation réelle n’a été examinée : la fréquence est inconnue.

## Ce qu'il faut faire

Un diagnostic, sans changer le comportement :

- reproduire l’affichage déduit dans un navigateur, sur la carte et dans l’aperçu de lien ;
- comparer les réponses possibles, par exemple un avertissement au démarrage ;
- proposer une suite au propriétaire, ou conclure que le [remède du guide](../../operations.md#deux-photos-pour-une-même-copie-réduite) suffit.

## Critères d'acceptation

- [x] Chaque effet déduit est reproduit ou écarté, avec la commande et le résultat.
- [x] Une recommandation chiffrée est au Journal, avec la question à poser au propriétaire si elle change le produit.
- [x] Aucune règle de refus, migration ni modification de photo n’est ajoutée par cette fiche.

## Tests à ajouter ou adapter

Aucun test permanent pour le diagnostic. Une correction retenue aura sa propre fiche et ses tests.

## Points d'attention

- Données synthétiques seulement.
- Refuser ces archives à la restauration empêcherait une instance de reprendre son propre export : C-110 l’a écarté.
- La suppression de fichiers relève de [C-117](C-117-keep-referenced-photos.md), qui passe avant celle-ci. Garder une copie commune peut aussi laisser la miniature d’une photo supprimée : tenir compte de ce que C-117 aura retenu.

## Journal

### 2026-12-26 · Découverte pendant C-110

Fiche ouverte à la demande du coordinateur après la relecture intermédiaire. Sonde temporaire retirée du worktree. Aucun code écrit.

### 2026-12-26 · Cas destructif séparé

À la demande du coordinateur, la perte d’une photo principale a sa propre fiche, [C-117](C-117-keep-referenced-photos.md), en priorité haute. Cette fiche reste le diagnostic de l’affichage.

### 2026-12-27 · Carte et aperçus après C-117

**Recommandation.** La procédure de `docs/operations.md`, section [Deux photos pour une même copie réduite](../../operations.md#deux-photos-pour-une-même-copie-réduite), suffit pour les sources lisibles et identifiées de cet essai. Sur six recettes, trois miniatures et trois aperçus individuels étaient faux. Après réenvoi, export et restauration, tous sont corrects. L’inventaire actuel ne signale rien ici et un avertissement seul ne corrigerait aucune image. Sur ces seuls aplats, la somme des tailles par recette avant déduplication atteint 57 742 octets pour les six principales, contre 2 388 à 480 px et 7 872 à 960 px.

#### Commandes exécutées et conditions de reproduction

Campagne photo sur `2e79fb279b262663158fb23ff4634a1ec80f9092`, Node 26.15.0. Commandes lancées depuis la racine, avec les sondes temporaires dans `$D`. Pour les rejouer, partir d’un répertoire de travail neuf à cette révision, sans `backend/.env`. La sonde s’arrête si ce fichier existe. Copier les deux scripts dans un dossier privé neuf sans résultats et faire pointer `$D` dessus. La sonde exige des dossiers de sortie absents au départ. L’audit relit uniquement `first` et `second` à côté des scripts.

```sh
export PLAYWRIGHT_BROWSERS_PATH=0 PLAYWRIGHT_SKIP_BROWSER_GC=1
(cd backend && npm ci --no-audit --no-fund && npm run build)
(cd frontend && npm ci --no-audit --no-fund && node_modules/.bin/vite build)
(cd e2e && npm ci --no-audit --no-fund && node_modules/.bin/playwright install chromium --only-shell)
node "$D/probe.cjs" first
node "$D/probe.cjs" second reverse
node "$D/audit.cjs"
git log --oneline -G 'uniqueSuffix|randomUUID\(\).*extensionOf|randomUUID\(\).*FILE_EXTENSIONS' -- backend/src/routes/cocktails.ts backend/src/services/cocktail/imageVariants.ts backend/src/services/cocktail/cocktailImage.ts
```

**Pour refaire l’essai sans les sondes**, travailler exclusivement sur deux instances jetables successives. Avant de charger le backend, définir `NODE_ENV=test`, un `JWT_SECRET` aléatoire, `DATABASE_URL=file:<chemin absolu neuf>` et un `UPLOAD_DIR` privé vide. Laisser `PUBLIC_BASE_URL` vide. Dans `backend/`, appliquer `node_modules/.bin/prisma migrate deploy`. Avec le client de `dist/lib/prisma`, créer un administrateur fictif et un menu public `test` de huit recettes disponibles, chacune avec une dose d’eau.

Sur un même serveur Express lié exclusivement à `127.0.0.1` (port 0), servir l’application réelle `backend/dist/app` pour `/api/` et `/uploads/`, et `frontend/dist` avec son index pour `/menu/test`. Déclencher le rattrapage avec `await backfillImageVariants(prisma)` de `backend/dist/services/cocktail/imageVariants`.

Créer avec Sharp les aplats de 1440 × 1080 (rouge `#eb2531`, bleu `#1945ed`) au format de leur extension et inscrire les noms dans `Cocktail.imagePath`. Le tableau donne l’ordre de lecture observé au premier essai. Le second inverse les références de chaque paire à fichiers identiques. Toujours placer la recette de `photo.webp` en tête du menu.

| Recettes | Première photo lue | Seconde photo lue | Couleur commune après rattrapage, premier puis second essai |
| --- | --- | --- | --- |
| 1 et 2 | `photo.jpg` rouge | `photo.webp` bleue | rouge puis bleue |
| 3 et 4 | `miroir.webp` bleue | `miroir.jpg` rouge | bleue puis rouge |
| 5 et 6 | `A.jpg` rouge | `a.png` bleue | rouge puis bleue |

**Témoin distinct.** La principale bleue de 8, `old-480.webp`, occupe la place de la petite copie de `old.jpg` rouge (7). Seule la 480 de 7 est fausse, dès le départ. Sa 960 et son JPEG sont ensuite rouges.

#### Observations et contrôles à reproduire

**Carte.** Utiliser Chromium 159 avec Playwright 1.65.1, en contexte neuf de 1280 × 950 pixels CSS pour chaque mesure de carte ou d’aperçus, avec les service workers bloqués et les requêtes hors origine refusées. Seul le premier essai mesure `/menu/test` avant rattrapage, à densité 1. Les 480 absentes donnent 404 puis les six bonnes principales. Au second essai, exporter le ZIP nu avant tout rattrapage.

Le rattrapage crée 14 fichiers dont neuf pour les trois paires. La première source lue fournit les trois copies communes, sans tri garanti par Prisma. Aux densités 1 et 2 (480 et 960 px), les recettes 2, 4 et 6 montrent l’autre photo dans les deux essais. À densité 4 dans le second, Chromium charge les six bonnes principales.

Pour contrôler le fichier choisi, relever après chargement dans la console du navigateur les mêmes attributs que la sonde Playwright, par exemple avec `Array.from(document.querySelectorAll('a[href*="/cocktail/"] img'), i => [i.src, i.srcset, i.currentSrc])`. Comparer la couleur décodée et le SHA-256 du corps réseau au fichier servi. Pour Bleu 2, `src` vise `photo.webp` bleu (`464c54b896`), distinct de `photo.jpg` rouge (`8e556fa0f9`). Pourtant `currentSrc` donne `photo-480.webp` rouge (`89313d9aec`) ou `photo-960.webp` rouge (`e8b8508b83`), HTTP 200 sans repli.

**Aperçus locaux.** Naviguer dans Chromium sur `GET /api/public/share/menu/test/cocktail/:id` puis sur l’URL de `og:image`. Les titres et `og:url` distinguent les recettes, mais trois JPEG sur six montrent l’autre photo. Pour 1 et 2, `photo-og.jpg` est rouge (`9b45110e3e`) puis bleu (`9aeaf5e5cf`). La couverture de `GET /api/public/share/menu/test` suit ce même JPEG, donc fausse puis correcte. Ni routage nginx, ni messagerie, ni cache externe éprouvés.

**Archives.** Avec le jeton de session de `POST /api/auth/login`, exécuter `GET /api/backup/export` puis `POST /api/backup/import` (champ multipart `backup`). Attendre le rattrapage automatique en mettant un second passage en file, puis se reconnecter. HTTP 200, zéro entrée ignorée. Le ZIP du premier essai restitue les 22 fichiers image à empreintes égales, erreurs comprises. Celui du second, exporté avant rattrapage avec les huit principales seules, redonne les 14 copies de cet ordre à l’identique.

**Retrait et remplacement.** Repartir du premier ZIP pour chaque série. Exécuter `DELETE /api/cocktails/:id` pour 1, 4, 5 et 7, puis sur l’autre copie `POST /api/cocktails/:id/image` avec leurs originaux (champ `image`). Huit réponses 200. Chaque série retire les neuf copies communes, même pour 4 qui ne les avait pas fournies. Les trois voisines gardent leurs octets. Avant rattrapage, la carte abandonne le `srcset` après 404 et `og:image` pointe sur la principale. Les remplacements ont déjà leurs propres copies. Après rattrapage, neuf copies justes, zéro échec. Dans les deux séries, C-117 préserve la principale de 8 et ses trois copies.

**Guide.** Sur une nouvelle restauration du premier ZIP, vérifier les associations en lisant sa base avec `sqlite3 -readonly`, extraire et ouvrir les huit principales, puis les renvoyer par la route admin dans l’ordre 8, 7, puis 1 à 6. Vérifier la carte et les aperçus, exporter et restaurer. Huit recettes et couverture correctes, huit nouvelles principales intactes au retour, 24 copies recréées. Le réenvoi a changé les octets de cinq principales. Les cinq JPEG régénérés dont l’empreinte change montrent toujours le rouge ou le bleu attendu. Pour Bleu 6, les valeurs RVB passent de (25, 69, 236) à (25, 68, 235). Garder hors instance les originaux et le ZIP initial intacts. En cas de source manquante, illisible ou ambiguë, s’arrêter.

**Origine des noms.** L’historique montre horodatage et aléa avec extension en `ee14d7c3`, UUID avec extension en `dc9d456c`, puis UUID et WebP fixe en `763b635d`. Les anciens formats permettaient une coïncidence de radical avec des extensions différentes. Les douze envois donnent douze noms UUID v4 distincts. Les noms initiaux ont été imposés pour l’essai. « Jamais en pratique » reste invérifiable. La fréquence en production est inconnue.

**Volume.** Les deux dossiers sont sur le même APFS insensible à la casse. Pour chacun des trois suffixes, les chemins en `A` et `a` désignent le même fichier (même appareil, même inœud). Le volume sensible de la sonde précédente n’a pas été retesté.

### 2026-12-27 · Suivi distinct du lien vers le guide

La relecture a révélé que le tableau généré résout le lien relatif préexistant depuis un autre dossier que la fiche. D-84 suit ce défaut séparément. Le périmètre `touches` inclut donc la nouvelle fiche `D-84-plan-relative-links.md`. Le générateur reste inchangé.

### 2026-12-27 · Intégration après E-104

Fusion locale de `6caaee7eb5963a3ed1818d454f18d197ab3c754d` dans `4f7313f7` sans conflit. Les huit fichiers entrants sont distincts des deux fiches. Les deux diffs comparés avant et après intégration sont identiques dans chaque sens. Les contrôles de la branche intégrée sont distincts de la campagne photo sur `2e79fb27`, qui n’a pas été rejouée. Aucun changement de comportement en production dans C-115.

Après simulation, `node scripts/workflow/verify.mjs C-115 --targeted --json --frontend-workers 3` réussit les 11 commandes sur `65300f9c` propre, dont les contrôles de parité Compose et des workflows. Les deux fiches sont dans le périmètre. La [PR 461](https://github.com/Lulu300/carta-cocktail/pull/461) porte le bilan complet du dernier commit. D-84 reste à faire séparément.
