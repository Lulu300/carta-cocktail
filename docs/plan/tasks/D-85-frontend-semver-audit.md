---
id: D-85
title: "Recontrôler et corriger l’alerte npm sur semver dans le verrou frontend"
phase: D
lane: deps
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: []
touches: [frontend/package-lock.json]
sources: []
branch: chore/D-85-frontend-semver-audit
pr: 493
---

## Contexte

Le 29 décembre 2026, npm signale une alerte modérée pendant les vérifications ciblées de [E-134](E-134-unit-usage-accessible-name.md) et [E-119](E-119-localized-search-order.md). Leur [verrou frontend](../../../frontend/package-lock.json) et celui de la base `c130e8be` ont le même objet Git `b75e3b6b8d64b04a4ee8ba2c61923ef29fa3e785`.

## Problème constaté

Sur cette base, `npm audit --package-lock-only --ignore-scripts` relève une alerte modérée [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) sur `node_modules/semver` en 6.3.1, dépendance indirecte marquée `dev`. Le même audit avec `--omit=dev` ne relève aucune alerte. Ces rapports décrivent le verrou et ne permettent pas de conclure à une exposition réelle.

## Ce qu'il faut faire

Après traitement de la PR #478, repartir du verrou à jour de `develop`. Refaire les deux audits et vérifier les versions résolues et les contraintes des dépendances parentes. Si l’alerte persiste, appliquer la plus petite mise à jour compatible du verrou. Pour la branche 6, la plage signalée s’arrête avant 6.3.2. Si le verrou est déjà corrigé, consigner les preuves sans changement superflu.

## Critères d'acceptation

- [x] Le Journal précise la base, le sort de la PR #478, les versions résolues et le résultat des deux audits avant et après intervention.
- [x] L’audit avec les dépendances de développement ne signale plus GHSA-rfgr-cjwv-66j6 pour cette résolution. L’audit sans elles ne présente aucune nouvelle alerte.
- [x] L’installation verrouillée et les contrôles frontend passent. Chaque changement du verrou est nécessaire et respecte les contraintes des parents.

## Tests à ajouter ou adapter

Dans `frontend`, comparer les deux rapports JSON sur chaque verrou, puis vérifier `npm ci`, `npm ls semver --all`, le typage, le lint, les tests et la construction. Distinguer les copies de semver 6 et 7. Conserver les rapports hors du dépôt.

## Points d'attention

La coordination a également relevé semver 6.3.1 dans le verrou de la PR #478 à `5babf6ab`. [Sérialiser les modifications des dépendances frontend](../README.md#travailler-en-parallèle) avec cette PR. Ne pas forcer la résolution, ajouter de dépendance directe ni modifier les seuils d’audit.

## Journal

### 2026-12-29 · Correction isolée du verrou frontend

Sur décision du propriétaire, la coordination a fermé la PR #478 à 10 h 10 min 51 s UTC, sans fusion, à la tête `5babf6aba421b0ec6c2f03956452c5a03220b785`. Aucune de ses 19 mises à jour n’est reprise ici. Départ sur `origin/develop` à `c52d5a8a2e30403ff9bd7577594996f536c3d067`, arbre propre, verrou `b75e3b6b8d64b04a4ee8ba2c61923ef29fa3e785`.

Dans `frontend`, sous Node 26.15.0 et npm 11.21.3, exécution de `npm audit --package-lock-only --ignore-scripts --json` puis du même audit avec `--omit=dev`. Rapports conservés hors dépôt.

| Verrou | Avec les dépendances de développement | Sans elles |
|---|---|---|
| Base, semver 6.3.1 et 7.8.6 | Une alerte modérée GHSA-rfgr-cjwv-66j6 sur `node_modules/semver` (code 1) | Aucune alerte (code 0) |
| `d67c6ec4`, semver 6.3.2 et 7.8.6 | Aucune alerte (code 0) | Aucune alerte (code 0), rapport identique à la base |

