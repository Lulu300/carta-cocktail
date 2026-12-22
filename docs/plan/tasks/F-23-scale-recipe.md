---
id: F-23
title: "Multiplier et imprimer les quantités pour une tournée"
phase: F
lane: frontend
criticite: moyenne
effort: M
status: in-progress
owner: agent
depends_on: [E-77, C-70, C-71]
touches: [frontend/src/pages/public/CocktailPublicPage.tsx, frontend/src/pages/public/GlassCountField.tsx, frontend/src/components/ui/UnitConverter.tsx, frontend/src/utils/unitConverter.ts, frontend/src/i18n/locales/public/, e2e/tests/units.public.spec.ts, e2e/tests/public-layout.spec.ts, e2e/tests/offline.public.spec.ts, docs/plan/tasks/E-88-small-dose-rounding.md]
sources: ["13-produit.md §2 · Préparer"]
branch: feature/F-23-scale-recipe
pr: 391
---

## Contexte

Une personne souhaite préparer plusieurs verres de la même recette sans recopier les mesures.

## Problème constaté

Le calcul mental devient délicat avec les fractions et les conversions.

## Ce qu'il faut faire

Ajouter un sélecteur positif de nombre de verres, initialement à un. Multiplier avant de convertir et d’arrondir. Imprimer le nombre de verres et les mesures choisies.

## Critères d'acceptation

- [ ] Quatre fois 2 cl donnent 8 cl ou 80 ml. Un demi-citron devient deux citrons.
- [ ] Revenir à un verre restitue les quantités initiales. Une unité déjà choisie suit le multiplicateur.
- [ ] Les étapes libres restent inchangées avec un rappel. Stock, recette et export JSON restent intacts.

## Tests à ajouter ou adapter

Tester les fractions, les entrées invalides, une conversion avant et après le changement et l’impression. Vérifier les décimales françaises et le chargement hors ligne.

## Points d'attention

Ne pas déduire le stock. Préserver le budget de la carte publique en contrôlant le chargement du composant.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-22 — **Choix.** Un champ « Nombre de verres », de 1 à 999, suit le titre des ingrédients. Le nombre vit dans la page : il revient à un sur une autre recette et n’est ni envoyé ni enregistré. Une saisie vide, nulle, négative, décimale ou trop grande est signalée. Les quantités gardent alors le dernier nombre valide, qui revient dans le champ à sa sortie.
- 2026-12-22 — **Calcul, première version.** Pour une pièce ou une unité écrite par son nom, la fraction affichée était multipliée : un 0,33 enregistré comptait pour un tiers. Remplacé par la correction ci-dessous.
- 2026-12-22 — **Rappel.** Il apparaît dès deux verres si la recette a des étapes. Repérer les quantités dans un texte libre manquerait celles écrites en lettres, la phrase dit donc de multiplier celles qui y figurent.
- 2026-12-22 — **Extensions de `touches`.** `GlassCountField.tsx` isole la saisie de la page. Les parcours `public-layout` et `offline` sont complétés, plutôt qu’un nouveau parcours, pour vérifier la largeur à 375 px, l’impression et la conversion hors ligne sans entamer davantage le quota de l’API. Le parcours hors ligne passe au centilitre et ajoute la requête des unités.
- 2026-12-22 — **Phase légère.** 182 tests ciblés réussis en local, sans pile ni navigateur. Arrondir avant de multiplier fait échouer les deux tests prévus. Aucune donnée, dépendance ni limite n’est modifiée.
- 2026-12-22 — **CI de la PR.** Sur `deec4c8e`, 2 119 tests frontend et 42 parcours Playwright réussis, dont les trois parcours modifiés. Au plus 437 requêtes par client en 60 s pour un quota de 600. [Chargement initial](https://github.com/Lulu300/carta-cocktail/actions/runs/51184087776) de 139,74 ko gzip pour un budget de 140 ko, contre 139,21 ko sur la base. La marge de 0,26 ko est à mesurer de nouveau après l’intégration d’E-83, qui modifie aussi `api.ts`.
- 2026-12-22 — **Labeler, suite de D-66.** [PR #391](https://github.com/Lulu300/carta-cocktail/pull/391) ouverte à 22:15:52 UTC sans étiquette. [L’exécution `pull_request`](https://github.com/Lulu300/carta-cocktail/actions/runs/51184087740) réussit et `github-actions[bot]` pose `feature` à 22:16:06 UTC. L’ancien déclencheur, encore sur `main`, échoue au démarrage comme prévu.
- 2026-12-22 — **Correction du calcul.** Cette première version arrondissait avant de multiplier, contrairement à la fiche, et l’écart grandissait avec le nombre de verres : 100 × 0,34 donnait 33⅓ au lieu de 34. La page multiplie désormais la valeur enregistrée, puis le convertisseur convertit, arrondit et écrit le résultat. Les glyphes ne servent qu’à l’affichage final. Trois fois 0,33 tasse donne 0,99 tasse, soit 247,5 ml. `UnitConverter.tsx` et `unitConverter.ts` redeviennent identiques à la base, le rendu pour un verre ne change donc pas. Les deux tests de page sur les fractions, en français et en anglais, échouent avec la première version. 163 tests ciblés réussis. Poids estimé sans build en baisse de 0,05 ko, à mesurer.
- 2026-12-22 — **Relecture de `1b0be3e3`, changements demandés.** Elle relève l’arrondi avant multiplication et suggère de garder un cas particulier pour les tiers approchés. Décision du coordinateur : partir de la valeur enregistrée pour toutes les unités, comme le demande la fiche. Rien ne distingue de façon sûre un 0,33 voulu d’un tiers approché, et le calcul ne doit pas dépendre de la présence d’un pluriel. Un vrai tiers donne toujours une unité entière pour trois verres.
- 2026-12-22 — **Saisie.** `04` et `4.0` restaient dans le champ à sa sortie quand la valeur valide était 4, car React les compare au nombre 4. Le champ reçoit maintenant une chaîne. Les tests lisent le texte affiché et échouaient avant la correction. Le message d’erreur passe à la ligne à côté du champ, au lieu d’ajouter une ligne qui déplacerait le bouton Imprimer à sa disparition. À confirmer dans un navigateur, comme la sélection du nombre au toucher : les commentaires qui l’affirmaient sont corrigés.
- 2026-12-22 — **Tests ajoutés.** 0,255 pièce et 2,26 g jusqu’à 100 verres, et une unité sans pluriel qui revient à son abréviation, dans les deux langues. Les quatre tests de fractions et de décimales échouent avec le calcul de `1b0be3e3`. 167 tests ciblés réussis.
- 2026-12-22 — **Extension de `touches`.** [E-88](E-88-small-dose-rounding.md) suit l’arrondi des petites doses proches de 0,01 tasse, relevé pendant la relecture. Il est antérieur à F-23 et n’est pas modifié ici.
- 2026-12-22 — **Phase finale à faire.** Le format imprimé est celui du CSS, 15 × 10 cm, et non A4 comme indiqué d’abord. Intégrer `develop` et mesurer le chargement initial. Contrôler les deux thèmes à 375 px et sur ordinateur, la saisie au clavier et au toucher dans Chromium et si possible WebKit, la conversion, l’export et le hors ligne. Comparer les PDF avant et après, avec et sans photo, à un et quatre verres. Puis lancer la vérification complète. Les scripts sont prêts hors dépôt et n’ont pas été lancés.
