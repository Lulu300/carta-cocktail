---
id: D-83
title: "Retrouver une réserve de 100 requêtes API par pile Playwright"
phase: D
lane: ci
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [D-68]
touches: [e2e/support/, e2e/tests/, e2e/playwright.config.ts, scripts/test-stack/stack.mjs, scripts/test-stack/run.mjs, scripts/test-stack/test/, scripts/test-stack/README.md]
sources: []
branch: chore/D-83-e2e-api-headroom
pr: 425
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

- [x] Chaque profil de la suite principale conserve au moins 100 requêtes libres sur 600 pour le lancement entier, requêtes sans réponse comprises.
- [x] Tous les parcours et toutes les assertions sont conservés avec leurs navigateurs et appareils respectifs. Aucun HTTP 429 ni incohérence de mesure.
- [x] Les mesures avant et après distinguent préparations et navigateur, expliquent les économies et justifient toute nouvelle répartition.

## Tests à ajouter ou adapter

Vérifier la couverture des parcours par les profils, les aides de préparation modifiées et l’isolation entre tests. Exécuter la suite principale via `node scripts/test-stack/run.mjs e2e`. Comparer les journaux par parcours et route avec `node scripts/test-stack/quota.mjs`, les totaux, les fenêtres et les pics sur 60 secondes. Vérifier le nettoyage de chaque pile.

## Points d'attention

Ne modifier ni l’application, ni les limites, ni le service worker, ni le comptage. Ne pas différer des appels pour faire changer la fenêtre, masquer les erreurs ou relancer pour obtenir une meilleure mesure.

## Journal

- 2026-12-25 — Constat du ciblé C-103 sur `5e788961549288718e00895f70a70752e9a43453`, base `44351d42e957eb4a051468701be35aa418d66f92`. Les 503 requêtes Chromium couvrent 44,7 s et les 200 requêtes Pixel 7 couvrent 14,0 s. Suivi demandé par le coordinateur, sans modification de la suite dans C-103.
- 2026-12-25 — Phase 1 hors Docker sur base `fdcc9735755aacd79528c993164f4178d1cc8689`. Audit des 140 requêtes client API sur les relevés de référence (500 et 503 requêtes sur Chromium, 202 sur Pixel 7 ; 504 relevées sur D-75). Deux simplifications prouvées sans perte de couverture ni d’isolation : retrait de la section par défaut inutilisée dans les deux tests de grille de `e2e/tests/public-layout.spec.ts` (−2 appels `POST /api/menu-sections/menu/:id/sections`) et regroupement des deux bouteilles homonymes identiques en un appel `POST /api/bottles` avec `quantity: 2` via `AdminApi.createBottles` dans `e2e/tests/recipe-import.spec.ts` (−1 appel). L’ingrédient de `e2e/tests/backup.spec.ts` reste en place pour couvrir la restauration des liens relationnels. Ce gain de 3 requêtes ramènerait le total estimé à 497–501 requêtes, insuffisant pour une réserve durable de 100 requêtes face aux variations et aux futurs parcours admin.
- 2026-12-25 — Phase 2 et mesures réelles sur piles isolées (`lima-lot`, base `fdcc9735755aacd79528c993164f4178d1cc8689`, [PR #425](https://github.com/Lulu300/carta-cocktail/pull/425)). Scission desktop en trois profils séquentiels (`chromium-main`, `chromium-public`, `mobile`) ; `E2E_PROFILE=chromium` se développe dans `scripts/test-stack/run.mjs` en `chromium-main` puis `chromium-public` sur deux piles successives afin de conserver tous les parcours ordinateur en lancement manuel, avec refus avant Docker des profils ou moteurs inconnus et de toute combinaison `E2E_BROWSER` + `E2E_PROFILE`. Comparaison indépendante des inventaires avant/après contre `fdcc9735755aacd79528c993164f4178d1cc8689` : 0 écart sur la suite principale (44 entrées), `E2E_PROFILE=chromium` (31), `E2E_PROFILE=mobile` (14) et la matrice 3 moteurs (9 chacun, appareils et `setup` vérifiés). Mesures réelles (1 fenêtre par profil, 0 HTTP 429, 0 requête sans réponse, inventaire Docker vide après démontage) : `chromium-main` 298 requêtes (59 client API, 239 navigateur, réserve 302, pic 298, 33,0 s, 18/18) ; `chromium-public` 201 requêtes (80 client API, 121 navigateur, réserve 399, pic 201, 18,4 s, 14/14) ; `mobile` 199 requêtes (80 client API, 119 navigateur, réserve 401, pic 199, 16,8 s, 14/14). Bilan client API desktop : 140 avant − 3 appels supprimés + 2 appels de la nouvelle pile (1 connexion, 1 lecture `/api/units`) = 139 (59 + 80), pour un surcoût d’un cycle Compose en cache (~2 s d’export d’image + démarrage/arrêt). Validation `--full` réservée au signal coordinateur sur la base `develop` à jour.
- 2026-12-25 — Fusion de `origin/develop` (`ac171bc1004cd7102d0a37771ab70bf73f22b442`, après #423 et #424) et suite de la relecture intermédiaire sur `134d8f1c` : garde `Object.hasOwn(PROFILE_GROUPS, profile)` ajoutée dans `e2e/playwright.config.ts` pour refuser proprement les clés héritées (`toString`, `constructor`, `__proto__`) dans les deux points d’entrée (`stack.test.mjs` 12/12, `scripts/test-stack/test/*.test.mjs` 67/67). Ciblé renouvelé sur `8902bad0` (`chromium-main` 298, `chromium-public` 201, `mobile` 201, 0 HTTP 429). Validation complète `--full --json --frontend-workers 4` lancée sur le commit final propre.
