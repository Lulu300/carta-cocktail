---
id: C-74
title: "Garder la cible explicite de zéro dans les anciens imports"
phase: C
lane: backend
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: [C-71]
touches: [backend/src/services/cocktail/importReferences.ts, backend/src/services/cocktail/cocktailImport.ts, frontend/src/components/import/importResolutions.ts]
sources: ["11-fiabilite.md §Q4"]
branch: fix/C-74-import-zero-stock
pr: 377
---

## Contexte

Une catégorie dont la cible vaut zéro ne déclenche pas d’alerte.

## Problème constaté

La valeur explicite 0 devient 1 à l’aperçu parce que le défaut est appliqué à toute valeur fausse.

## Ce qu'il faut faire

Réserver le défaut au champ absent. Vérifier que l’assistant conserve la valeur lors de la création de catégorie.

## Critères d'acceptation

- [x] Une cible de 0 reste à 0 en base et ne crée pas de pénurie.
- [x] Une cible absente utilise la valeur par défaut et une cible positive reste inchangée.

## Tests à ajouter ou adapter

Faire passer les trois cas par aperçu, confirmation puis lecture de catégorie et des pénuries.

## Points d'attention

Ne pas réintroduire le stock dans les exports actuels. Le cas concerne les fichiers manuels ou historiques.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-22 — `?? 1` réserve le défaut au champ absent. Test de régression sur la route (aperçu, confirmation, base, pénuries) en échec pour zéro avant correction. L’assistant conservait déjà la valeur ; un test le vérifie pour 0, 1 et 3. Validation complète en attente du créneau après D-68.
- 2026-12-22 — Test du schéma d’import ajouté : champ absent ou zéro conservé, `null`, -1, 1,5, `"0"`, chaîne vide et `false` refusés sur `desiredStock`. Limites préexistantes, inchangées : dans un fichier manuel à catégorie répétée, la dernière ligne l’emporte (une ligne sans cible redonne 1) ; une création par l’API sans cible reçoit le défaut de la base.
- 2026-12-22 — `develop` intégré (`6403a6ec`, avec D-68) par fusion `469991ca`. Première vérification ciblée : paquets et Smoke réussis, puis échec du téléchargement de Chromium par Playwright (`ECONNRESET`, délais de 30 s ; CDN mesuré à environ 52 Ko/s). Dérogation accordée par le coordinateur à `PLAYWRIGHT_BROWSERS_PATH=0` : copie privée temporaire des mêmes révisions lues dans le cache partagé. Vérification ciblée ensuite réussie, ordinateur 27/27 (421 requêtes) et Pixel 7 13/13 (204), aucun 429. La vérification complète de la tête finale figure dans la [PR #377](https://github.com/Lulu300/carta-cocktail/pull/377).
