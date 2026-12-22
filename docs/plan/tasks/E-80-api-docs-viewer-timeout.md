---
id: E-80
title: "Diagnostiquer le dépassement de délai du test de chargement de la documentation API"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: in-progress
owner: agent
depends_on: [D-54]
touches: [frontend/src/pages/admin/ApiDocsPage.test.tsx]
sources: []
branch: fix/E-80-api-docs-viewer-timeout
pr:
---

## Contexte

Le premier test de `ApiDocsPage` vérifie que le lecteur affiche une opération du document OpenAPI fourni par le backend. À la ligne 44, `findByText` attend « List the units » pendant cinq secondes au maximum. [E-79](E-79-api-viewer-test-warnings.md) suit séparément les avertissements Vue.

## Problème constaté

La suite frontend avec couverture a échoué deux fois sur cette attente sous macOS avec Node 26.13.1. La CI Linux a réussi dans les deux cas. Le fichier de test est identique sur les deux révisions. Le succès du fichier isolé ne suffit pas à attribuer l’écart au parallélisme.

## Ce qu'il faut faire

1. Comparer à révision constante le fichier isolé et la suite avec couverture. Relever le nombre de workers, la priorité du processus, la charge de la machine, l’ordre des tests et les durées.
2. Distinguer l’attente de la réponse OpenAPI, le chargement différé du lecteur et le rendu de l’opération. Vérifier si un autre test laisse un état partagé.
3. Stabiliser le test si le diagnostic le justifie. Si le défaut concerne l’application, documenter sa reproduction dans une fiche distincte avant de la modifier.

## Critères d'acceptation

- [ ] Le diagnostic s’appuie sur des mesures comparables et identifie l’étape qui dépasse le délai. Les résultats initiaux et les conditions de chaque essai restent consultables.
- [ ] Le test vérifie toujours le rendu effectif de « List the units » dans le lecteur, conserve les cinq secondes d’attente de `findByText` et échoue si l’opération manque.
- [ ] Les preuves couvrent le fichier seul, plusieurs passages de la suite locale avec couverture dans les conditions étudiées et la CI Linux sur le commit proposé.

## Tests à ajouter ou adapter

Dans `frontend/`, comparer `CI=true npm test -- src/pages/admin/ApiDocsPage.test.tsx` et `CI=true npm run test:coverage -- --maxWorkers=4`. Sous macOS, reprendre la priorité `taskpolicy -c utility` pour comparer avec les observations. Vérifier sur une copie de test que retirer l’opération du document fait échouer le contrôle.

## Points d'attention

Conserver le lecteur réel, le délai de cinq secondes, les assertions et la couverture. Éviter les pauses arbitraires et les relances automatiques qui masquent un échec. Coordonner les essais lourds sur la machine partagée et les modifications du fichier avec E-79.

## Journal

- 2026-12-13 · [D-53, PR #346](https://github.com/Lulu300/carta-cocktail/pull/346), `d6a37df`. Sous macOS à priorité `utility` avec 17 workers, 1 958 tests frontend sur 1 959 ont réussi. L’attente à la ligne 44 a dépassé son délai. Tous les tests ont réussi en CI Linux.
- 2026-12-13 · [C-69, PR #350](https://github.com/Lulu300/carta-cocktail/pull/350), `ae15651`. Sous macOS avec `taskpolicy -c utility` et quatre workers, seul ce cas a échoué. Vitest indique 7 060 ms pour le test entier. La CI Linux a réussi. Le même fichier exécuté seul avec `CI=true` à priorité `utility` a réussi ses quatre tests, dont celui-ci en 1 017 ms.
- 2026-12-22 · Diagnostic léger sur `280a44d`, macOS 27.2.1, Node 26.13.1, Vitest 5.1.2, 18 cœurs. Fichier seul, un worker, réponses simulées par MSW. Les temps partent du début du premier test.

  | Conditions | Charge (1 min) | Réponse OpenAPI | Chargement du lecteur | Opération dans le DOM |
  |---|---|---|---|---|
  | Priorité normale | 23,1 | 47 ms | de 55 à 1 119 ms | 1 286 ms |
  | `taskpolicy -c utility` | 21,7 | 37 ms | de 45 à 947 ms | 1 068 ms |
  | `utility` avec couverture | 21,7 | 50 ms | de 60 à 1 247 ms | 1 435 ms |
  | `taskpolicy -b`, deux essais | 23,7 et 22,1 | 158 et 52 ms | 2 268 et 2 281 ms de durée | 2 899 et 2 677 ms |
  | Priorité normale, machine chargée, trois essais | de 56 à 64 | non relevée | non isolé | de 2 471 à 3 172 ms |

  - **Étape lente.** L’import différé de `ApiReference` évalue plusieurs milliers de modules et bloque le fil presque d’un seul tenant. Ce temps est pris sur les cinq secondes de `findByText`. Un blocage simulé de 6 s pendant cet import reproduit l’échec (« Unable to find », 6 841 ms pour le test, à rapprocher des 7 060 ms de C-69).
  - **Recherche ambiguë.** Le menu latéral du lecteur affiche aussi « List the units », de 30 à 90 ms après le titre. `findByText` ne réussissait que s’il voyait le titre seul. Si les fournisseurs répondent après le rendu, ou si un autre test du fichier a déjà monté le lecteur (`--sequence.shuffle.tests --sequence.seed=3`), il trouve deux éléments jusqu’à la fin du délai. L’état partagé est la file `readyQueue` de Scalar, propre au module et donc limitée au fichier.
  - **Correction.** Le test importe le lecteur réel avant de commencer et cherche le titre `h3` de l’opération, toujours avec `findByText` et cinq secondes. Précharger sans préciser le titre échoue quand les réglages arrivent 600 ms plus tard. Avec les deux changements, ce cas passe, comme le blocage simulé et six ordres de tests (graines 1 à 6).
  - **Témoin négatif.** Sur une copie du test sans l’opération dans le document, le contrôle échoue avant et après la correction (« Unable to find », environ 5,1 s).
  - Aucun défaut de l’application constaté. Le fichier est aussi dans `touches` de [E-79](E-79-api-viewer-test-warnings.md), dont les avertissements Vue restent inchangés.
- 2026-12-22 · En attente du créneau du coordinateur, après les mesures de C-80, pour cinq passages de la suite avec couverture (quatre workers, `taskpolicy -c utility`, test d’origine et test corrigé en alternance). Ils doivent confirmer l’étape en cause dans les conditions des échecs.
