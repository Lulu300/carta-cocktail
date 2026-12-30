---
id: D-87
title: "Mettre à jour MSW seul après le diagnostic des imports multipart"
phase: D
lane: deps
criticite: basse
effort: S
status: done
owner: agent
depends_on: [D-85]
touches: [frontend/package.json, frontend/package-lock.json, docs/plan/tasks/E-140-multipart-file-content.md, docs/plan/tasks/D-88-jsdom-vitest-multipart.md, docs/plan/tasks/B-30-minimatch-patch.md, docs/plan/tasks/E-149-recipe-import-lost-auto-match.md]
sources: []
branch: chore/D-87-frontend-msw
pr: 509
---

## Contexte

Le propriétaire a demandé le 29 décembre 2026 de fermer [la PR 478](https://github.com/Lulu300/carta-cocktail/pull/478) sans fusion, de corriger semver séparément puis de reprendre les mises à jour par petits lots. La [PR 493](https://github.com/Lulu300/carta-cocktail/pull/493) a intégré [D-85](D-85-frontend-semver-audit.md).

## Problème constaté

Sur `841ee28d`, les 369 tests de neuf fichiers passent avec jsdom 31.0.1 et MSW 3.0.8 ou 3.0.13. Avec jsdom 31.3.0 et Vitest 5.1.2, 120 échouent dans les deux cas. Un témoin supplémentaire révèle un défaut distinct dès la référence. Le harnais perd le nom et les octets du fichier avant l’entrée dans le gestionnaire MSW.

## Ce qu'il faut faire

Passer la seule dépendance directe de développement MSW à `^3.0.13` et vérifier la résolution 3.0.13. Expliquer les changements transitifs. Consigner séparément les deux constats dans [E-140](E-140-multipart-file-content.md) et [D-88](D-88-jsdom-vitest-multipart.md) sans modifier le harnais dans ce lot.

## Critères d'acceptation

- [x] Seul MSW change parmi les dépendances directes. Le verrou résout MSW 3.0.13 et conserve la correction de D-85 (semver 6.3.2), la copie imbriquée 7.8.6 déjà présente, jsdom 31.0.1 et Vitest 5.1.2.
- [x] Les témoins JSON et ZIP, les neuf fichiers de tests et les utilitaires MSW passent avant et après. La sonde de fidélité est comptée séparément et ses six comparaisons négatives sont identiques sur les deux versions.
- [x] Les deux audits frontend, la suite frontend, la construction, le budget public et le précache sont vérifiés. Les deux suivis sont distincts.

## Tests à ajouter ou adapter

Rejouer les tests des imports et des erreurs réseau, des réponses différées et des réinitialisations sans modifier les assertions. Comparer les noms et le contenu des fichiers dans le formulaire et dans une requête construite sans appel de service. Pour les appels de service, inspecter une copie de la requête reçue par MSW et comparer les valeurs après la réponse du gestionnaire. Retirer la sonde temporaire avant validation. E-140 suit la restitution exacte des noms et des octets.

## Points d'attention

Conserver le Chromium actuel, les autres lots de dépendances et le seuil du budget public. Ne pas attribuer une limite du harnais aux navigateurs réels.

## Journal

- 2026-12-29 — Premier lot isolé après D-85. La relecture du diagnostic retrouve 118 signatures d’échec identiques entre la PR 478 et les variantes avec jsdom 31.3.0. Dans SettingsPage, un cas de refus de restauration sur `a554d0aa` devient deux variantes en anglais et en français sur `841ee28d`. Cela explique le passage de 119 à 120 échecs.

### 2026-12-29 · Comparaison avant publication

Avant le commit de dépendances `f268b9a5`, la comparaison porte sur la référence `841ee28d` (A) puis sur le manifeste et le verrou finalement enregistrés dans ce commit (B). Sous Node 26.15.0 et npm 11.21.3, `npm ci`, `npm ls --all` et les audits du verrou avec et sans dépendances de développement passent sur A et B. Les six parents en `^6.3.1` conservent semver 6.3.2 et typescript-estree sa copie 7.8.6. Vitest et sa couverture restent en 5.1.2, jsdom en 31.0.1 et undici npm en 8.13.1.

MSW 3.0.13 exige des versions plus récentes de cinq dépendances. Le verrou résout `@mswjs/interceptors` 0.45.16, `rettime` 0.11.13, `tough-cookie` 6.1.1 partagé avec jsdom, `until-async` 3.0.3 et `@inquirer/confirm` 6.4.2. La copie de `cookie` 2.0.2 sous MSW satisfait déjà la nouvelle plage.

`@inquirer/confirm` entraîne `@inquirer/core` 12.1.2 et `@inquirer/type` 4.3.2, puis `@inquirer/ansi` 2.1.2 et `@inquirer/figures` 2.1.1 via core. Ce dernier demande désormais directement `fast-string-width@^3.0.2`, déjà résolu en 3.0.2 via `fast-wrap-ansi`. Aucun paquet supplémentaire. Seule différence avec le lot B du diagnostic, `fast-wrap-ansi` reste en 0.2.2, compatible avec `^0.2.0`.

Les deux séries de 369 tests et les sondes ont également précédé le commit. Les neuf fichiers passent sur A et B, y compris les 17 tests des utilitaires MSW, dont les témoins JSON et ZIP. Hors de ce total, la sonde temporaire a donné les mêmes neuf relevés de part et d’autre. Les trois contrôles au formulaire passent pour le ZIP, le CSV et l’image.

Trois comparaisons portent sur des objets `Request` construits sans appel de service. Pour les trois autres, le gestionnaire MSW de la sonde inspecte un clone de la requête avant de renvoyer la même réponse JSON de succès sur chaque route. Le test compare les valeurs après le retour du service. Les six comparaisons du nom et des octets échouent déjà sur A. Champ et type restent corrects. La sonde ne vérifie ni les schémas de réponse métier ni le passage au gestionnaire suivant.

Le témoin sans MSW distingue deux effets. Vitest ajoute un Blob Node sans troisième argument à FormData. Le nom par défaut devient `blob` avec les deux constructeurs File. Seul File de jsdom remplace aussi le contenu par `[object Blob]`. La sonde a été retirée. E-140 suit cette perte et D-88 reste en attente d’une combinaison compatible.

Sur `54c0c4cb`, les 3 241 tests frontend de 191 fichiers passent avec deux processus Vitest simultanés au maximum. La couverture atteint 99,61 % des lignes, 96,18 % des branches, 99,12 % des fonctions et 99,11 % des instructions. Aucune ligne exécutable modifiée. Les audits, le typage, le lint et le contrôle du format passent. Les constructions de A et de `54c0c4cb` donnent 139 868 octets gzip sur 140 000 et 20 entrées précachées, sans code d’administration. Le contrôle CSS statique pour Safari 16 passe.

Sur `cfa44727`, le complément documentaire laisse les arbres applicatifs inchangés. Le plan, le diff et les liens locaux ont été vérifiés. Pour les URL externes, seule la syntaxe a été contrôlée. Les simulations ciblée et complète n’ont exécuté aucune des commandes prévues.

### 2026-12-29 · Contrôle ciblé après intégration de C-99

La fusion locale `7e970b66` intègre `291172ee` sans conflit et conserve les deux diffs, modes et objets compris. Les 23 commandes du ciblé passent sur cette tête propre. Le plan est valide et aucun fichier ne sort du périmètre. Les 557 tests Node passent. Vitest exécute les 191 fichiers avec deux workers simultanés au maximum. Les 3 241 succès frontend comprennent les 369 tests des neuf fichiers, dont les 17 des utilitaires MSW. La sonde retirée ne fait pas partie du ciblé.

Les deux contrôles Smoke et les 88 exécutions Playwright passent, dont une connexion de préparation par pile. Chromium principal, menus, public et Pixel 7 utilisent respectivement 469, 207, 346 et 344 requêtes sur 600 par pile. Les 1 366 appels incluent 287 réponses 304. Aucun appel sans réponse ou hors fenêtre, aucun 429. La réserve minimale atteint 131 requêtes. Les messages jsdom et Vite restent visibles, ainsi que l’avertissement de priorité de `FORCE_COLOR` sur `NO_COLOR`. Ces parcours ne vérifient pas la fidélité des octets du harnais suivie dans E-140.

Sur `7e970b66`, les deux audits séparés du verrou frontend ne trouvent aucune alerte. Seul le backend conserve l’alerte modérée de D-86 sur semver 7.8.5. Le ciblé ne mesure ni la couverture ni le budget public. À l’issue du ciblé, le contrôle complet a seulement été simulé. La validation complète et la relecture indépendante restent à effectuer sur la tête finale.

### 2026-12-29 · Ciblé après E-119 et E-126

Sur la fusion propre `36eed5c3` contre `37e0b4c0` (#496), les 23 commandes du ciblé passent sans fichier hors périmètre. Les 557 tests Node et les 3 295 tests frontend de 193 fichiers passent avec deux workers Vitest simultanés au maximum. Aux 3 241 tests frontend de `7e970b66` sur `291172ee` (#494) s’ajoutent 30 cas de #495 et 24 de #496. Les 369 tests multipart et les 517 tests d’import ont 128 cas communs, soit 758 tests distincts. Les deux audits séparés du verrou frontend avaient réussi sur `36eed5c3`.

Les deux passages Smoke réussissent sur une même pile. Sur quatre autres piles, les 88 exécutions Playwright passent sous Chromium 159, révision 1255, dont une préparation par pile. Les neuf tentatives de connexion comprennent les quatre préparations, une reconnexion après restauration et quatre essais du navigateur. Huit réussissent et le mauvais mot de passe produit le refus 401 attendu.

Les profils principal, menus, public et Pixel 7 consomment respectivement 466, 205, 344 et 347 requêtes sur 600. Il en reste 134, 395, 256 et 253. Les 1 362 appels incluent 275 réponses 304 et quatre GET du navigateur transmis en amont sans réponse, trois sur le profil principal et un sur les menus. Aucun appel hors fenêtre, aucun 429.

Après saisie sans accent, les exports JSON et CSV décodés gardent les cinq bouteilles dans l’ordre affiché et la seule catégorie accentuée. Pour l’import de bouteilles, les deux premières requêtes d’aperçu concernent le premier `stock.csv`. Playwright inspecte côté navigateur le corps sortant de la quatrième requête d’aperçu au total, la deuxième du nouveau fichier homonyme. Le texte décodé contient le nom `stock.csv` et le fragment de ligne attendu. Ce contrôle ne compare ni les octets intégraux ni le corps reçu par le serveur.

Les parcours de recettes vérifient les homonymes, une préférence déplacée et la reprise d’un lot après modification du stock. La relecture API confirme la capacité conservée de 800 ml. Le journal relève deux pertes de focus sur `BODY`, hors du dialogue, après la confirmation refusée puis après « Refresh matches ». À chaque fois, le test vérifie ensuite que les arrêts de Tab restent dans le dialogue. Ces contrôles passent malgré les deux pertes de focus déjà suivies dans [E-87](E-87-wizard-step-focus.md). D-87 ne les corrige pas et rien ne les attribue à MSW.

Sous MSW, les cas E-126 vérifient séparément la perte de réutilisation d’une création prévue. Si la destination change, modifier la capacité source à 850 ml laisse le choix obligatoire. L’égalité porte sur l’objet JSON de recette confirmé. Les sondes historiques d’E-140 et D-88 restent distinctes des tests suivis et n’ont pas été rejouées. À l’issue du ciblé, la couverture, le budget public, le contrôle complet et la relecture restent à établir sur la tête finale.

### 2026-12-29 · Ciblé après E-87 et la PR #365

Sur la fusion propre `bee386ec` contre `733a3632`, les 23 commandes du ciblé passent une fois chacune, sans chemin hors périmètre. La PR #365 apporte seulement le manifeste et le verrou backend. Les deux audits séparés du verrou frontend, avec et sans dépendances de développement, ne signalent aucune alerte. Les 557 tests Node et les 3 332 tests frontend de 194 fichiers passent, avec deux workers Vitest simultanés au maximum. Les neuf fichiers multipart comptent 372 tests et les deux assistants 182, dont 66 communs, soit 488 au total. Les titres détaillés proviennent de `633208b2`, les effectifs par fichier du ciblé.

Une commande Smoke sur une pile dédiée réussit ses deux passages de 21 étapes. Le démarrage sous UID 4321 est refusé comme prévu avant adaptation des droits des volumes, puis réussit sous cet UID. La construction Smoke annonce 20 entrées précachées. Sur quatre autres piles, Chromium 159, révision 1255, réussit 84 parcours et quatre préparations.

| Profil | Parcours + préparation | Client API | Navigateur | Départs | Rangs généraux lisibles | Réponses 304 | GET sans réponse | Reste sur 600 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Principal | 32 + 1 | 50 | 416 | 466 | 454 | 86 | 4 | 134 |
| Menus | 10 + 1 | 50 | 157 | 207 | 205 | 43 | 1 | 393 |
| Public | 21 + 1 | 143 | 201 | 344 | 343 | 72 | 0 | 256 |
| Pixel 7 | 21 + 1 | 143 | 203 | 346 | 345 | 74 | 0 | 254 |

Les 1 451 lignes comprennent 88 marques et 1 363 départs, dont 386 du client API et 977 du navigateur. Les 1 347 rangs généraux lisibles sont distincts dans leur fenêtre de 60 s. Les 16 autres départs expliquent les écarts avec les compteurs finaux. Neuf connexions et deux opérations de sauvegarde (export et restauration) portent leurs propres en-têtes de limitation. Cinq GET transmis en amont restent sans réponse ni en-tête. Les totaux concordent par pile sans établir le rang individuel des GET simultanés ni la cause de leur interruption. Les 275 réponses 304 et les cinq GET proviennent du navigateur. Aucun départ hors fenêtre, aucun 429.

Les quatre connexions de préparation et la reconnexion après restauration réussissent via le client API. Le navigateur obtient trois succès et le 401 attendu pour le mauvais mot de passe.

- **Bouteilles, 27 appels.** La seconde Entrée puis les arrêts Retour, Confirmer, Retour, Fermer par Tab et Maj+Tab ne confirment rien. Une version invalide provoque le refus 400. La deuxième confirmation relayée reçoit 201 pour deux créations avant interruption volontaire du retour au navigateur. La troisième passe directement et reçoit 201. Ces trois réponses sont comptées séparément des cinq GET. Le quatrième aperçu, deuxième du nouveau `stock.csv` homonyme, vérifie le nom et un fragment CSV dans le texte sortant décodé.
- **Recette simple, 19 appels.** La lecture API confirme les préférences conservées, remplacées ou retirées après résolution des homonymes.
- **Lot, 32 appels.** Après refus puis « Refresh matches », Playwright vérifie avant Tab le focus et la présence au moins partielle à l’écran de la section nommée, d’abord l’erreur puis les ingrédients. Chaque arrêt testé reste dans le dialogue. Une perte transitoire avant réussite des assertions reste possible. Playwright utilise `selectOption`. La lecture API confirme les 800 ml conservés. Les deux observations sur `BODY` concernent `36eed5c3`, avant la correction E-87 de #499.

Sous MSW, les 815 ml relèvent d’une assertion partielle sur le JSON de confirmation et la lecture du ZIP de lot est simulée. Le CSV vérifie l’ajout au formulaire et le champ, le ZIP de sauvegarde le champ et le type MIME. Le test d’image compte deux envois et lit seulement le premier corps. Ces contrôles ne prouvent pas la fidélité intégrale des octets. E-140 suit la perte du nom et du contenu sous jsdom 31.0.1 et D-88 l’exception de construction de Request sous 31.3.0 même sans MSW. Aucune sonde rejouée. Le double clic volontaire sur Confirmer des bouteilles ne couvre pas [E-143](E-143-recipe-import-double-click.md), deuxième clic au même endroit après Suivant sur une recette simple avec API simulée.

Les 42 commandes du complet ont seulement été simulées. Construction autonome, budgets, précache final, couvertures, contrôles backend et qualité, images multiarchitectures et relecture indépendante restent à établir sur la tête finale et sa base effective.

### 2026-12-29 · Ciblé après E-143 (#501)

Sur `9363b91c` propre contre `5c9094ae`, les 23 commandes passent. Les 557 tests Node et les 3 333 tests frontend de 194 fichiers réussissent avec deux workers Vitest au maximum. Les deux passages Smoke et les 88 exécutions Playwright sous Chromium 159, révision 1255, réussissent, dont quatre préparations.

Les profils principal, menus, public et Pixel 7 comptent 465, 207, 345 et 346 départs sur 600 chacun. Les 1 363 départs incluent 277 réponses 304 et quatre GET sans réponse amont. Pour trois GET du profil principal, nginx a transmis des octets en amont. Pour le GET public, il n’en a transmis aucun. Ce dernier reste inclus par prudence malgré un compteur cumulé de 1 362. Aucun 429 ni départ hors fenêtre, au moins 135 requêtes en réserve.

Pour la recette seule et les deux entrées du ZIP, le double clic sur Suivant laisse le résumé focalisé sans confirmation supplémentaire. Après refus puis actualisation, chaque arrêt de tabulation vérifié reste dans le dialogue. La relecture API de la seconde recette retrouve le nouvel homonyme et les 800 ml. Les statuts de confirmation des recettes viennent du journal nginx. Pour les bouteilles, le relais vérifie aussi le 400 et le premier 201. Le dernier 201 vient du journal.

Ces parcours ne prouvent pas la fidélité des octets. E-140 suit la perte du nom et du contenu sous jsdom 31.0.1, D-88 l’échec de construction de `Request` sous 31.3.0 même sans MSW. Aucune sonde rejouée. Le complet et la relecture restent à faire sur la tête finale.

### 2026-12-29 · Ciblé après E-137 et E-82 (#502 et #503)

Sur `d9bd4a34` propre contre `008e5c4c`, les 23 commandes passent, dont 3 345 tests frontend, deux passages Smoke et 88 exécutions Playwright. Après `read ETIMEDOUT`, une nouvelle tentative automatique de téléchargement de Chrome aboutit dans la même commande d’installation. Aucun parcours rejoué.

Sur 1 361 départs, nginx consigne ensuite cinq GET en 499 après transmission d’octets, sans réponse amont. Ces relevés n’établissent ni le traitement par l’application ni un lien avec le téléchargement. Aucun 429 réel ni départ hors fenêtre, au moins 134 requêtes en réserve sur 600 par pile. Les 429 d’E-137 sont simulés sous MSW. Le complet et la relecture restent à faire sur la tête finale.

### 2026-12-29 · Ciblé après C-125 (#504)

Sur `59bb60c8` propre contre `6c0ba76e`, les deux audits tracés du verrou frontend réussissent sans alerte, en mode par défaut puis avec `--omit=dev`. Les 23 commandes du ciblé passent, dont 558 tests Node, 3 345 tests frontend, deux passages Smoke et 88 exécutions Playwright.

Playwright télécharge FFmpeg au deuxième essai et Chrome Headless Shell au quatrième dans la même commande d’installation. Aucun parcours rejoué. Sur 1 364 départs applicatifs, nginx consigne deux GET en 499 après transmission d’octets, sans réponse amont. Aucun lien causal établi avec les téléchargements. Aucun 429 réel ni départ hors fenêtre, au moins 135 requêtes en réserve sur 600 par pile.

### 2026-12-30 · Ciblé après #505 et nouveaux audits frontend

Le 29 décembre, sur `f4e7581380b8c07bf8a5123eb281b5facfd01e48` propre contre `6888be57340af791b733588adf2a8c4d8abbfa00`, les 23 commandes du ciblé passent sans chemin hors périmètre. Les 558 tests Node, les 3 350 tests frontend de 194 fichiers, les deux passages Smoke et les 88 exécutions Playwright réussissent. La construction locale séparée mesure 139 972 octets gzip sur 140 000 et 20 fichiers précachés sans code d’administration.

Sur 1 360 départs, nginx consigne quatre GET en 499 sans réponse amont, contre deux après #504. Il transmet des octets pour trois GET du profil principal et aucun pour celui du menu public. Aucun 429 réel ni départ hors fenêtre. Les trois parcours d’import comptent 78 départs. Le relais Playwright reçoit 400 puis 201 pour les deux premières confirmations des bouteilles et interrompt volontairement le deuxième retour. Le contrôle du nom et d’un fragment CSV sortant et les captures de texte sous MSW ne vérifient pas tous les octets. Les sondes n’ont pas été rejouées.

Les deux audits du verrou frontend étaient à zéro le 29 décembre sur cette tête. Le 30 décembre, sur la même tête puis sur une copie du manifeste et du verrou de la base, `npm audit --package-lock-only --ignore-scripts --json` signale une alerte modérée GHSA-p9q2-3w37-w9wr (code 1). Seule la copie de développement `minimatch` 11.0.10 à la racine est signalée. La copie 5.1.9 sous `filelist` reste hors de la plage signalée. Les deux versions sont inchangées. Avec `--omit=dev`, aucune alerte des deux côtés (code 0). Le suivi de minimatch reste hors de D-87. Le complet et la relecture restent à faire sur la tête finale.

Le 30 décembre, la fiche [B-30](B-30-minimatch-patch.md) consigne ce constat indépendant pour les deux verrous. Sur la base `6888be57`, l’avis subsiste avec `--omit=dev` côté serveur via `archiver` et `readdir-glob`. Côté frontend, il concerne uniquement les outils de développement. B-30 reste à faire et attend la libération du verrou frontend. D-87 ne modifie aucune résolution de minimatch. L’extension de `touches` se limite au dépôt de la fiche de suivi B-30 en `todo`.

Le 30 décembre 2026, l’extension de `touches` se limite au dépôt en `todo` de la fiche [E-149](E-149-recipe-import-lost-auto-match.md) sur la perte d’une correspondance automatique au résumé d’import, observée sur une copie de test sans lien causal établi avec la mise à jour de MSW.

### 2026-12-31 · Ciblé après #508 et clôture dans la PR #509

Sur `9a7e10e63359f9c21ea4a057ee3a8efca83ef9bf` propre contre `b7dc913b68bdcf89e3a99b7e87b2a0bd037d7c24`, les 23 commandes du ciblé passent sans chemin hors périmètre. Les 558 tests Node, les 3 367 tests frontend de 194 fichiers avec deux workers, les deux passages Smoke et les 88 exécutions Playwright réussissent. La construction séparée mesure 138 587 octets gzip sur 140 000 et 20 fichiers précachés sans code d’administration.

Les quatre piles comptent 465, 207, 346 et 347 départs, dont neuf connexions au total. Quatre GET du profil principal restent sans réponse amont après transmission d’octets par nginx. Aucun 429 réel ni départ hors fenêtre et au moins 135 places libres par pile sur 600.

L’audit du verrou frontend avec les outils de développement signale quatre paquets au niveau modéré (code 1). Les entrées de minimatch 11.0.10, glob 14.0.6 et ses parents workbox-build 7.4.1 et vite-plugin-pwa 2.0.0 sont identiques à la base. Avec `--omit=dev`, aucune alerte (code 0). B-30 suit minimatch. La chaîne de glob reste à examiner séparément.

La sonde de fidélité du 29 décembre précède `f268b9a5` et reste distincte des tests suivis. D-88 reste bloquée, E-140, B-30 et E-149 restent à faire. La PR porte les résultats du complet et de la CI sur le dernier commit.
