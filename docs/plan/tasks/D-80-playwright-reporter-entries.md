---
id: D-80
title: "Reconnaître les rapporteurs Playwright dans le rapport de maintenabilité"
phase: D
lane: ci
criticite: basse
effort: S
status: done
owner: agent
depends_on: []
touches: [scripts/quality/inspect.mjs, scripts/quality/report.test.mjs, docs/agents/quality.md]
sources: ["14-audit.md §Q6"]
branch: chore/D-80-playwright-reporter-entries
pr: "#438"
---

## Contexte

Playwright charge ses rapporteurs par leur nom dans la configuration.

## Problème constaté

Le graphe des imports littéraux signale à tort `support/journeys.ts` et `support/summary.ts` comme inutilisés.

## Ce qu'il faut faire

Déclarer les deux entrées indirectes dans le périmètre e2e. Documenter les consommateurs et ne masquer aucun autre module.

## Critères d'acceptation

- [x] Les deux faux positifs disparaissent du rapport comparatif.
- [x] Un fichier réellement orphelin et un export inutilisé distinct restent détectés.

## Tests à ajouter ou adapter

Ajouter un dépôt synthétique avec rapporteurs configurés et fichier témoin. Exécuter les tests de qualité et comparer les constats nommément avant et après.

## Points d'attention

Ne pas imposer le total historique des alertes comme seuil. Ne retirer aucun rapporteur.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q6).
- 2026-12-26 — Phase 1 hors Docker, sur la base `03bae79c`, avec Node 26.15.0.
  - **Cause.** Playwright charge les rapporteurs par leur nom dans `playwright.config.ts`, que Knip ne lit que comme source. `journeys.ts` n’a aucun import littéral : « unreachable file ». `summary.ts` est atteint par l’import de `TIMING`, mais son export par défaut ressort en « unused export ».
  - **Correction.** Les deux fichiers sont déclarés comme entrées e2e. Cela ne suffit pas : avec `includeEntryExports`, un essai sur la base donne « unused export default » pour les deux. `ignoreIssues` aurait masqué tous les exports de ces fichiers, donc `inspect.mjs` écarte seulement leur export `default`.
  - **Test.** Un dépôt synthétique couvre les deux rapporteurs, un module importé par l’un d’eux, un fichier orphelin, un export nommé inutilisé dans `summary.ts` et un export par défaut inutilisé ailleurs. Il échouait avant la correction. Suite qualité : 20/20.
  - **Comparaison nominative.** Liste de tous les constats des trois paquets au même commit, ancien puis nouvel outil : 114 puis 112. Seuls disparaissent `tests | unreachable file | e2e/support/journeys.ts` et `tests | unused export | default | e2e/support/summary.ts:15`. Aucun ajout.
  - **Tailles.** `inspect.mjs` 235 → 244 lignes, `report.test.mjs` 182 → 211, `quality.md` 165 → 166. Complexité de `unused` : 7 → 8 selon le barème du rapport.
  - **Contrôles hors Docker.** `git diff --check`, `build.mjs --check` et Prettier du paquet qualité réussis. Suites `.github/scripts` hors `compose-parity` : 175 réussis, 48 ignorés faute de `yq`. Plan 15, banc (tests unitaires) 98, performance 25, workflow 52, guides 4, issues 14, veille des dépendances 18, piles de test (Docker simulé) 67 : tous réussis. Un faux `docker` placé en tête du `PATH` n’a reçu aucun appel.
  - **Limites.** La liste des rapporteurs se tient à la main : un rapporteur retiré de la configuration resterait traité comme une entrée. `report.mjs origin/develop` seul ne montre pas la disparition, car il réutilise le résultat d’un paquet inchangé. Restent à faire : validation ciblée réelle, qui inclut `compose-parity`, puis validation complète sur la base finale.
- 2026-12-26 — Validation ciblée sur `c9510589`, base `03bae79c`, puis [PR #438](https://github.com/Lulu300/carta-cocktail/pull/438).
  - `verify.mjs D-80 --targeted --json --frontend-workers 2` : `passed`, arbre propre, 11/11 commandes, sur un moteur Docker privé pour la parité Compose. 533 tests, aucun échec ni saut, dont 240 pour `.github/scripts` : avec `yq` v4.55.1, les 48 tests ignorés plus haut s’exécutent.
  - Qualité relancée à part : 20/20. Ancien puis nouvel outil : 114 puis 112 constats, mêmes deux lignes retirées. `report.mjs 03bae79c` : aucun nouveau constat.
  - Sonde de l’exception : restent signalés un export et un type nommés dans `journeys.ts`, l’export par défaut d’un `journeys.ts` imbriqué, d’un `journeys.ts` du backend et d’un autre module e2e.
  - Ce dernier commit ne modifie que la fiche. La validation complète reste à faire sur la base finale, avant fusion.
- 2026-12-26 — Relecture intermédiaire de `dc4b1fb8` : favorable, sans défaut bloquant. Réserve retenue : aucun test ne protégeait la condition de paquet. La fiche repasse en `review` jusqu’à la clôture finale.
  - Le dépôt synthétique ajoute `backend/support/journeys.ts`, consommé par import. Son export par défaut inutilisé reste signalé, alors que les deux rapporteurs e2e ne le sont pas.
  - Sur une copie jetable du paquet qualité, retirer `pkg === 'e2e' &&` fait échouer ce test (5/6 dans `report.test.mjs`). Sur le code réel : 20/20 et Prettier réussi, avec Node 26.15.0. La logique est inchangée et la liste reste tenue à la main.
  - Aucune opération Docker ni `verify` pour ce changement : ciblé, complet, CI et relecture restent à refaire sur la base finale.
- 2026-12-26 — Clôture sur la base `a0449fbf` (#436, #437, #439), intégrée par la fusion `75a2625a`, sans conflit ni nouveau rapporteur.
  - **Mesures sur le code intégré**, Node 26.15.0. Qualité 20/20 et Prettier réussi. Ancien puis nouvel outil : 116 puis 114 constats, avec pour seuls retraits les deux faux positifs. `report.mjs a0449fbf` : aucun nouveau constat. Sans la condition de paquet, sur une copie jetable, le test échoue. La sonde signale toujours les autres exports voisins.
  - **Ciblé** sur `75a2625a` : `passed`, arbre propre, 11/11 commandes, 534 tests sans échec ni saut, `yq` v4.55.1 compris.
  - **Tailles.** `inspect.mjs` 235 → 244 lignes. Il dépassait déjà 200 ; la liste et son prédicat restent près des entrées qu’ils complètent. `report.test.mjs` 182 → 216 : le scénario partage le dépôt synthétique des autres tests du rapport, et le séparer ne réduirait aucun risque. `quality.md` 165 → 166. Aucune fonction nouvelle ou modifiée ne dépasse 10 (`unused` 7 → 8, `loadedByPlaywright` 4).
  - **Limites.** La liste des rapporteurs reste manuelle. La suite qualité n’est pas lancée par `verify.mjs`. La validation complète porte sur ce commit de clôture : son bilan est consigné dans la PR #438.
