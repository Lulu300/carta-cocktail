---
id: C-87
title: "Récupérer une recette dont une unité a un facteur de conversion négatif"
phase: C
lane: backend
criticite: basse
effort: M
status: blocked
owner: mixed
depends_on: [C-84]
touches: [backend/src/validation/cocktailImport.ts, backend/src/services/cocktail/, backend/src/i18n/, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/components/import/, frontend/src/i18n/locales/admin/]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [C-84](C-84-export-legacy-values.md). Une unité enregistrée avant les contrôles actuels peut avoir un facteur négatif. C-84 garde le refus à la ligne et n’écrit rien.

## Problème constaté

**Reproduit par les routes**, avec les tests de C-84. L’export répond 200 et donne le facteur tel quel. L’aperçu et la confirmation du fichier répondent 400 en nommant chaque ligne. Le refus demeure si une unité valide de même abréviation existe déjà.

**Vérifié dans l’assistant avec une API simulée** (jsdom, pas un navigateur). Le refus de l’aperçu affiche « Ligne 1 » et « Ligne 3 », puis « Row 1 » et « Row 3 ». L’affichage au refus de la confirmation est déduit du code.

L’administrateur peut corriger l’unité d’origine puis exporter de nouveau. **Cette correction peut elle-même perdre des données.** D’après le code, le formulaire de l’unité n’envoie que `fr` et `en`. Les autres langues de l’unité seraient donc effacées, puis absentes du nouvel export ([C-90](C-90-forms-keep-other-languages.md)). L’effacement est reproduit par les routes, pas dans l’interface. Une modification par l’API qui n’envoie pas les traductions les garde.

Sans accès à cette instance, l’administrateur doit modifier le JSON à la main.

Hypothèse : le cas est rare. Aucune base réelle n’a été examinée.

## Révisions

- Tests des routes et de l’assistant : `6ec0555d4b34fc84ddfb6feb455eeb9cc423a2be`, commit propre.
- Refus déjà présent avant C-84 : mesuré avec les tests ajoutés sur le code de `110af1df1dcd02dfbb7ca6aea872215f298a7b27`.
- `develop` (`0b31d8898e2bd6bf3ef76604630f9104c96391c9`) n’a pas été mesuré.

## Décision à soumettre au propriétaire

Faut-il offrir une récupération dans l’application ?

- **A. Garder le refus actuel.** Rien à faire, la fiche est abandonnée.
- **B. Prévenir à l’export**, comme [C-73](C-73-orphan-recipe-roundtrip.md). Un 409 nomme les lignes. Les anciens fichiers restent refusés.
- **C. Corriger dans l’assistant**, comme [C-72](C-72-import-quantity.md). L’aperçu liste les lignes, l’administrateur saisit un facteur ou choisit une unité existante.

Avis de l’auteur, à confirmer : A tant qu’aucun cas réel n’est signalé, sinon C, seule option qui récupère un ancien fichier.

Reprise après la réponse, avec `status: todo` et `owner: agent`, ou `dropped` pour A.

## Ce qu'il faut faire

Appliquer l’option retenue. Réduire alors `touches` et les critères à cette option.

## Critères d'acceptation

- [ ] L’administrateur sait quelle ligne corriger et comment, selon l’option retenue.
- [ ] Aucun facteur négatif n’est écrit et aucun n’est corrigé sans choix explicite.

## Tests à ajouter ou adapter

Adapter les tests de routes de C-84 et ceux de l’assistant, avec plusieurs lignes fautives.

## Points d'attention

- Le formulaire des unités garde ses limites.
- Ne pas conseiller de corriger l’unité dans son formulaire sans signaler le risque de [C-90](C-90-forms-keep-other-languages.md), tant que cette fiche n’est pas réglée. Un export fait avant la correction garde les traductions d’origine.
- Remplacer le facteur par une valeur vide changerait les stocks calculés : ne pas le faire sans le dire.
- [C-91](C-91-export-unreadable-translations.md) pose la même question d’export pour les traductions. Une seule réponse peut couvrir les deux fiches.
- Coordonner avec [C-86](C-86-moved-preference-reimport.md), qui prévoit aussi un choix à l’aperçu.

## Journal

- 2026-12-23 — Créée pendant C-84. Question au propriétaire : garder le refus, prévenir à l’export ou permettre la correction dans l’assistant ? Condition de reprise : réponse consignée ici.
