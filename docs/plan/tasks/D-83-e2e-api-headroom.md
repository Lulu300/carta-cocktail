---
id: D-83
title: "Retrouver une réserve de 100 requêtes API par pile Playwright"
phase: D
lane: ci
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [D-68]
touches: [e2e/support/, e2e/tests/, e2e/playwright.config.ts, scripts/test-stack/stack.mjs, scripts/test-stack/run.mjs, scripts/test-stack/test/, scripts/test-stack/README.md]
sources: []
branch:
pr:
---

## Contexte

[D-68](D-68-playwright-api-rate-limit.md) a isolé les profils sur des piles distinctes et documenté la [réserve à garder lors de l’ajout de parcours](../../../scripts/test-stack/README.md#adding-a-journey). Chaque pile doit pouvoir exécuter son profil entier avec au moins 100 requêtes libres sur 600, même si tout tient dans la même fenêtre de 60 secondes.

## Problème constaté

La vérification ciblée de [C-103](C-103-bottle-import-service.md) a réussi avec les mesures suivantes, préparation de session comprise. Chaque profil tient dans une seule fenêtre. Aucun HTTP 429 ni incohérence de mesure.

| Profil | Tests réussis | Client API | Navigateur | Total | Sans réponse | Réserve au pire |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chromium | 31 | 140 | 363 | 503 | 1 | 97 |
| Pixel 7 | 14 | 80 | 120 | 200 | 0 | 400 |

Il manque trois requêtes de réserve sur ordinateur. La requête sans réponse a été transmise au backend et figure dans le total. La mesure porte sur un seul lancement par profil. Elle ne démontre ni la fréquence de l’écart ni sa cause. C-103 ne modifie aucun parcours et les deux routes d’import de bouteilles sont absentes du relevé.

## Ce qu'il faut faire

1. Mesurer la suite principale par profil, parcours et route avec le lanceur isolé et son rapport de quota. Distinguer les préparations du client API des actions du navigateur. Vérifier les préparations attribuées au parcours précédent par les crochets `beforeAll`.
2. Supprimer les préparations redondantes démontrées en conservant les scénarios, les assertions et l’isolation des données. Chiffrer le gain par profil.
3. Si la réserve reste insuffisante, répartir les parcours sur des profils supplémentaires avec une pile isolée par profil, selon D-68. Documenter les mesures et la répartition retenue.

## Critères d'acceptation

- [ ] Chaque profil de la suite principale conserve au moins 100 requêtes libres sur 600 pour le lancement entier, requêtes sans réponse comprises.
- [ ] Tous les parcours et toutes les assertions sont conservés avec leurs navigateurs et appareils respectifs. Aucun HTTP 429 ni incohérence de mesure.
- [ ] Les mesures avant et après distinguent préparations et navigateur, expliquent les économies et justifient toute nouvelle répartition.

## Tests à ajouter ou adapter

Vérifier la couverture des parcours par les profils, les aides de préparation modifiées et l’isolation entre tests. Exécuter la suite principale via `node scripts/test-stack/run.mjs e2e`. Comparer les journaux par parcours et route avec `node scripts/test-stack/quota.mjs`, les totaux, les fenêtres et les pics sur 60 secondes. Vérifier le nettoyage de chaque pile.

## Points d'attention

Ne modifier ni l’application, ni les limites, ni le service worker, ni le comptage. Ne pas différer des appels pour faire changer la fenêtre, masquer les erreurs ou relancer pour obtenir une meilleure mesure.

## Journal

- 2026-12-25 — Constat du ciblé C-103 sur `5e788961549288718e00895f70a70752e9a43453`, base `44351d42e957eb4a051468701be35aa418d66f92`. Les 503 requêtes Chromium couvrent 44,7 s et les 200 requêtes Pixel 7 couvrent 14,0 s. Suivi demandé par le coordinateur, sans modification de la suite dans C-103.
