---
id: C-112
title: "Borner les erreurs renvoyées par la confirmation d’import de bouteilles"
phase: C
lane: backend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-105]
touches: [backend/src/routes/bottles.ts, backend/src/routes/bottles.test.ts, docs/plan/tasks/C-119-recipe-import-confirm-diagnostics.md]
sources: []
branch: fix/C-112-import-confirm-bounded-diagnostics
pr: 451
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

- [x] Une confirmation dont de nombreux choix sont invalides reçoit un 400 traduit en français et en anglais, avec un nombre d’erreurs borné, jamais un 500.
- [x] Après ce refus, bouteilles et catégories sont inchangées.
- [x] Une requête avec moins d’erreurs que la borne les reçoit toutes, sous la même forme qu’avant.
- [x] Un import valide donne le même résultat qu’avant, y compris au plafond de lignes avec un choix pour chacune.
- [x] Les dépassements des limites existantes gardent leur réponse.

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

### 2026-12-27 · Relecture locale

La confirmation des bouteilles utilise `maxIssues: 20`, comme l’export de la sélection. La validation porte sur le corps entier avant l’appel au service. Même après 20 choix valides, une seule erreur suffit à refuser l’import.

Sur SQLite de test, les mêmes cas synthétiques donnent 19, 20 et 21 détails sur la base de C-111 (`b26bffa4`), puis 19, 20 et 20 sur `4e5cc105`. Les choix de bouteilles et de catégories reçoivent un 400 traduit en français et en anglais. Les erreurs de lignes et de choix partagent la borne et gardent leur ordre et leurs champs. Après chaque refus, les bouteilles et les catégories sont identiques à celles d’avant la demande.

Avant et après, les 2 000 lignes sans catégorie dans le fichier, chacune avec son choix, donnent un 201 et 2 000 bouteilles dans la catégorie choisie. Les tests ciblés couvrent aussi les limites de lignes, de bouteilles, de quantité par ligne et de taille du corps JSON.

Seule extension de `touches`, la fiche [C-119](C-119-recipe-import-confirm-diagnostics.md) consigne la configuration lue pour les recettes. Aucun essai spécifique ni changement de cette route.

### 2026-12-27 · Intégration et [PR #451](https://github.com/Lulu300/carta-cocktail/pull/451)

Après la relecture intermédiaire favorable, fusion de `develop` (`a88b04c5`) sans conflit. Les quatre fichiers relus sont inchangés. Les onze tests témoins passent sur `77e946a9`. La limite de 2 000 lignes est contrôlée par le schéma. À 5 Mio exactement, le corps de test est lu puis refusé en 400 pour son contenu invalide. Un octet de plus donne un 413.

Sur ce commit propre, les 24 commandes de la validation ciblée réussissent sous Node 26.15.0, dont les 3 088 tests backend, les deux passages Smoke et les 82 tests Playwright. Sur 600 requêtes par lancement, il en reste 240 pour Chromium principal, 412 pour les menus, 257 pour le menu public et 256 sur mobile. La requête sans réponse du menu public est comptée. Aucun 429. La PR regroupe les preuves de validation complète et le bilan de CI du dernier commit.
