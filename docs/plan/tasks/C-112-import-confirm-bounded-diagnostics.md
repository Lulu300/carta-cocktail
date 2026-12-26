---
id: C-112
title: "Borner les erreurs renvoyées par la confirmation d’import de bouteilles"
phase: C
lane: backend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-105]
touches: [backend/src/routes/bottles.ts, backend/src/routes/bottles.test.ts]
sources: []
branch:
pr:
---

## Contexte

`POST /api/bottles/import/confirm` reçoit les lignes de l’aperçu et les choix de l’administrateur (`resolutions`). `validate()` contrôle le tout avant d’appeler le service qui écrit. Une requête invalide reçoit un 400 dont `details` cite chaque erreur. L’écran affiche la première qu’il sait nommer ([E-23](E-23-validation-error-details.md)).

[C-10](C-10-bottles-import-robust.md) a fixé les limites de l’import. [C-105](C-105-filtered-bottle-export.md) a ajouté à `validate()` l’option `maxIssues`, qui borne la liste d’erreurs d’une route et n’accepte qu’un entier strictement positif.

## Problème constaté

Observation du 2026-12-26, pendant C-105, sur données synthétiques et avec un compte authentifié. Le défaut existait avant C-105.

Le nombre de lignes est plafonné, un dépassement donne un 400 court. Les choix envoyés avec elles ne limitent pas le nombre d’erreurs décrites. Une requête très invalide peut donc recevoir une réponse bien plus lourde qu’elle, ou une erreur 500 au lieu du 400 attendu.

## Ce qu'il faut faire

- Borner les erreurs décrites par cette route, en réutilisant `maxIssues`.
- Répondre 400 à toute requête invalide qui tient dans la limite de taille de la route, avec le message traduit et les premières erreurs localisées par `path`.
- Garder la validation avant le service, pour ne rien écrire en cas de refus.
- Conserver les plafonds de lignes, de bouteilles et de taille, ainsi que la forme de `details`.

Aucun nouveau plafond métier. Le nombre de choix acceptés et la quantité par ligne ([C-111](C-111-import-row-quantity-cap.md)) ne changent pas ici.

## Critères d'acceptation

- [ ] Une confirmation dont de nombreux choix sont invalides reçoit un 400 traduit en français et en anglais, avec un nombre d’erreurs borné, jamais un 500.
- [ ] Après ce refus, bouteilles et catégories sont inchangées.
- [ ] Une requête avec moins d’erreurs que la borne les reçoit toutes, sous la même forme qu’avant.
- [ ] Un import valide donne le même résultat qu’avant, y compris au plafond de lignes avec un choix pour chacune.
- [ ] Les dépassements des limites existantes gardent leur réponse.

## Tests à ajouter ou adapter

Dans [bottles.test.ts](../../../backend/src/routes/bottles.test.ts) :

- choix de bouteilles invalides, puis choix de catégories invalides, juste sous et juste au-dessus de la borne, avec comparaison du stock avant et après ;
- lignes et choix invalides dans la même requête ;
- import valide au plafond de lignes, avec tous ses choix.

Quelques dizaines d’erreurs suffisent à vérifier la borne. Ne pas ajouter d’essai de charge à la suite.

## Points d'attention

- La borne s’applique aux erreurs décrites, pas à la décision de refuser. Une requête invalide reste toujours refusée.
- L’écran lit les premières erreurs de `details`. Garder leur ordre.
- La confirmation d’import de recettes utilise aussi `validate()` sans borne. Elle n’a pas été essayée. La vérifier à la lecture et ouvrir une fiche distincte si elle est concernée.
- Ne pas décrire dans la fiche, la PR ou les notes de version comment provoquer une surcharge.

## Journal

- 2026-12-26 — Fiche issue de [C-105](C-105-filtered-bottle-export.md), sur la seule observation faite alors. Aucune décision produit n’est attendue. Le travail commence quand C-105, qui apporte `maxIssues`, est intégrée. Aucun code n’est modifié pour ce point dans C-105.
