---
id: C-75
title: "Écarter les préférences étrangères à la catégorie après reclassement"
phase: C
lane: backend
criticite: moyenne
effort: M
status: in-progress
owner: agent
depends_on: [C-71]
touches: [backend/src/services/availabilityService.ts, backend/src/services/cocktail/cocktailService.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/i18n/, backend/src/routes/cocktails.ts, docs/agents/backend.md]
sources: ["11-fiabilite.md §Q6"]
branch: feature/C-75-reclassified-preferred-bottle
pr: 382
---

## Contexte

Les bouteilles préférées sont indicatives. Toutes les bouteilles éligibles de la catégorie peuvent servir.

## Problème constaté

Après déplacement de la seule bouteille, la même ligne annonce une catégorie vide et une préférée disponible.

## Ce qu'il faut faire

Vérifier l’appartenance au calcul pour les recettes existantes et lors de l’enregistrement de nouvelles préférences. Conserver les liens historiques sans effacement implicite.

## Critères d'acceptation

- [ ] Une bouteille déplacée ne satisfait plus la préférence de son ancienne catégorie.
- [ ] Une autre bouteille de cette catégorie peut rendre le cocktail disponible sans supprimer l’avertissement.

## Tests à ajouter ou adapter

Déplacer une préférée par la route des bouteilles, avec et sans alternative. Relire le détail, la liste et la carte publique. Vérifier aussi un retour dans la catégorie.

## Points d'attention

Conserver la règle C-08. Faire valider séparément toute suppression automatique de références.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-22 — Une préférée ne compte dans `preferredAvailable` que si elle appartient encore à la catégorie de sa ligne. Le lien reste en base et compte de nouveau si la bouteille revient. La règle C-08 est inchangée : les préférées ne limitent jamais les portions. À la création et à l’édition, une nouvelle préférence étrangère à la catégorie est refusée (400 traduit, ligne et identifiants dans `details`), dans la transaction et avant toute écriture. Une édition conserve les préférences étrangères déjà enregistrées, comptées par catégorie et bouteille comme les défauts de C-21, car le formulaire renvoie la recette entière.
- 2026-12-22 — `cocktailImport.ts` n’est pas modifié : C-71 refuse déjà une préférée d’une autre catégorie, et `createCocktailIn` applique en plus la nouvelle vérification. Un test couvre le déplacement entre l’aperçu et la confirmation.
- 2026-12-22 — Extensions : `backend/src/routes/cocktails.ts` pour décrire le nouveau motif de 400 dans l’API documentée, `docs/agents/backend.md` pour la règle de disponibilité. Les parcours complets (route des bouteilles, détail, liste, carte publique) sont dans le nouveau fichier `backend/src/routes/preferredBottles.test.ts`.
- 2026-12-22 — Limites préexistantes, inchangées et soumises au coordinateur : l’export d’une recette dont une préférée a été déplacée produit un fichier que l’import refuse (`importBottleCategory`) ; le formulaire n’affiche pas une préférée déplacée, qui ne se retire qu’en changeant la catégorie de la ligne.
