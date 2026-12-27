---
id: C-87
title: "Récupérer une recette dont une unité a un facteur de conversion négatif"
phase: C
lane: backend
criticite: basse
effort: M
status: dropped
owner: agent
depends_on: [C-84]
touches: []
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

## Décision du propriétaire du 27 décembre 2026

Abandonner la récupération intégrée. L’import conserve le refus par ligne à l’aperçu et à la confirmation, sans correction automatique.

## Ce qu'il faut faire

Aucune modification de l’application. Réexaminer la récupération si un cas réel est signalé.

## Critères d'acceptation

Aucun développement à valider. Le refus et l’absence d’écriture constatés pendant C-84 restent la référence.

## Tests à ajouter ou adapter

Aucun test supplémentaire. Les vérifications de C-84 sont décrites ci-dessus.

## Points d'attention

- Remplacer le facteur par une valeur vide changerait les stocks calculés.
- Ne pas conseiller de corriger l’unité dans son formulaire sans signaler le risque de [C-90](C-90-forms-keep-other-languages.md), tant que cette fiche n’est pas réglée. Un export fait avant la correction garde les traductions d’origine.
- L’avertissement à l’export de [C-91](C-91-export-unreadable-translations.md) concerne les traductions illisibles.

## Journal

- 2026-12-23 — Créée pendant C-84. Question au propriétaire : garder le refus, prévenir à l’export ou permettre la correction dans l’assistant ? Condition de reprise : réponse consignée ici.
- 2026-12-27 — Le propriétaire retient le refus par ligne sans correction automatique. En l’absence de cas réel signalé, abandon de la récupération intégrée (`dropped`), sans périmètre applicatif. Aucune fiche ne dépend de C-87. Réexaminer si un cas réel apparaît.
