---
id: C-91
title: "Signaler les traductions illisibles d’une ancienne recette exportée"
phase: C
lane: backend
criticite: basse
effort: S
status: blocked
owner: mixed
depends_on: [C-84]
touches: [backend/src/services/cocktail/cocktailExport.ts, backend/src/validation/cocktailImport.ts, backend/src/utils/translations.ts, backend/src/i18n/, backend/src/routes/cocktails.ts, backend/src/routes/public.ts, frontend/src/utils/validationMessage.ts, frontend/src/i18n/locales/admin/]
sources: ["14-audit.md §BE-08"]
branch:
pr:
---

## Contexte

Constat fait pendant [C-84](C-84-export-legacy-values.md). Avant [C-04](C-04-zod-validation.md), rien ne vérifiait la forme des traductions envoyées à l’API.

## Problème constaté

**Reproduit par les routes**, avec des valeurs placées directement dans la base de test sur un ingrédient.

| Valeur en base | Export | Aperçu du fichier |
| --- | --- | --- |
| `{"fr": 42}`, `{"fr": null}` ou `{"fr": {…}}` | 200, valeur telle quelle | 400 `invalid_type` |
| `["Rhum"]` ou texte qui n’est pas du JSON | 200, `null` | 200, sans traduction |

- Dans le premier cas, l’export ne respecte pas son propre contrat, qui annonce des textes.
- Dans le second, la valeur disparaît du fichier. Lu dans le code : seul le journal du serveur le dit.
- **Déduit du code.** Le chemin du refus finit par `nameTranslations.fr`, que l’assistant ne sait pas nommer. Il afficherait seulement « Erreur de validation », sans ligne. Non essayé dans l’assistant.

Hypothèse : ces valeurs ne viennent que d’anciens appels directs à l’API. Aucune base réelle n’a été examinée.

## Révisions

- Sonde temporaire par les routes : `640c4cd683394edffb54fb90937e68289dc7fa54` avec des modifications locales, pas un commit propre. Ces modifications ont été enregistrées ensuite. Le code sondé est donc, par déduction, celui de `6ec0555d4b34fc84ddfb6feb455eeb9cc423a2be`.
- L’export est identique dans `110af1df1dcd02dfbb7ca6aea872215f298a7b27` : comparaison du code. Le refus de l’aperçu n’a pas été mesuré sur cette base.
- `develop` (`0b31d8898e2bd6bf3ef76604630f9104c96391c9`) n’a pas été mesuré. La présence du défaut y est déduite, car [D-72](D-72-closing-front-matter-delimiter.md) ne touche pas ces fichiers.

## Ce qui ne demande pas de décision

Nommer la ligne refusée à l’aperçu suit le principe de C-84 : un refus dit quelle ligne corriger. Aucune valeur n’est convertie ni écrite.

## Décision à soumettre au propriétaire

Que doit faire **l’export** quand une traduction illisible serait omise du fichier, ou écrite sous une forme que l’import refuse ?

- **A. Garder l’export actuel.** Il répond 200. L’administrateur découvre le refus à l’import, et rien ne lui dit qu’une valeur a été omise.
- **B. Avertir et donner le fichier.** L’avertissement nomme la ligne. Le contrat de l’export doit changer, car la réponse est aujourd’hui le fichier seul.
- **C. Refuser l’export** en nommant les lignes, comme le 409 de [C-73](C-73-orphan-recipe-roundtrip.md). L’administrateur corrige avant d’obtenir un fichier.

La réponse peut différer entre une valeur omise et une valeur refusée à l’import. [C-87](C-87-negative-factor-recovery.md) pose la même question pour un facteur négatif. Aucune option n’est choisie ici.

Reprise après la réponse, avec `status: todo` et `owner: agent`.

## Ce qu'il faut faire

1. Nommer à l’aperçu la ligne et le champ d’une traduction illisible.
2. Appliquer à l’export l’option retenue. Réduire `touches` à cette option.

## Critères d'acceptation

- [ ] Au refus de l’aperçu, l’administrateur sait quelle ligne et quel nom sont en cause.
- [ ] L’export d’une valeur illisible suit la réponse du propriétaire, consignée au Journal.
- [ ] Aucune traduction illisible n’est convertie.
- [ ] Une recette dont les traductions sont des textes garde le même résultat.

## Tests à ajouter ou adapter

Pour le convertisseur commun, vérifier le contrat de réponse avec relations imbriquées et deux lectures successives d’une même valeur illisible. Le diagnostic doit éviter de recopier la valeur brute et de se répéter à chaque lecture.

Reprendre les cas du tableau pour une unité, une catégorie et un ingrédient. Vérifier le message dans l’assistant en français et en anglais.

## Points d'attention

- Ne pas convertir un nombre en texte.
- `parseTranslations` sert à toutes les réponses. Mesurer l’effet d’un changement avant de le modifier.
- L’import de bouteilles relève de [C-89](C-89-bottle-import-category-languages.md).

## Journal

- 2026-12-23 — Créée pendant C-84 à partir d’une sonde par les routes. Question au propriétaire : quand une traduction illisible serait omise ou refusée à l’import, l’export doit-il rester tel quel (A), avertir (B) ou refuser (C) ? Condition de reprise : réponse consignée ici.
- 2026-12-25 — BE-08 complète la vérification des traductions à la reprise de cette fiche. L’arbitrage sur l’export reste ouvert, sans modification de sa condition de reprise.
