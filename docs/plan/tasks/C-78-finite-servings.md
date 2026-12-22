---
id: C-78
title: "Séparer les très grands nombres de portions du stock non mesuré"
phase: C
lane: backend
criticite: moyenne
effort: M
status: in-progress
owner: agent
depends_on: [C-75]
touches: [backend/src/services/availabilityService.ts, backend/src/validation/availability.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, frontend/src/utils/servings.ts, frontend/src/components/ui/ServingsBadge.tsx, frontend/src/components/admin/cocktails/, frontend/src/pages/public/PublicCocktailItem.tsx, backend/src/mcp/__snapshots__/tools.json, frontend/src/test/factories.ts, scripts/quality/mutate.mjs, scripts/quality/mutate.test.mjs, docs/agents/backend.md, docs/agents/quality.md]
sources: ["13-produit.md §Trois autres cas"]
branch: feature/C-78-finite-servings
pr: 394
---

## Contexte

Le serveur renvoie 999 quand aucun volume ne limite les portions. Une mesure réelle peut aussi atteindre ou dépasser ce nombre.

## Problème constaté

Un seul trait de 0,6 ml par verre avec 700 ml disponibles donne 1 166 doses. L’interface indique un stock illimité.

## Ce qu'il faut faire

Transmettre une indication explicite de stock non borné par une mesure, conserver le contrat de lecture des clients existants et l’utiliser dans les badges concernés.

## Critères d'acceptation

- [ ] Les nombres réels 998, 999 et 1 166 restent des nombres.
- [ ] Le cas non mesuré conserve son libellé et le cas indisponible reste à zéro.

## Tests à ajouter ou adapter

Tester une bouteille à petit dosage et un ingrédient non mesuré par les routes et par les composants. Vérifier le contrat généré et un ancien résultat en cache.

## Points d'attention

Une comparaison d’égalité à 999 seule ne suffit pas. Ne transmettre aucune donnée de stock supplémentaire aux invités.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-23 — Nouveau champ `unlimitedServings` dans les réponses admin de disponibilité. Il vaut vrai quand le cocktail est disponible et qu’aucun volume mesuré ne le limite. `maxServings` et les autres champs gardent leur valeur, 999 compris. Les anciens clients continuent donc à lire la réponse, mais affichent toujours une mesure de 999 ou plus sans limite. La règle de calcul du stock et des bouteilles préférées ne change pas.
- 2026-12-23 — Réponse antérieure sans ce champ. L’ancien serveur n’envoyait 999 comme valeur conventionnelle qu’à l’identique, donc tout autre nombre vient d’une mesure et s’affiche. Une valeur de 999 reste ambiguë et conserve « Sans limite de stock ». Ce cas se limite à une interface plus récente que le serveur. Les réponses de disponibilité demandent une session et n’entrent pas dans le cache du service worker.
- 2026-12-23 — Les routes publiques ne changent pas. Elles donnent `available` sans nombre de portions ni indicateur, y compris dans l’aperçu admin. Le badge de la carte publique reste réservé à l’admin connecté, qui lit la route admin.
- 2026-12-23 — Le tri admin par portions place désormais un cocktail sans limite avant tout nombre mesuré. Sans cela, 1 166 doses passeraient devant « Sans limite de stock ».
- 2026-12-23 — Ajouts à `touches`. L’instantané MCP reprend le schéma de réponse. La fabrique de tests suit le contrat. Le pilote de mutations de D-61 cherche le texte `>= UNLIMITED_SERVINGS`, retiré ici, et compare `b6f210c` à la version courante. Il reconnaît maintenant la forme propre à chaque révision. Les deux guides décrivent la règle. `frontendTypes.ts` et `types/index.ts` n’ont pas eu besoin de changer, car le type existant porte le nouveau champ.
- 2026-12-23 — Phase légère terminée, tests ciblés seulement. Restent l’intégration de la dernière base, le rendu à 375 px dans les deux thèmes, la mesure du premier chargement public après F-23, le pilote de mutations et la vérification complète.
