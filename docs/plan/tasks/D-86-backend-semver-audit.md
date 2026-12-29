---
id: D-86
title: "Recontrôler et corriger l’alerte npm sur semver dans le verrou backend"
phase: D
lane: deps
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: []
touches: [backend/package-lock.json]
sources: []
branch: chore/D-86-backend-semver-audit
pr: 498
---

## Contexte

Le 29 décembre 2026, l’installation du backend signale une alerte modérée pendant le ciblé de [C-99](C-99-pre-restore-retention.md) sur `d005bfb4`. Le [verrou backend](../../../backend/package-lock.json) et celui de `develop` à `c52d5a8a` ont le même objet Git `28f4e7233da8bc319a16cf3e7ef05d92f875990f`. [B-28](B-28-prisma-mysql2-audit.md) avait déjà relevé ce risque résiduel.

## Problème constaté

Avec et sans `--omit=dev`, npm relève [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) sur l’unique copie indirecte de `semver` 7.8.5. L’avis concerne un déni de service lors de l’analyse de plages de versions. Cette résolution figure dans l’arbre de production. L’audit seul ne prouve ni qu’une entrée contrôlée par un utilisateur atteint cette fonction ni qu’une exploitation a eu lieu.

## Ce qu'il faut faire

Repartir de `develop` à jour et [sérialiser les modifications du verrou](../README.md#travailler-en-parallèle) avec la [PR groupée #365](https://github.com/Lulu300/carta-cocktail/pull/365) vers `develop`. Sa tête observée à `7cc054e1` résout déjà 7.8.6 parmi douze mises à jour directes. Vérifier son état et refaire les deux audits sur la base retenue. Si la résolution est déjà corrigée, consigner les preuves sans modifier le verrou.

Si l’alerte persiste sur 7.8.5, privilégier le passage compatible à 7.8.6 en limitant le diff aux champs `version`, `resolved` et `integrity` de `node_modules/semver`. Si D-86 passe en premier, faire actualiser et revérifier #365 sur la nouvelle base.

## Critères d'acceptation

- [x] Le Journal précise la base, le sort de #365, les versions résolues, les contraintes des parents et les résultats des deux audits avant et après intervention ou la preuve que la base est déjà corrigée.
- [x] Les deux audits ne signalent plus GHSA-rfgr-cjwv-66j6 sur cette résolution et ne révèlent aucune nouvelle alerte.
- [x] Chaque modification du verrou est nécessaire et respecte les contraintes des parents. L’installation verrouillée et les contrôles backend passent.

## Tests à ajouter ou adapter

Dans `backend`, comparer les sorties et codes de `npm audit --package-lock-only --ignore-scripts --json` puis de la même commande avec `--omit=dev`. Conserver les rapports hors dépôt. Vérifier `npm ci`, `npm ls semver --all`, les types, le lint, les tests et la compilation. Suivre les [contrôles du plan](../README.md#auteur), dont la validation complète sur commit propre et la relecture indépendante sur la base retenue.

## Points d'attention

Ne pas forcer la résolution, ajouter de dépendance directe ou de surcharge, ni changer les seuils d’audit. La [PR #416](https://github.com/Lulu300/carta-cocktail/pull/416) vise `main` et reste réservée au propriétaire. [D-85](D-85-frontend-semver-audit.md) traite séparément le verrou frontend.

## Journal

- 2026-12-29 — Sur `d005bfb4`, Node 26.15.0 et npm 11.21.3, les deux audits sans seuil explicite sortent avec le code 1 pour une seule alerte modérée, sous le seuil `high` de la CI. Les quatre parents acceptent 7.8.6. Dans le verrou, `jsonwebtoken` 9.0.3 demande `^7.5.4`, `sharp` 0.35.5 demande `^7.8.5`, `node-abi` 3.98.0 demande `^7.3.5` et `@typescript-eslint/typescript-estree` 8.74.0 demande `^7.7.3` en développement.
- 2026-12-29 — D-86 passe en premier sur `origin/develop` à `291172eebb3db4d4499c0cb2acf747a0d0651bc3`. La PR #365 reste ouverte vers `develop` à `7cc054e1`. Actualiser et revalider ses douze mises à jour directes après D-86.
- 2026-12-29 — Sur cette base, les audits du verrou avec et sans `--omit=dev` retrouvent chacun la seule alerte modérée GHSA-rfgr-cjwv-66j6 sur 7.8.5 (code 1). Après passage à 7.8.6, chacun renvoie zéro alerte (code 0). Les quatre contraintes ci-dessus sont inchangées et vérifiées. Seuls `version`, `resolved` et `integrity` de `node_modules/semver` changent. Le SHA-512 de l’archive correspond au registre npm et au verrou.
- 2026-12-29 — Installation par `npm ci`, copie unique confirmée par `npm ls semver --all` et formatage réussis. Sur `82614ccb`, les types, le lint et la compilation passent. En série, 3 565 tests backend réussissent et 6 sont ignorés sur le volume insensible à la casse. Validation complète, PR et relecture indépendante en attente.
- 2026-12-29 — Avant le ciblé, sur `dda149e2` propre, les deux audits du verrou avec et sans `--omit=dev` renvoient chacun zéro alerte (code 0).
- 2026-12-29 — Sur `dda149e2` contre `291172ee` inchangé, les 24 commandes du ciblé passent. Le backend compte 3 565 tests réussis et 6 ignorés sur le volume insensible à la casse. Les deux passages Smoke et les 88 exécutions Playwright réussissent.
- 2026-12-29 — Sur 600 requêtes par pile, il reste 134 pour `chromium-main`, 393 pour `chromium-menus`, 253 pour `chromium-public` et 253 pour `mobile`. Le calcul inclut les trois appels sans réponse, un sur `chromium-public` et deux sur `mobile`. Aucun HTTP 429. Après relecture du ciblé, la PR, la validation complète, la CI et la relecture indépendante sur les révisions définitives restent à faire.
- 2026-12-29 — Après #495 à #497, la base retenue est `70f932683119772d68df6378ab96bcdbed842022`. Les audits du verrou avec et sans dépendances de développement y retrouvent chacun la seule alerte modérée GHSA-rfgr-cjwv-66j6 sur 7.8.5 (code 1). Sur `4e3324e0ba6ce67b4835106f4816c8926b6abf84`, les deux audits donnent zéro alerte (code 0). Le diff du verrou reste limité aux trois champs ci-dessus. Après `npm ci`, les quatre parents aux contraintes inchangées partagent une copie de 7.8.6. #365 reste ouverte à `7cc054e1` avec une autre contrainte de `sharp`. Actualiser et revalider ses douze mises à jour directes séparément après D-86.
- 2026-12-29 — Premier ciblé sur `4e3324e0` contre `70f93268` en échec, 23/24 commandes et 87/88 exécutions Playwright réussies. Sur `chromium-public`, Playwright annonce la création du processus Chromium complet puis dépasse 180 s avant l’ouverture de la page du scénario de cache de navigation. Le scénario mobile réussit. Une ouverture isolée sur page blanche avec le même canal et les mêmes réglages du cache réussit ensuite. La cause reste inconnue.
- 2026-12-29 — Pour ce premier ciblé, les réserves sur 600 sont de 133 pour `chromium-main`, 395 pour `chromium-menus`, 271 pour `chromium-public` et 255 pour `mobile`. Les quatre appels sans réponse du premier profil et celui du deuxième sont inclus. Le public compte 329 départs, dont la connexion hors de la fenêtre de 328 appels. Le scénario en échec n’a émis aucun appel API.
- 2026-12-29 — Deuxième ciblé entier en environnement isolé sur la même paire propre `4e3324e0` contre `70f93268`, sans filtre, préchargement, reprise automatique ni changement de délai. Les 24 commandes et les 88 exécutions Playwright réussissent. Réserves de 134 pour `chromium-main`, 393 pour `chromium-menus`, 252 pour `chromium-public` et 254 pour `mobile`, avec un appel sans réponse sur le premier profil et trois sur le troisième. Aucun 429 sur les deux ciblés.
- 2026-12-29 — À chaque ciblé de cette paire, les deux passages Smoke et le contrôle de l’UID passent, ainsi que 3 601 tests backend. Six cas de suppression ou remplacement sur trois paires de noms restent conditionnés à un volume sensible à la casse sous Linux. Les avertissements concernent notamment `prebuild-install` déprécié, la future configuration native de Vite et la priorité de `FORCE_COLOR`. Le premier passage signale aussi un fragment minifié de plus de 500 ko. Le ciblé omet le job frontend. La PR #498 portera le bilan complet, la couverture et les résultats CI de la tête finale.
