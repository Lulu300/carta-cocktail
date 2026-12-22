---
id: E-77
title: "Partager les unités entre les lignes convertibles d’une fiche"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [E-73, E-76]
touches: [frontend/src/components/ui/UnitConverter.tsx, frontend/src/utils/unitConverter.ts, frontend/src/queries/public.ts, frontend/src/queries/keys.ts, frontend/src/services/api.ts, e2e/tests/units.public.spec.ts, frontend/src/pages/public/CocktailPublicPage.tsx, e2e/support/api.ts]
sources: ["12-mesures.md §Observations dans Chromium"]
branch: feature/E-77-shared-public-units
pr: 373
---

## Contexte

Les unités de conversion sont communes aux ingrédients d’une recette.

## Problème constaté

Une fiche de six lignes convertibles a envoyé six appels aux unités, puis six autres à la visite suivante.

## Ce qu'il faut faire

Réutiliser le client de requêtes pour mutualiser le chargement à la demande. Calculer la quantité affichée depuis la mesure courante et l’unité sélectionnée.

## Critères d'acceptation

- [x] Une requête applicative à froid suffit pour six lignes et une fiche non convertible n’en demande aucune.
- [x] Une erreur laisse lisibles les quantités originales. Une nouvelle quantité recalcule la sélection.

## Tests à ajouter ou adapter

Compter les appels avec MSW puis dans le navigateur une fois le service worker installé. Tester la fraîcheur, le changement de quantité et les choix indépendants par ligne.

## Points d'attention

Distinguer les requêtes applicatives du réchauffement initial du cache hors ligne. Vérifier la marge du budget public.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-22 — [PR #373](https://github.com/Lulu300/carta-cocktail/pull/373) en brouillon. Les lignes lisent les unités dans une requête commune, fraîche cinq minutes pour un invité et rafraîchie à chaque visite pour l’aperçu admin. `unitConverter.ts` reste inchangé, car E-76 calcule déjà la dose depuis la quantité courante et l’unité choisie.
- 2026-12-22 — Ajout de `frontend/src/pages/public/CocktailPublicPage.tsx` au périmètre. Enregistrer une recette recrée ses lignes avec de nouveaux identifiants, ce qui effaçait l’unité choisie à l’arrivée d’une nouvelle quantité. Une première version suivait le rang de la ligne, remplacée après la relecture ci-dessous.
- 2026-12-22 — Ajout de `e2e/support/api.ts` au périmètre pour créer une recette de plusieurs lignes. `AdminApi` y lit aussi les unités une fois par parcours au lieu d’une fois par cocktail, afin de compenser les requêtes du nouveau parcours. Le quota de l’API ne change pas. Le total de la suite reste à mesurer sur une pile, voir [D-68](D-68-playwright-api-rate-limit.md).
- 2026-12-22 — Avec les anciennes sources, trois des quatre nouveaux tests de page échouent, dont celui qui compte six requêtes au lieu d’une. Les 56 tests des trois fichiers concernés passent après correction. Chargement initial de 138,38 ko gzip pour un budget de 140 ko. Le parcours Playwright est écrit et typé, mais n’a pas encore été exécuté.
- 2026-12-22 — Relecture indépendante de `46ce58fb`, changements demandés. Avec la clé par rang, réordonner, ajouter, remplacer ou retirer une ligne donnait l’unité choisie, la liste ouverte et le focus à un autre ingrédient. La clé réunit maintenant la recette, le type et l’identifiant de la source, puis le numéro d’occurrence, tous déjà présents dans la réponse publique. Le choix suit son ingrédient et disparaît avec lui. Limite : deux lignes de même source ne se distinguent que par leur ordre. Si elles sont échangées ou si la première est retirée, le choix reste au même numéro d’occurrence.
- 2026-12-22 — Neuf tests de page couvrent ces cas. Sept échouent avec la clé par rang et cinq avec l’identifiant de ligne d’origine. Les 219 tests des pages publiques, des requêtes et du convertisseur passent après correction. Chargement initial de 138,46 ko gzip pour un budget de 140 ko.
- 2026-12-22 — Le parcours Playwright compte les requêtes de la seconde visite une fois revenu à la carte, sans pause arbitraire. `AdminApi` vérifie les unités demandées avant de créer l’ingrédient. Selon la relecture, la lecture unique des unités économise environ 29 requêtes et le nouveau parcours en ajoute environ 30. Le bilan attendu est donc neutre et reste à mesurer.
- 2026-12-22 — Intégration de `develop` à `63be27d3` par le commit de fusion `7336f1ff`, sans conflit. La vérification ciblée passe sur ce commit avec 2 005 tests frontend, Smoke et 37 parcours Playwright. Sur ordinateur et Pixel 7, service worker installé et réchauffement terminé avant le comptage, la page envoie une requête d’unités pour six lignes, aucune à la visite suivante et aucune pour la fiche non convertible.
- 2026-12-22 — Trafic mesuré dans les journaux du backend des piles isolées, toutes les requêtes `/api` sauf `/api/health`, par client et par minute. Sur `7336f1ff`, la suite envoie 590 requêtes en 33 s, soit une marge de 10 sur le quota de 600. L’estimation d’un bilan neutre était fausse. `AdminApi` lit désormais les unités une fois par processus Playwright au lieu d’une fois par parcours. Avec `ad5ae905`, 37 parcours réussis et 569 requêtes en 31 s, soit une marge de 31, au niveau des 568 relevées pour D-60. Aucune réponse 429 dans les deux essais, quota inchangé. La marge reste faible et relève de [D-68](D-68-playwright-api-rate-limit.md).
- 2026-12-22 — Les tests MSW vérifient le repli sur les quantités d’origine en cas d’erreur 500 et le choix qui suit son ingrédient après réordonnancement. Le résultat de la vérification complète figure dans la PR pour la tête relue.
