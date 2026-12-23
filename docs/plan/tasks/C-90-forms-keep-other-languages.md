---
id: C-90
title: "Ne plus perdre les autres langues à l’enregistrement d’un formulaire"
phase: C
lane: backend
criticite: moyenne
effort: M
status: blocked
owner: mixed
depends_on: [C-84]
touches: [backend/src/routes/units.ts, backend/src/routes/categories.ts, backend/src/routes/ingredients.ts, backend/src/routes/categoryTypes.ts, backend/src/utils/storedNames.ts, frontend/src/utils/translations.ts, frontend/src/components/admin/, frontend/src/pages/admin/, frontend/src/i18n/locales/admin/, docs/agents/backend.md]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [C-84](C-84-export-legacy-values.md). Des lignes anciennes peuvent porter des noms dans une autre langue que `fr` ou `en`.

## Problème constaté

- **Reproduit par les routes.** La base contient `fr` et `de`. Une modification qui envoie seulement `fr`, inchangé, efface `de`. La réponse est 200, sans avertissement. Même résultat pour une unité (nom, pluriel et abréviation), une catégorie, un ingrédient et un type de catégorie. Sans le champ, rien ne change.
- **Déduit du code.** `toTranslationForm` ne garde que `fr` et `en`, et `buildNameTranslations` renvoie ces deux langues à chaque enregistrement. Corriger une icône ou un facteur suffirait donc à perdre les autres langues. Le parcours n’a pas été essayé dans l’interface.
- **Exposition accrue par C-84.** L’import d’une recette peut maintenant enregistrer ces langues. La fréquence n’a pas été mesurée.

## Révisions

- Sonde temporaire par les routes : `640c4cd683394edffb54fb90937e68289dc7fa54` avec des modifications locales, pas un commit propre. Ces modifications ont été enregistrées ensuite. Le code sondé est donc, par déduction, celui de `6ec0555d4b34fc84ddfb6feb455eeb9cc423a2be`.
- Les quatre routes et la fonction des formulaires sont identiques dans `110af1df1dcd02dfbb7ca6aea872215f298a7b27` : comparaison du code, pas une mesure.
- `develop` (`0b31d8898e2bd6bf3ef76604630f9104c96391c9`) n’a pas été mesuré. La présence du défaut y est déduite, car [D-72](D-72-closing-front-matter-delimiter.md) ne touche pas ces fichiers.

## Ce qui peut être protégé indépendamment

Côté serveur, une modification qui envoie `{ "fr": … }` peut garder les langues enregistrées qu’elle ne cite pas et que les formulaires ne proposent pas. Cela ne demande aucun changement d’écran. `fr` et `en` gardent leur comportement actuel.

Cette protection seule a un effet visible : l’administrateur ne pourrait plus retirer une autre langue, sauf avec `null`, dont le sens reste à fixer. L’écriture dépend donc de la décision ci-dessous. La fiche reste bloquée.

## Décision à soumettre au propriétaire

1. **Affichage.** Montrer les autres langues en lecture seule, signaler seulement leur présence, ou ne rien montrer ?
2. **Suppression.** Offrir une action explicite pour les retirer, avertir avant de les effacer, ou ne pas permettre leur retrait dans l’interface ?
3. **`null`.** `nameTranslations: null` efface aujourd’hui toutes les langues. Garder ce sens, ou n’effacer que `fr` et `en` ?

Avis de l’auteur, à confirmer : lecture seule, retrait explicite et sens actuel de `null`, à condition que le formulaire ne l’envoie jamais sans action de l’administrateur.

Reprise après les trois réponses, avec `status: todo` et `owner: agent`. Si le propriétaire accepte la protection du serveur avant de décider du reste, en faire une fiche séparée.

## Ce qu'il faut faire

Appliquer les réponses aux quatre types d’entité, avec une seule fonction partagée. Documenter la règle dans les routes.

## Critères d'acceptation

- [ ] Enregistrer un formulaire sans toucher aux traductions ne supprime aucune langue sans le dire.
- [ ] Les formulaires et l’API n’acceptent toujours pas de nouvelle langue.
- [ ] Modifier ou effacer `fr` ou `en` fonctionne comme avant.

## Tests à ajouter ou adapter

Tests de routes pour les quatre entités et les trois champs d’une unité. Tests des formulaires avec une langue supplémentaire et une modification sans rapport.

## Points d'attention

- Ne pas ajouter de langue aux formulaires dans cette fiche.
- Les clients de l’API qui effacent les traductions avec `null` dépendent du comportement actuel.

## Journal

- 2026-12-23 — Créée pendant C-84. Questions au propriétaire : affichage des autres langues, moyen de les retirer et sens de `null`. Condition de reprise : les trois réponses consignées ici, ou un accord pour séparer la protection du serveur.
