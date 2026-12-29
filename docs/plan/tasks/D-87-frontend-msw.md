---
id: D-87
title: "Mettre à jour MSW seul après le diagnostic des imports multipart"
phase: D
lane: deps
criticite: basse
effort: S
status: review
owner: agent
depends_on: [D-85]
touches: [frontend/package.json, frontend/package-lock.json, docs/plan/tasks/E-140-multipart-file-content.md, docs/plan/tasks/D-88-jsdom-vitest-multipart.md]
sources: []
branch: chore/D-87-frontend-msw
pr:
---

## Contexte

Le propriétaire a demandé le 29 décembre 2026 de fermer [la PR 478](https://github.com/Lulu300/carta-cocktail/pull/478) sans fusion, de corriger semver séparément puis de reprendre les mises à jour par petits lots. La [PR 493](https://github.com/Lulu300/carta-cocktail/pull/493) a intégré [D-85](D-85-frontend-semver-audit.md).

## Problème constaté

Sur `841ee28d`, les 369 tests de neuf fichiers passent avec jsdom 31.0.1 et MSW 3.0.8 ou 3.0.13. Avec jsdom 31.3.0 et Vitest 5.1.2, 120 échouent dans les deux cas. Un témoin supplémentaire révèle un défaut distinct dès la référence. Le harnais perd le nom et les octets du fichier avant l’entrée dans le gestionnaire MSW.

## Ce qu'il faut faire

Passer la seule dépendance directe de développement MSW à `^3.0.13` et vérifier la résolution 3.0.13. Expliquer les changements transitifs. Consigner séparément les deux constats dans [E-140](E-140-multipart-file-content.md) et [D-88](D-88-jsdom-vitest-multipart.md) sans modifier le harnais dans ce lot.

## Critères d'acceptation

- [ ] Seul MSW change parmi les dépendances directes. Le verrou résout MSW 3.0.13 et conserve la correction de D-85 (semver 6.3.2), la copie imbriquée 7.8.6 déjà présente, jsdom 31.0.1 et Vitest 5.1.2.
- [ ] Les témoins JSON et ZIP, les neuf fichiers de tests et les utilitaires MSW passent avant et après. La sonde de fidélité est comptée séparément et ses six comparaisons négatives sont identiques sur les deux versions.
- [ ] Les deux audits frontend, la suite frontend, la construction, le budget public et le précache sont vérifiés. Les deux suivis sont distincts.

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
