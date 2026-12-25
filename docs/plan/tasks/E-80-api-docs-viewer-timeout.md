---
id: E-80
title: "Diagnostiquer le dépassement de délai du test de chargement de la documentation API"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [D-54]
touches: [frontend/src/pages/admin/ApiDocsPage.test.tsx]
sources: []
branch: fix/E-80-api-docs-viewer-timeout
pr: https://github.com/Lulu300/carta-cocktail/pull/368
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

- [x] Le diagnostic s’appuie sur des mesures comparables et identifie l’étape qui dépasse le délai. Les résultats initiaux et les conditions de chaque essai restent consultables.
- [x] Le test vérifie toujours le rendu effectif de « List the units » dans le lecteur, conserve les cinq secondes d’attente de `findByText` et échoue si l’opération manque.
- [x] Les preuves couvrent le fichier seul, plusieurs passages de la suite locale avec couverture dans les conditions étudiées et la CI Linux sur le commit proposé.

## Tests à ajouter ou adapter

Dans `frontend/`, comparer `CI=true npm test -- src/pages/admin/ApiDocsPage.test.tsx` et `CI=true npm run test:coverage -- --maxWorkers=4`. Sous macOS, reprendre la priorité `taskpolicy -c utility` pour comparer avec les observations. Vérifier sur une copie de test que retirer l’opération du document fait échouer le contrôle.

## Points d'attention

Conserver le lecteur réel, le délai de cinq secondes, les assertions et la couverture. Éviter les pauses arbitraires et les relances automatiques qui masquent un échec. Coordonner les essais lourds sur la machine partagée et les modifications du fichier avec E-79.

## Journal

