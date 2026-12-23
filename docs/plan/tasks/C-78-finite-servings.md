---
id: C-78
title: "Séparer les très grands nombres de portions du stock non mesuré"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [C-75]
touches: [backend/src/services/availabilityService.ts, backend/src/validation/availability.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, frontend/src/utils/servings.ts, frontend/src/components/ui/ServingsBadge.tsx, frontend/src/components/admin/cocktails/, frontend/src/pages/public/PublicCocktailItem.tsx, backend/src/mcp/__snapshots__/tools.json, frontend/src/test/factories.ts, frontend/src/test/formerAvailabilities.ts, scripts/quality/mutate.mjs, scripts/quality/mutate.test.mjs, docs/agents/backend.md, docs/agents/quality.md, docs/agents/frontend.md]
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

- [x] Les nombres réels 998, 999 et 1 166 restent des nombres.
- [x] Le cas non mesuré conserve son libellé et le cas indisponible reste à zéro.

## Tests à ajouter ou adapter

Tester une bouteille à petit dosage et un ingrédient non mesuré par les routes et par les composants. Vérifier le contrat généré et un ancien résultat en cache.

## Points d'attention

Une comparaison d’égalité à 999 seule ne suffit pas. Ne transmettre aucune donnée de stock supplémentaire aux invités.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-23 — Nouveau champ `unlimitedServings` dans les réponses admin de disponibilité. Il vaut vrai quand le cocktail est disponible et qu’aucun volume mesuré ne le limite. `maxServings` et les autres champs gardent leur valeur, 999 compris. Les anciens clients continuent donc à lire la réponse, mais affichent toujours une mesure de 999 ou plus sans limite. La règle de calcul du stock et des bouteilles préférées ne change pas.
- 2026-12-23 — Réponse d’un serveur antérieur, sans ce champ. La première version gardait « Sans limite de stock » pour toute valeur de 999. La relecture a relevé que les deux badges et le tri reçoivent aussi les lignes, qui lèvent ce doute. Le cocktail est sans limite s’il est disponible et si `availableCount` vaut `null` sur toutes ses lignes. Une seule ligne avec un compte, zéro compris, indique une mesure. Une ligne libre ou orpheline n’a pas de compte et ne change donc rien. L’indicateur explicite reste prioritaire, y compris à faux. `hasUnlimitedServings` porte cette règle pour les badges et le tri, et l’interface ne compare plus aucun nombre à 999.
- 2026-12-23 — Les routes publiques ne changent pas. Elles donnent `available` sans nombre de portions ni indicateur, y compris dans l’aperçu admin. Le badge de la carte publique reste réservé à l’admin connecté, qui lit la route admin.
- 2026-12-23 — Le tri admin « Plus de doses d’abord » de E-66 place un cocktail sans limite avant tout nombre mesuré, puis suit le nom à égalité. Les cocktails retirés restent en dernier, même sans limite de stock.
- 2026-12-23 — Ajouts à `touches`. L’instantané MCP reprend le schéma de réponse. La fabrique de tests suit le contrat et `formerAvailabilities.ts` réunit les réponses antérieures utilisées par les badges et la règle. Le pilote de mutations de D-61 cherche le texte `>= UNLIMITED_SERVINGS`, retiré ici, et compare `b6f210c` à la version courante. Il reconnaît maintenant la forme propre à chaque révision. L’ancienne garde sa mutation et son classement. La nouvelle remplace `every` par `some` sur les lignes. Les guides `backend.md`, `quality.md` et `frontend.md` décrivent la règle, le dernier donnait encore 999 comme seuil du libellé. `frontendTypes.ts` et `types/index.ts` n’ont pas eu besoin de changer, car le type existant porte le nouveau champ.
- 2026-12-23 — Limites. Un client qui ignore `unlimitedServings` et compare à 999 garde son ancien affichage. Le schéma de sortie MCP refuse les champs inconnus. Un client MCP qui valide les réponses avec une liste d’outils gardée d’avant la mise à jour peut donc rejeter les deux outils de disponibilité jusqu’à sa prochaine lecture de la liste. Ce risque est déduit du schéma et du code du client du SDK, aucun essai ne l’a mesuré.
- 2026-12-23 — Relecture intermédiaire de `778dd21`, changements demandés sur le repli et sur `frontend.md`, traités dans `0d020e94`. Deuxième avis favorable sur le fond pour `0d020e94`. Les deux avis sont caducs depuis les commits suivants.
- 2026-12-23 — `develop` à `d4950998` intégré par le commit de fusion `43578e90`, sans conflit. Les types générés et l’instantané MCP n’ont pas dérivé. Le cas de test « ligne illisible » décrivait une ligne de bouteille orpheline seule, qui ne rend pas un cocktail indisponible. Une recette vide le remplace, indisponible depuis E-66 et sans aucun compte.
- 2026-12-23 — Premier chargement public de 139,81 ko gzip, contre 139,76 ko sur `d4950998`. Le budget de 140 ko est inchangé, il reste 0,19 ko.
- 2026-12-23 — Rendu dans Chromium à 375 px sur une pile isolée, avec des données créées par l’API et un test gardé hors dépôt. Carte en liste et en grille avec photos chargées, thèmes sombre et clair, français et anglais, pour l’admin et pour un invité, puis `/admin/cocktails` trié par doses. 0, 998, 999 et 1 166 doses, sans limite et retiré s’affichent comme prévu, sans débordement. L’invité ne demande jamais les disponibilités, ne reçoit aucun nombre et retrouve la carte hors ligne. Les photos de test sont unies et claires. WebKit et Firefox n’ont pas été essayés.
- 2026-12-23 — Axe ne relève rien sur la carte. Sur `/admin/cocktails`, il signale un défaut antérieur, hors de cette tâche. La raison d’une ligne manquante (`opacity-80` dans `AvailabilityWarnings.tsx`) a un contraste de 4,4:1 pour 4,5:1 attendus. Signalé au coordinateur pour une fiche distincte.
- 2026-12-23 — Pilote de mutations sur `b6f210c` et `a9fe36b2`. Sur l’ancienne révision, 11 tests témoins, trois échecs pour `<= 3` et la survie connue de `>= 999`. Sur la nouvelle, 29 tests témoins, trois échecs pour `<= 3` et un pour `every` remplacé par `some`. Le pilote ne lance que `servings.test.ts`.
- 2026-12-23 — `verify.mjs C-78 --targeted` réussi sur `a9fe36b2`, Node 26.15.0, avec 2 423 tests backend, 2 198 tests frontend, 343 tests de scripts sans aucun ignoré, le smoke et 43 parcours Playwright. Au plus 477 requêtes par client en 60 s pour un quota de 600, sans réponse 429.
- 2026-12-23 — Notes de version : les réponses admin de disponibilité et les outils MCP `list_cocktail_availability` et `get_cocktail_availability` ont un nouveau champ `unlimitedServings`, vrai quand aucun stock mesuré ne limite un cocktail disponible. `maxServings` ne change pas. Aucune étape obligatoire, `breaking: false`. Certains clients MCP qui valident les réponses avec un ancien schéma strict gardé en cache peuvent les rejeter, risque déduit et non mesuré. En cas d’erreur après la mise à jour, actualiser la liste d’outils ou reconnecter le client.
- 2026-12-23 — Critères cochés, fiche terminée. Le bilan de `--full` sur ce commit est consigné dans la PR.
