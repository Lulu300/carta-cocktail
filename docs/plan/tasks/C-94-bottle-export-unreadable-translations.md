---
id: C-94
title: "Ne plus perdre sans le dire les traductions illisibles d’une catégorie à l’export des bouteilles"
phase: C
lane: backend
criticite: basse
effort: S
status: blocked
owner: mixed
depends_on: [C-89]
touches: [backend/src/utils/bottlesExport.ts, backend/src/routes/bottles.ts, backend/src/validation/bottleImport.ts, backend/src/i18n/, frontend/src/types/generated.ts, frontend/src/components/admin/, frontend/src/pages/admin/, frontend/src/i18n/locales/admin/, docs/agents/backend.md]
sources: ["14-audit.md §BE-08"]
branch:
pr:
---

## Contexte

Constat fait pendant [C-89](C-89-bottle-import-category-languages.md), qui signale à l’import les traductions illisibles d’un fichier de bouteilles. Quand l’export les a déjà retirées, l’import ne peut plus rien signaler. [C-91](C-91-export-unreadable-translations.md) pose la question pour l’export d’une recette. Cette fiche ne traite que l’export des bouteilles.

## Problème constaté

**Reproduit par les routes**, avec des valeurs placées directement dans la base de test sur une catégorie qui a une bouteille. Export JSON, puis aperçu du même fichier.

| Colonne en base | Export | Aperçu du fichier après C-89 |
| --- | --- | --- |
| `Rhum`, qui n’est pas du JSON | 200, `null` | 200, sans traduction ni avertissement |
| `["Rhum"]` | 200, `null` | 200, sans traduction ni avertissement |
| `{"fr":42,"en":"Rum"}` | 200, valeur telle quelle | 200, `en` gardé, `fr` signalé |

- Dans les deux premiers cas, la valeur disparaît du fichier. Seul le journal du serveur le dit (`Ignoring unreadable nameTranslations`).
- Dans le troisième, rien n’est perdu à l’export et C-89 avertit à l’import. Ce cas sert de comparaison.
- **Déduit du code.** `collectCategories` passe par `parseTranslations`, qui rend `null` pour tout ce qui n’est pas un objet JSON. L’export CSV ne contient aucune traduction, lisible ou non.

Hypothèse : ces valeurs viennent d’anciens appels directs à l’API. La fréquence n’a pas été mesurée et aucune base réelle n’a été examinée.

## Révisions

Même sonde temporaire, non versionnée, sur deux sources propres :

- `8356391fbe0edeed10f75a00e8941b3129c86c43`, `develop` avant C-89. L’export est identique. L’aperçu y perd aussi `en` dans le troisième cas, sans avertissement.
- `2e5c3626e323170b8d9ec8e45132a071a0bc3656`, C-89 après relecture.

C-89 ne crée donc pas cette perte.

## Décision à soumettre au propriétaire

Quand l’export des bouteilles ne peut pas lire les traductions d’une catégorie, que doit-il faire ?

- **A. Garder l’export actuel.** Il répond 200 sans ces traductions. Rien ne le dit à l’administrateur.
- **B. Avertir et donner le fichier.** L’avertissement nomme la catégorie. La réponse est aujourd’hui le fichier seul : il faut choisir où placer l’avertissement.
- **C. Refuser l’export** en nommant les catégories. L’administrateur corrige avant d’obtenir un fichier, mais ne peut plus exporter ses autres bouteilles en attendant.

Dire aussi si la réponse doit être la même que pour les recettes (C-91). Aucune option n’est choisie ici.

Reprise après la réponse, avec `status: todo` et `owner: agent`.

## Ce qu'il faut faire

Appliquer l’option retenue à l’export JSON. Réduire `touches` à cette option.

## Critères d'acceptation

- [ ] L’export d’une catégorie aux traductions illisibles suit la réponse du propriétaire, consignée au Journal.
- [ ] Aucune traduction illisible n’est convertie en texte.
- [ ] Une catégorie aux traductions lisibles donne le même fichier qu’avant.
- [ ] L’export CSV, qui ne contient pas de traduction, ne change pas.

## Tests à ajouter ou adapter

Vérifier le contrat JSON des traductions imbriquées. Réutiliser les contrôles du convertisseur commun de C-91 s’ils sont déjà en place.

Reprendre les trois cas du tableau, avec l’aperçu du fichier obtenu. Ajouter deux catégories, dont une seule illisible. Tester les messages en français et en anglais si l’option en ajoute.

## Points d'attention

- `parseTranslations` sert à toutes les réponses. Ne pas le changer sans mesurer l’effet.
- Un fichier exporté avant cette tâche reste sans avertissement : la valeur n’y est plus.
- Ne pas écrire la valeur brute dans le fichier sans vérifier ce qu’en fait l’import.

## Journal

- 2026-12-23 — Créée pendant C-89, identifiant réservé par le coordinateur. Question au propriétaire : garder l’export actuel (A), avertir (B) ou refuser (C), et même réponse ou non que C-91. Condition de reprise : réponse consignée ici.
- 2026-12-25 — BE-08 complète les contrôles de contrat à la reprise de cette fiche. Les décisions sur l’export et les conditions de reprise ne changent pas.