- 2026-12-13 · [D-53, PR #346](https://github.com/Lulu300/carta-cocktail/pull/346), `d6a37df`. Sous macOS à priorité `utility` avec 17 workers, 1 958 tests frontend sur 1 959 ont réussi. L’attente à la ligne 44 a dépassé son délai. Tous les tests ont réussi en CI Linux.
- 2026-12-13 · [C-69, PR #350](https://github.com/Lulu300/carta-cocktail/pull/350), `ae15651`. Sous macOS avec `taskpolicy -c utility` et quatre workers, seul ce cas a échoué. Vitest indique 7 060 ms pour le test entier. La CI Linux a réussi. Le même fichier exécuté seul avec `CI=true` à priorité `utility` a réussi ses quatre tests, dont celui-ci en 1 017 ms.
- 2026-12-22 · Diagnostic léger sur `280a44d`, macOS 27.2.1, Node 26.13.1, Vitest 5.1.2, 18 cœurs. Fichier seul, un worker, réponses simulées par MSW. Tous les instants du tableau partent du début du premier test. La réponse OpenAPI elle-même prend la différence entre son départ et son arrivée, soit de 9 à 13 ms dans les trois premiers cas.

  | Conditions | Charge (1 min) | Requête OpenAPI, départ → arrivée | Import du lecteur, début → fin | Opération dans le DOM |
  |---|---|---|---|---|
  | Priorité normale | 23,1 | 37 → 47 ms | 55 → 1 119 ms | 1 286 ms |
  | `taskpolicy -c utility` | 21,7 | 28 → 37 ms | 45 → 947 ms | 1 068 ms |
  | `utility` avec couverture | 21,7 | 37 → 50 ms | 60 → 1 247 ms | 1 435 ms |
  | `taskpolicy -b`, essai 1 | 23,7 | 101 → 158 ms | 179 → 2 447 ms | 2 899 ms |
  | `taskpolicy -b`, essai 2 | 22,1 | 40 → 52 ms | 63 → 2 344 ms | 2 677 ms |
  | Priorité normale, machine chargée, trois essais | de 56 à 64 | non relevée | non isolé | de 2 471 à 3 172 ms |

  - **Étape lente.** L’import différé de `ApiReference` évalue plusieurs milliers de modules et bloque le fil presque d’un seul tenant. Ce temps est pris sur les cinq secondes de `findByText`.
  - **Recherche ambiguë.** Le menu latéral du lecteur affiche aussi « List the units », de 30 à 90 ms après le titre. `findByText` ne réussissait que s’il voyait le titre seul. Si les fournisseurs répondent après le rendu, ou si un autre test du fichier a déjà monté le lecteur, il trouve deux éléments jusqu’à la fin du délai. L’état partagé est la file `readyQueue` de Scalar, propre au module et donc limitée au fichier.
  - **Correction.** Le test importe le lecteur réel avant de commencer et cherche le titre `h3` de l’opération, toujours avec `findByText` et cinq secondes. Précharger sans préciser le titre échoue quand les réglages arrivent 600 ms plus tard. Avec les deux changements, ce cas passe, comme le blocage simulé et six ordres de tests (graines 1 à 6).
  - Aucun défaut de l’application constaté. Le fichier est aussi dans `touches` de [E-79](E-79-api-viewer-test-warnings.md), dont les avertissements Vue restent inchangés.
- 2026-12-22 · Messages relevés pour chaque type d’échec. Ceux de D-53 et de C-69 n’avaient pas été conservés.

  | Type d’échec | Essai | Message de Testing Library | Durée du test |
  |---|---|---|---|
  | Import trop long | Suite avec couverture, test d’origine, passage 2 | `Unable to find an element with the text: List the units` | 12 846 ms |
  | Import trop long, simulé | Blocage de 6 s pendant l’import, test d’origine | `Unable to find an element with the text: List the units` | 6 841 ms |
  | Recherche ambiguë | Ordre mélangé (`--sequence.shuffle.tests --sequence.seed=3`), test d’origine | `Found multiple elements with the text: List the units` | 5 159 ms |
  | Recherche ambiguë | Lecteur préchargé sans préciser le titre, réglages retardés de 600 ms | `Found multiple elements with the text: List the units` | 5 647 ms |
  | Témoin négatif | Copie du test d’origine, opération retirée du document | `Unable to find an element with the text: List the units` | 5 068 ms |
  | Témoin négatif | Copie du test corrigé, opération retirée du document | `Unable to find an element with the text: List the units, which matches selector 'h3'` | 5 075 ms |
- 2026-12-22 · Suite avec couverture sur `66b8645`, passages séquentiels, quatre workers, `taskpolicy -c utility`, mêmes versions. Le test d’origine remplaçait le test corrigé pour les passages « origine ».

  | Passage | Charge (1 min) | Import du lecteur | Attente dans `findByText` | Durée | Résultat |
  |---|---|---|---|---|---|
  | Origine 1 | de 20 à 32 | 4,6 s | 4,9 s | 64 s | 1 985 tests réussis |
  | Corrigé 1 | de 32 à 44 | avant les tests | 0,6 s | 59 s | 1 985 tests réussis |
  | Origine 2 | de 35 à 53 | fil bloqué 12,7 s | délai dépassé | 106 s | 1 échec, 1 984 réussis |
  | Corrigé 2, interrompu | de 29 à 42 | avant les tests | 1,2 s | – | arrêt de la session (143) après 117 fichiers sur 153, sans échec |
  | Corrigé 2, repris du début | de 28 à 44 | avant les tests | 1,0 s | 168 s | 1 985 tests réussis |
  | Corrigé 3 | de 26 à 38 | avant les tests | 0,9 s | 127 s | 1 985 tests réussis |

  Origine 2 reproduit l’échec étudié et désigne l’import comme l’étape qui dépasse le délai. La charge a varié entre les passages et à l’intérieur de chacun, avec des essais de navigateur et des compilations Swift d’autres sessions par moments. Ces durées ne permettent donc pas de chiffrer un gain.
- 2026-12-22 · CI Linux sur `66b8645` : le job Frontend réussit avec couverture (1 985 tests, celui-ci en 1 106 ms). Le job Backend échoue sur l’audit de `mysql2`, traité par B-28. Le commit suivant ne change que des commentaires du test et cette fiche. Son résultat de CI et la validation complète figurent dans la PR.
