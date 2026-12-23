---
id: C-88
title: "Importer deux ingrédients dont les noms ne diffèrent que par la casse"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [C-84]
touches: [backend/src/services/cocktail/importReferences.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/routes/cocktails.ts, backend/src/validation/cocktailImport.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/components/import/, backend/src/i18n/, frontend/src/i18n/locales/admin/, backend/src/mcp/__snapshots__/tools.json]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [C-84](C-84-export-legacy-values.md). Deux ingrédients peuvent s’appeler `Lime` et `lime` : seul le nom exact est unique, règle confirmée par [C-19](C-19-imports-case-insensitive-names.md).

## Problème constaté

**Reproduit par les routes.** Une recette utilise 1 `Lime` et 2 `lime`.

1. L’export donne les deux noms.
2. L’aperçu du fichier ne propose qu’un ingrédient, `lime`, reconnu.
3. La confirmation répond 201. La recette importée contient 1 `lime` et 2 `lime`. `Lime` est perdu sans message.

**Déduit du code.** Cause : `collectImportReferences` range les ingrédients par nom en minuscules, donc le dernier remplace le premier. Les choix envoyés à la confirmation utilisent la même clé, dans l’API et dans l’assistant. Le parcours n’a pas été essayé dans l’interface.

C-84 augmente l’exposition : un fichier avec d’autres langues était refusé et peut maintenant atteindre cette perte. La fréquence n’a pas été mesurée.

**Non essayé.** Deux unités `CL` et `Cl` d’une base antérieure à C-07 passent par le même regroupement. Le facteur de conversion pourrait alors changer.

**Catégories, lu dans le code, non essayé.** `importCategoryCollision` ne refuse le fichier que si les graphies trouvent deux enregistrements existants différents. Sur une base vide, `Rum` et `RUM` n’en trouvent aucun. Elles sont réunies en une seule catégorie, sans refus ni message. [C-07](C-07-schema-integrity.md) interdit deux catégories qui ne diffèrent que par la casse, donc la réunion peut être voulue. Son silence reste à examiner.

## Révisions

- Sonde temporaire par les routes : `640c4cd683394edffb54fb90937e68289dc7fa54` avec des modifications locales, pas un commit propre. Ces modifications ont été enregistrées ensuite. Le code sondé est donc, par déduction, celui de `6ec0555d4b34fc84ddfb6feb455eeb9cc423a2be`.
- Le regroupement est identique dans `110af1df1dcd02dfbb7ca6aea872215f298a7b27` : comparaison du code, pas une mesure.
- `develop` (`0b31d8898e2bd6bf3ef76604630f9104c96391c9`) n’a pas été mesuré. La présence du défaut y est déduite, car [D-72](D-72-closing-front-matter-delimiter.md) ne touche pas ces fichiers.

## Ce qu'il faut faire

1. Garder une référence et un choix par graphie quand deux ingrédients du fichier ne diffèrent que par la casse.
2. Garder les clés actuelles pour les fichiers sans collision, afin que les clients existants fonctionnent.
3. Essayer le cas des unités. Le corriger ici ou refuser le fichier en nommant les lignes.
4. Essayer `Rum` et `RUM` sur une base vide et fixer le résultat par un test. Si la réunion change une donnée, la signaler à l’aperçu.

## Critères d'acceptation

- [ ] Une recette qui utilise `Lime` et `lime` est importée avec ses deux ingrédients, existants ou à créer.
- [ ] Un client qui n’envoie qu’un choix pour deux graphies reçoit un refus explicite et rien n’est écrit.
- [ ] Aucune collision d’unités ou de catégories ne change une donnée sans message.
- [ ] Un fichier sans collision garde le même aperçu et la même confirmation.

## Tests à ajouter ou adapter

Tester l’aller-retour par les routes, puis l’assistant avec les deux lignes. Ajouter la collision d’unités et celle de catégories, sur une base vide puis avec deux enregistrements existants. Vérifier les messages en français et en anglais.

## Points d'attention

- Ne pas rendre les noms d’ingrédients uniques à la casse près.
- [C-65](C-65-names-unicode-normalization.md) décrit une limite voisine sur les formes Unicode. Elle ne couvre pas la casse.
- Coordonner avec [C-86](C-86-moved-preference-reimport.md), qui touche les mêmes fichiers.

## Journal

- 2026-12-23 — Créée pendant C-84 à partir d’une sonde par les routes. L’assistant a été lu, pas essayé.
