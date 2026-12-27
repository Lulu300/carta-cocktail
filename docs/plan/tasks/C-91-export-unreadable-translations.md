---
id: C-91
title: "Signaler les traductions illisibles d’une ancienne recette exportée"
phase: C
lane: backend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-84]
touches: [backend/src/services/cocktail/cocktailExport.ts, backend/src/validation/cocktailImport.ts, backend/src/utils/translations.ts, backend/src/i18n/, backend/src/routes/cocktails.ts, backend/src/routes/public.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/services/api.ts, frontend/src/services/exportZip.ts, frontend/src/components/ui/ExportCocktailButton.tsx, frontend/src/pages/admin/CocktailsPage.tsx, frontend/src/utils/validationMessage.ts, frontend/src/i18n/locales/admin/]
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

## Décision du propriétaire du 27 décembre 2026

Fournir le fichier et avertir l’administrateur dès l’export, comme pour les catégories de [C-94](C-94-bottle-export-unreadable-translations.md). Distinguer une traduction omise d’une traduction que l’import refusera. Préserver les données lisibles sans convertir les valeurs illisibles.

## Ce qu'il faut faire

1. Repérer les traductions concernées avant que le convertisseur ne les écarte. Pour chaque recette, indiquer à l’administrateur les lignes, champs et langues concernés lorsqu’ils sont identifiables. Couvrir l’export individuel et les lots ZIP.
2. À l’aperçu, préciser la ligne et le champ pour chaque erreur de traduction encore présente dans le fichier, y compris dans un nom imbriqué.
3. Vérifier le contrat des routes et des types générés. Définir lors de l’implémentation comment transmettre les avertissements tout en gardant le fichier téléchargeable.

## Critères d'acceptation

- [ ] Dans les deux cas du tableau, l’administrateur obtient le fichier et voit un avertissement qui localise le problème et en précise la conséquence.
- [ ] L’aperçu refusé indique la ligne et le champ à corriger. Une valeur déjà omise ne peut être diagnostiquée qu’à l’export.
- [ ] Les langues lisibles d’un même nom sont préservées, sans conversion des autres valeurs. Une recette entièrement lisible garde le même résultat sans avertissement.

## Tests à ajouter ou adapter

Reprendre le tableau pour une unité, une catégorie et un ingrédient, avec plusieurs lignes fautives et une langue lisible à côté d’une langue invalide. Vérifier le fichier, les avertissements en français et en anglais, puis les erreurs de l’assistant à l’aperçu. Tester l’export individuel et un lot dont une seule recette est concernée.

Pour le convertisseur commun, vérifier le contrat de réponse avec relations imbriquées et deux lectures successives d’une même valeur illisible. Le diagnostic doit éviter de recopier la valeur brute et de se répéter à chaque lecture.

## Points d'attention

- Ne pas convertir un nombre en texte. Conserver les restrictions de visibilité de chaque route, y compris depuis la fiche publique.
- `parseTranslations` sert à toutes les réponses. Mesurer l’effet d’un changement avant de le modifier et coordonner le travail avec C-94.
- L’import de bouteilles relève de [C-89](C-89-bottle-import-category-languages.md).

## Journal

- 2026-12-23 — Créée pendant C-84 à partir d’une sonde par les routes. Question au propriétaire : quand une traduction illisible serait omise ou refusée à l’import, l’export doit-il rester tel quel (A), avertir (B) ou refuser (C) ? Condition de reprise : réponse consignée ici.
- 2026-12-25 — BE-08 complète la vérification des traductions à la reprise de cette fiche. L’arbitrage sur l’export reste ouvert, sans modification de sa condition de reprise.
- 2026-12-27 — Le propriétaire retient le fichier avec avertissement pour les traductions omises ou refusées à la réimportation. Préciser aussi les erreurs à l’aperçu. C-84 terminée, reprise autonome. Ajout des contrats, du client et des commandes d’export individuel et ZIP à `touches` pour faire parvenir le diagnostic à l’administrateur.
