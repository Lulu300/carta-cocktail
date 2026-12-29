---
id: D-85
title: "Recontrôler et corriger l’alerte npm sur semver dans le verrou frontend"
phase: D
lane: deps
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: []
touches: [frontend/package-lock.json]
sources: []
branch:
pr:
---

## Contexte

Le 29 décembre 2026, npm signale une alerte modérée pendant les vérifications ciblées de [E-134](E-134-unit-usage-accessible-name.md) et [E-119](E-119-localized-search-order.md). Leur [verrou frontend](../../../frontend/package-lock.json) et celui de la base `c130e8be` ont le même objet Git `b75e3b6b8d64b04a4ee8ba2c61923ef29fa3e785`.

## Problème constaté

Sur cette base, `npm audit --package-lock-only --ignore-scripts` relève une alerte modérée [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) sur `node_modules/semver` en 6.3.1, dépendance indirecte marquée `dev`. Le même audit avec `--omit=dev` ne relève aucune alerte. Ces rapports décrivent le verrou et ne permettent pas de conclure à une exposition réelle.

## Ce qu'il faut faire

Après traitement de la PR #478, repartir du verrou à jour de `develop`. Refaire les deux audits et vérifier les versions résolues et les contraintes des dépendances parentes. Si l’alerte persiste, appliquer la plus petite mise à jour compatible du verrou. Pour la branche 6, la plage signalée s’arrête avant 6.3.2. Si le verrou est déjà corrigé, consigner les preuves sans changement superflu.

## Critères d'acceptation

- [ ] Le Journal précise la base, le sort de la PR #478, les versions résolues et le résultat des deux audits avant et après intervention.
- [ ] L’audit avec les dépendances de développement ne signale plus GHSA-rfgr-cjwv-66j6 pour cette résolution. L’audit sans elles ne présente aucune nouvelle alerte.
- [ ] L’installation verrouillée et les contrôles frontend passent. Chaque changement du verrou est nécessaire et respecte les contraintes des parents.

## Tests à ajouter ou adapter

Dans `frontend`, comparer les deux rapports JSON sur chaque verrou, puis vérifier `npm ci`, `npm ls semver --all`, le typage, le lint, les tests et la construction. Distinguer les copies de semver 6 et 7. Conserver les rapports hors du dépôt.

## Points d'attention

La coordination a également relevé semver 6.3.1 dans le verrou de la PR #478 à `5babf6ab`. [Sérialiser les modifications des dépendances frontend](../README.md#travailler-en-parallèle) avec cette PR. Ne pas forcer la résolution, ajouter de dépendance directe ni modifier les seuils d’audit.

## Journal
