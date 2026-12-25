---
id: D-75
title: "Appliquer les futurs planchers de couverture dans les deux paquets"
phase: D
lane: ci
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: []
touches: [backend/vitest.config.ts, frontend/vitest.config.ts, scripts/workflow/verify.mjs, scripts/workflow/workflow.test.mjs, AGENTS.md, docs/agents/quality.md, docs/plan/README.md]
sources: ["14-audit.md §Q10", "14-audit.md §Accords"]
branch: chore/D-75-coverage-floors
pr: 420
---

## Contexte

Les planchers actuels sont de 60 % par mesure globale et 80 % des lignes modifiées par paquet. Le propriétaire a approuvé deux nouveaux minima globaux.

## Problème constaté

Les seuils sont lus à la fois par Vitest et par `coverageCheck`. Mettre à jour un seul contrôle laisserait les résultats locaux et ceux de la CI diverger.

## Ce qu'il faut faire

Dans les deux paquets, aligner configurations, vérification des rapports, tests et guides. Corriger les renvois vers `delta.mjs`. Dater la mise en application en gardant l’historique B-02/B-10.

## Critères d'acceptation

- [x] Chaque paquet exige au moins 90 % des lignes et 85 % des branches. Instructions et fonctions restent à 60 % chacune.
- [x] Les lignes modifiées restent à 80 % dans chaque paquet, sans compensation entre paquets. Ni exclusions ni calcul du delta ne sont élargis.
- [x] Le contrôle local et la CI rendent le même verdict aux bornes.

## Tests à ajouter ou adapter

Fournir des rapports synthétiques à égalité et juste en dessous de chaque seuil, puis inverser les paquets. Conserver les cas de rapport manquant ou périmé. Relever couvertures globale et différentielle des deux paquets sur le commit final.

## Points d'attention

Pas de cliquet sur les mesures actuelles. Aucun changement de protection GitHub. Les objectifs de taille et de complexité restent indicatifs.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q10, Accords).
- 2026-12-25 — [PR #420](https://github.com/Lulu300/carta-cocktail/pull/420). Vitest et le contrôle local des rapports appliquent les planchers fixes des deux paquets. Les configurations restent autonomes pour les builds de chaque paquet. La CI utilise déjà ces configurations et `delta.mjs`. Aucun changement des exclusions, du calcul du delta ou des protections.
- 2026-12-25 — Les 24 comparaisons entre Vitest et le contrôle des rapports concordent aux quatre seuils et à ±0,01 point dans les deux paquets. Les tests inversent les paquets, acceptent 4 lignes modifiées couvertes sur 5, refusent 399 sur 499 et rejettent tout rapport absent, périmé ou supprimé pendant l’exécution.
- 2026-12-25 — Contrôle ciblé réussi avant le commit `7e590103` sur la base `55d4f3d7`. Les 29 commandes passent, dont 364 tests Node, 2 571 tests backend, 2 358 tests frontend, les deux passages Smoke et 44 parcours Playwright. Sans `yq` local, 39 tests des notes de version sont ignorés. Il reste au moins 113 requêtes sur Chromium et 399 sur Pixel 7, sans réponse 429. Les mesures globales et différentielles du contrôle complet sur le commit final seront consignées dans la PR.
- 2026-12-25 — Après intégration de `develop` à `44351d42`, le diff de D-75 reste identique. Les 29 commandes ciblées passent sur `9669e2a4` avec `yq` 4.55.1, dont 431 tests Node sans test ignoré, 2 571 tests backend, 2 363 tests frontend, deux passages Smoke et 45 parcours Playwright. Les 24 comparaisons aux bornes concordent toujours.
- 2026-12-25 — Sur ce ciblé, Chromium consomme 504 requêtes sur 600 et Pixel 7 en consomme au plus 203, sans réponse 429. La réserve de 96 sur Chromium est inférieure aux 100 visées pour l’ajout de parcours. Le parcours de réglages intégré par la PR #418 représente 12 des 17 requêtes supplémentaires depuis le ciblé précédent. D-75 ne modifie aucun parcours. Écart signalé au coordinateur, sans relance du ciblé ni changement de quota.
