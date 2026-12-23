---
id: E-102
title: "Redemander un choix quand la bouteille de remplacement n’est plus utilisable"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-86]
touches: [frontend/src/components/import/recipeBottleChoices.ts, frontend/src/components/import/recipeBottleChoices.test.ts, frontend/src/components/import/ImportCocktailWizard.test.tsx]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [C-86](C-86-moved-preference-reimport.md). À l’étape des correspondances, l’administrateur peut remplacer une bouteille du fichier absente du stock par une bouteille existante de la même catégorie. C-86 redemande un choix quand la bouteille choisie pour une préférence en conflit n’est plus utilisable. Cette fiche traite les autres bouteilles.

## Problème constaté

**Observé par une sonde sur les modules de calcul.** Une recette nomme Maison, de catégorie Rum, absente du stock. L’administrateur l’a remplacée par Clairin. Le résultat est le même avec les modules de `5d976fbe`, avant C-86, et sur `120cdc88`.

| Liste des bouteilles | Choix prêt à l’envoi | Clairin dans les options | Choix manquants |
| --- | --- | --- | --- |
| Clairin déplacée dans Gin | Clairin | Non | 0 |
| Clairin supprimée | Clairin | Non | 0 |
| Liste vide, comme avant son chargement | Clairin | Non | 0 |

**Déduit du code, sans essai.**

- « Refresh matches » garde un choix fait à la main tant que la correspondance de la ligne n’a pas changé. Le déplacement de Clairin ne change pas celle de Maison, donc le choix reste.
- Suivant reste actif, car aucun choix ne manque.
- Le serveur refuse la confirmation sans rien écrire : `importBottleCategory` pour une bouteille déplacée, `importUnresolved` pour une bouteille supprimée. L’administrateur peut alors actualiser et retrouver le même refus.

**Non confirmé.** Ce que la liste affiche quand sa valeur ne figure pas dans ses options. Elle pourrait montrer une autre bouteille que celle envoyée. Aucun test de composant ni navigateur ne l’a vérifié.

## Ce qu'il faut faire

1. Reproduire dans l’assistant, avec un déplacement puis une suppression, et relever ce que la liste affiche.
2. Redemander un choix quand la liste chargée montre que la bouteille choisie a quitté la catégorie de destination ou le stock.
3. Garder le choix tant que la liste charge, s’actualise ou n’a pas pu être lue. C-86 ajoute `areBottlesKnown` pour cette distinction.
4. Ne pas remplacer le choix perdu par une proposition. Pour une bouteille absente du stock, le choix automatique est une création, et l’administrateur ne l’a pas demandée.

## Critères d'acceptation

- [ ] Après une actualisation, une bouteille de remplacement déplacée ou supprimée n’est plus envoyée et un choix est redemandé.
- [ ] Aucune création ni autre bouteille ne remplace d’office le choix perdu.
- [ ] Un choix encore valable est conservé pendant le chargement, pendant l’actualisation et après un échec de lecture des bouteilles.
- [ ] La liste n’affiche jamais une autre bouteille que celle qui sera envoyée.
- [ ] Les autres choix, les saisies et les autres recettes du lot sont conservés.
- [ ] Les préférences en conflit de C-86 gardent leur comportement.

## Tests à ajouter ou adapter

- `recipeBottleChoices.test.ts` : bouteille déplacée, supprimée, encore valable, et liste non chargée.
- `ImportCocktailWizard.test.tsx` : vrai refus du serveur puis actualisation, avec les bouteilles reçues avant et après l’aperçu. Vérifier le badge, la valeur de la liste, Suivant et le corps envoyé, en anglais et en français.
- Un contrôle dans un navigateur de ce que la liste affiche, avant et après.

## Points d'attention

- Commencer après C-86, qui modifie les mêmes modules.
- [E-86](E-86-folded-row-required-choice.md) et [E-87](E-87-wizard-step-focus.md) modifient les mêmes tests. Ne pas mener ces fiches en même temps. Si E-86 est terminée, la ligne qui redemande un choix suit sa règle d’affichage.
- Ne changer ni l’API ni les règles de C-71. Le serveur refuse déjà ces choix.

## Journal

- 2026-12-23 — Créée pendant C-86 (PR #412), identifiant attribué par le coordinateur. Aucune fiche existante ne traite ce défaut : E-86 porte sur les lignes repliées et E-87 sur le focus. Sonde temporaire, non versionnée, sans composant ni navigateur.
