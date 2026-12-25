---
id: C-90
title: "Ne plus perdre les autres langues à l’enregistrement d’un formulaire"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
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

## Décision du propriétaire du 23 décembre 2026

1. **Affichage.** Les autres langues enregistrées sont conservées et montrées en lecture seule.
2. **Suppression.** Le formulaire offre une action explicite pour les retirer.
3. **`null`.** `nameTranslations: null` garde son sens actuel et efface toutes les langues. Le formulaire ne l’envoie jamais sans demande explicite de l’administrateur.

`fr` et `en` fonctionnent comme avant. Une nouvelle langue reste refusée.

## Règle d’enregistrement

- Côté serveur, une modification qui envoie `{ "fr": … }` garde les autres langues enregistrées qu’elle ne cite pas. `fr` et `en` gardent leur comportement actuel, donc `en` absent de cet objet est effacé comme aujourd’hui.
- Vider les champs `fr` et `en` d’un formulaire efface ces deux langues. Ce geste ne demande pas l’effacement des autres.
- Les mêmes règles valent pour les trois champs traduits d’une unité, à savoir le nom, le pluriel et l’abréviation.
- La décision ne fixe pas la forme de la demande de retrait dans l’API. L’auteur la choisit et la consigne au Journal. Elle ne doit permettre ni d’ajouter ni de modifier une autre langue.

## Ce qu'il faut faire

1. Conserver les autres langues à la modification, pour les quatre types d’entité, avec une seule fonction partagée.
2. Montrer ces langues en lecture seule dans les quatre formulaires et offrir leur retrait explicite.
3. Ne plus envoyer `null` depuis un formulaire sans demande explicite d’effacement total.
4. Documenter la règle dans les routes et dans le guide backend.

## Critères d'acceptation

- [ ] Enregistrer un formulaire sans toucher aux traductions conserve toutes les langues enregistrées, pour les quatre types d’entité et les trois champs d’une unité.
- [ ] Une modification par l’API qui ne cite que `fr` ou `en` conserve les autres langues.
- [ ] Les formulaires montrent les autres langues en lecture seule.
- [ ] Une action explicite permet de retirer les autres langues. Elle ne change ni `fr` ni `en`.
- [ ] `null` envoyé à l’API efface toujours toutes les langues. Un formulaire ne l’envoie pas sans demande explicite, même si `fr` et `en` sont vides.
- [ ] Les formulaires et l’API n’acceptent toujours pas de nouvelle langue.
- [ ] Modifier ou effacer `fr` ou `en` fonctionne comme avant.

## Tests à ajouter ou adapter

- Routes, pour les quatre entités et les trois champs d’une unité. Couvrir une modification qui ne cite que `fr`, un champ absent, `null`, le retrait explicite et une nouvelle langue refusée.
- Formulaires, avec une langue supplémentaire. Couvrir une modification sans rapport, `fr` et `en` vidés, le retrait explicite et le corps envoyé dans chaque cas.

## Points d'attention

- Ne pas ajouter de langue aux formulaires dans cette fiche.
- Les clients de l’API qui effacent les traductions avec `null` dépendent du comportement actuel.
- Un client de l’API qui effaçait une autre langue en ne la citant pas ne l’effacera plus. L’indiquer dans une ligne « Notes de version » au Journal.
- [C-87](C-87-negative-factor-recovery.md) signale le risque de perte par le formulaire des unités. Elle garde sa propre décision.

## Journal

- 2026-12-23 — Créée pendant C-84. Questions au propriétaire : affichage des autres langues, moyen de les retirer et sens de `null`. Condition de reprise : les trois réponses consignées ici, ou un accord pour séparer la protection du serveur.
- 2026-12-23 — Le propriétaire a répondu aux trois questions. Les autres langues sont conservées et montrées en lecture seule, avec un retrait explicite. `null` garde le sens d’effacement total et le formulaire ne l’envoie jamais sans demande explicite. `fr` et `en` fonctionnent comme avant et les nouvelles langues restent refusées. La protection du serveur, qui pouvait devenir une fiche séparée, reste donc ici. La condition de reprise est remplie et le prérequis C-84 est terminé. La fiche passe à `todo` et `agent`. Aucun code n’est modifié.
