---
id: C-94
title: "Ne plus perdre sans le dire les traductions illisibles d’une catégorie à l’export des bouteilles"
phase: C
lane: backend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-89]
touches: [backend/src/utils/bottlesExport.ts, backend/src/routes/bottles.ts, backend/src/validation/bottleImport.ts, backend/src/i18n/, backend/src/utils/translations.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/services/api.ts, frontend/src/components/admin/bottles/ExportMenu.tsx, frontend/src/pages/admin/BottlesPage.tsx, frontend/src/i18n/locales/admin/, docs/agents/backend.md]
sources: ["14-audit.md §BE-08"]
branch:
pr:
---

## Contexte

Constat fait pendant [C-89](C-89-bottle-import-category-languages.md), qui signale à l’import les traductions illisibles d’un fichier de bouteilles. Quand l’export les a déjà retirées, l’import ne peut plus rien signaler. [C-91](C-91-export-unreadable-translations.md) traite l’export d’une recette. Cette fiche ne traite que l’export des bouteilles.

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

## Décision du propriétaire du 27 décembre 2026

Comme pour C-91, fournir le fichier et avertir l’administrateur dès l’export JSON. Nommer chaque catégorie concernée, que la traduction soit omise ou refusée à la réimportation. Conserver les données lisibles sans conversion silencieuse. Le CSV reste inchangé.

## Ce qu'il faut faire

1. Identifier avant la conversion les catégories exportées qui comportent des traductions illisibles. Distinguer l’omission dans le fichier du rejet d’une langue à l’import, même si C-89 permet d’importer le reste.
2. Présenter l’avertissement à l’administrateur avec la catégorie et, si possible, la langue concernée. Définir le mode de transmission à l’implémentation et vérifier le contrat JSON et les types générés.

## Critères d'acceptation

- [ ] Dans les trois cas du tableau, le fichier JSON reste disponible et l’administrateur sait dès l’export quelle catégorie est touchée et ce qui sera perdu.
- [ ] Dans le troisième cas, `en` reste lisible et `fr` n’est pas converti en texte.
- [ ] Une catégorie aux traductions lisibles donne le même résultat sans avertissement. La sélection des bouteilles et leur ordre sont préservés.
- [ ] L’export CSV, qui ne contient pas de traduction, ne change pas.

## Tests à ajouter ou adapter

Vérifier le contrat JSON des traductions imbriquées. Réutiliser les contrôles du convertisseur commun de C-91 s’ils sont déjà en place.

Reprendre les trois cas du tableau, vérifier le fichier obtenu puis son aperçu. Tester deux catégories dont une seule illisible, la sélection filtrée et le CSV. Contrôler en français et en anglais que l’avertissement ne désigne que les catégories affectées de la sélection.

## Points d'attention

- `parseTranslations` sert à toutes les réponses. Coordonner avec C-91 et mesurer les effets sur les autres routes avant de le modifier.
- Un ancien fichier ne permet pas de retrouver une valeur déjà omise.
- Ne pas recopier une valeur brute dans le diagnostic. Vérifier le comportement de la réimportation sans modifier les règles de C-89.

## Journal

- 2026-12-23 — Créée pendant C-89, identifiant réservé par le coordinateur. Question au propriétaire : garder l’export actuel (A), avertir (B) ou refuser (C), et même réponse ou non que C-91. Condition de reprise : réponse consignée ici.
- 2026-12-25 — BE-08 complète les contrôles de contrat à la reprise de cette fiche. Les décisions sur l’export et les conditions de reprise ne changent pas.
- 2026-12-27 — Le propriétaire retient la même règle que pour C-91, fichier et avertissement par catégorie, sans conversion ni changement du CSV. C-89 terminée, reprise autonome. Ajout du convertisseur partagé, des contrats et du client à `touches`, avec un périmètre d’interface limité à l’export des bouteilles.
