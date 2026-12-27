---
id: D-81
title: "Vérifier la parité des suites Node et du budget entre CI et contrôle local"
phase: D
lane: ci
criticite: basse
effort: M
status: done
owner: agent
depends_on: []
touches: [scripts/workflow/checks.mjs, scripts/workflow/workflow.test.mjs, scripts/workflow/README.md, .github/workflows/ci.yml, .github/workflows/quality.yml, docs/agents/quality.md]
sources: ["14-audit.md §Q5", "14-audit.md §Q7", "14-audit.md §S1"]
branch: chore/D-81-workflow-check-parity
pr: "#457"
---

## Contexte

Les suites Node et le plafond du premier chargement sont déclarés dans plusieurs workflows et dans `planChecks`.

## Problème constaté

La vérification complète omet les tests de `scripts/quality`. Le test de sélection local ne lit pas les valeurs de la CI.

## Ce qu'il faut faire

Inclure les tests de l’outil de qualité et son installation verrouillée dans le mode complet. Comparer les commandes effectives des workflows CI, Smoke, E2E et qualité avec le plan local en explicitant les écarts voulus. Documenter les limites actuelles de format, lint et typage des scripts.

## Critères d'acceptation

- [x] Le contrôle complet exécute les tests de qualité et rapporte les échecs. Le rapport de complexité reste indicatif.
- [x] Un changement unilatéral du budget de 140 kB ou la perte d’une suite obligatoire fait échouer le test de parité.
- [x] Le mode ciblé expose ses omissions et ne prétend pas valider le tout.

## Tests à ajouter ou adapter

Comparer les commandes réelles et des variantes en mémoire avec budget différent, suite absente ou déplacée et test de qualité défaillant. Vérifier le mode à blanc et le résultat JSON.

## Points d'attention

Ne pas reformater globalement les scripts ni instaurer un seuil de complexité. Éviter de créer une troisième liste manuelle à maintenir.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q5, Q7, S1).
- 2026-12-27 — Phase locale sur `a88b04c5`, Node 26.15.0 et yq 4.55.1. Avant correction, trois tests échouent. Le plan complet omet la qualité et la simulation avec un test défaillant renvoie `complete: true`.
  - Le plan complet passe de 40 à 42 commandes. Il installe les outils de qualité avec le verrou et les scripts d’installation désactivés, puis lance leurs tests. La simulation renvoie désormais le code 1, la commande en échec et `complete: false`. Le ciblé signale l’omission dans `exclusions`.
  - La parité compare les lignes `run` des jobs de PR au plan par job, ordre, répertoire et arguments. Les variantes en mémoire détectent une modification du budget de chaque côté, une suite perdue ou déplacée et un test qualité désactivé ou lancé au mauvais endroit. Les fichiers de test du dépôt simulé dérivent du plan. Aucun changement de workflow, de plafond ni de rapport de complexité.
  - Plan, guides, orchestration, simulations et budget en local, 137 tests réussis, puis 20 pour la qualité. Prettier limité aux deux scripts modifiés. Le guide précise les limites de formatage, lint et typage. La comparaison lit les commandes littérales avec yq sans interpréter le shell.
  - Le test de parité reste avec les simulations de `workflow.test.mjs` pour partager leur sélection en CI et en local. Dans `planChecks`, la branche du mode complet porte le score indicatif de 13 à 14 et permet de signaler un échec qualité avant les installations applicatives.
  - Validation hors moteur avec doubles locaux et modes à blanc uniquement. Relecture indépendante et vérifications réelles du lot à venir.
- 2026-12-27 — Suite à la relecture de `e891129d`, reproduction en mémoire du faux positif sur deux suites Backend réunies dans une étape. Le contrôle comptait la seconde malgré le remplacement du shell par `exec` sur la première.
  - Le contrôle signale désormais la première commande inaccessible avant de normaliser les arguments et d’écarter les commandes propres à Actions. Le bloc sans `exec` passe, de même que les lignes vides, les commentaires et un `exec` terminal, y compris ceux de Smoke et E2E. Le guide nomme les cinq jobs suivis.
  - Plan, guides et orchestration hors moteur, 112 succès, dont les deux nouveaux cas. Qualité, 20 succès. Les 27 tests du budget compris dans les 137 de la première phase ne sont pas rejoués ici. Les aperçus restent à 11 et 42 commandes, dans le même ordre.
  - `workflow.test.mjs` passe de 630 à 668 lignes (465 sur la base). Les variantes partagent les jobs lus et la simulation du plan. `checks.mjs` reste à 120 lignes et le score indicatif de `planChecks` à 14. Relecture du delta et validation réelle du lot à venir.
- 2026-12-27 — [PR 457](https://github.com/Lulu300/carta-cocktail/pull/457). La relecture de `5bb72bc2` lève le constat sur `exec`. Les intégrations de `c64ef279` puis de `ff5ab397` conservent le même diff D-81.
  - Sur `22e5249d`, 112 tests du plan et de l’orchestration, 27 de la CLI du budget et 20 de la qualité réussis sans saut. Sur le build frontend avec cartes cachées, l’entrée et cinq préchargements pèsent 139 978 octets gzip au niveau 9, soit 22 octets de marge. Le témoin à 139 kB sur les mêmes fichiers échoue uniquement pour le poids. Le plafond reste à 140 kB.
  - Ciblé réel de `95486e412ebbe93aae7ef064261db3abbc88b87d` sur la base `ff5ab3970233309d9324f1ba1bb7063c7fe193c2` après C-120. Arbre propre, 11 commandes réussies et 543 tests sans saut, dont la parité Compose. La qualité, les deux paquets applicatifs, les constructions multiplateformes et les parcours Smoke et Playwright sont exclus. Le bilan reste incomplet.
  - Le rapport complet sur le commit de clôture, la couverture, les mesures des quatre profils et l’état de la CI sont consignés dans la PR. Aucune action de mise à niveau requise.