Les six parents de la copie de développement à la racine demandent `^6.3.1` (`@babel/core`, `@babel/helper-compilation-targets`, `@babel/helper-create-class-features-plugin`, `@babel/helper-create-regexp-features-plugin`, `@babel/preset-env` et `babel-plugin-polyfill-corejs2`). La première version corrigée, 6.3.2, satisfait ces six contraintes. La copie imbriquée de `@typescript-eslint/typescript-estree` reste en 7.8.6 pour `^7.7.3`.

Seuls `version`, `resolved` et `integrity` changent pour la copie 6. L’empreinte SHA-512 calculée sur l’archive de `registry.npmjs.org` correspond à `dist.integrity` publié par npm. Le manifeste et les seuils restent inchangés.

Sur le verrou de `d67c6ec4`, `npm ci`, `npm ls semver --all`, `npx tsc -b`, le lint et le formatage passent. Les 3 220 tests des 191 fichiers passent avec au plus quatre processus Vitest. Couverture de 99,61 % des lignes, 96,16 % des branches, 99,12 % des fonctions et 99,11 % des instructions. Aucune ligne exécutable modifiée.

Après les tests, `npm run build -- --sourcemap hidden` réussit. Le chargement initial atteint 139,86 kB gzip sur 140 kB. Le précache de 20 fichiers inclut les ressources initiales et les polices latines, sans code d’administration. Le contrôle CSS pour Safari 16 passe. Les avertissements de jsdom (défilement, canevas et navigation) et de Vite (futur chargeur natif et fichiers de plus de 500 kB après minification) n’ont bloqué aucun contrôle.

### 2026-12-29 · Premier ciblé et comparaison

Sur `fe56412d0086c4ee81bf0ca3aea430bdb7db6541` contre `c52d5a8a`, les deux audits frontend restent à zéro et l’arbre semver est identique à celui de `d67c6ec4`. Le ciblé réussit 22 commandes sur 23 et 86 exécutions Playwright sur 87. Dans `chromium-main`, la ligne 155 de `e2e/tests/expired-token.spec.ts` attend en vain le retour à la connexion sous cinq secondes. La trace enregistre le 401 de la demande des unités. Elle ne permet pas de déterminer pourquoi la redirection attendue n’a pas été observée.

Le profil entier, rejoué une fois sur `c52d5a8a` puis une fois sur `fe56412d` dans deux piles neuves, réussit 33 tests sur 33 de chaque côté, dont le même scénario après 401. La cause du premier échec reste inconnue. Aucun changement de navigateur, d’assertion, de délai ou de reprise automatique.

### 2026-12-29 · Intégration de la PR #492 et PR #493

La base `d3f03db010894dfe879069ccef54d64d3a721d5a` a le même verrou frontend que `c52d5a8a`. Les audits sur son manifeste et son verrou reproduisent l’alerte modérée avec les dépendances de développement et zéro alerte sans elles. Après fusion locale, sur `9f054e4c376d0692a2a7286145257fed8433c102`, les deux audits ne signalent aucune alerte. Les six parents en `^6.3.1` résolvent 6.3.2 et le parent en `^7.7.3` conserve 7.8.6. Seuls la fiche et le verrou diffèrent de la base.

Sur cette tête propre, les 23 commandes du ciblé réussissent avec au plus quatre processus Vitest, dont 3 241 tests frontend, deux passages Smoke et 88 exécutions Playwright, préparations comprises. La redirection après 401 réussit. Les profils `chromium-main`, `chromium-menus`, `chromium-public` et `mobile` comptent respectivement 466, 205, 349 et 346 appels, dont 2, 0, 1 et 0 sans réponse. Au moins 134 appels de réserve par lancement sur 600 et aucun 429. Les mesures de couverture et de budget ci-dessus portent sur `d67c6ec4`. Le bilan complet de la tête finale est à consigner dans la PR #493.
