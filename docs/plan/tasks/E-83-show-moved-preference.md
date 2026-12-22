---
id: E-83
title: "Montrer dans le formulaire une bouteille préférée qui a changé de catégorie"
phase: E
lane: frontend
criticite: basse
effort: M
status: todo
owner: agent
depends_on: [C-75]
touches: [frontend/src/components/admin/cocktails/IngredientRowFields.tsx, frontend/src/pages/admin/CocktailFormPage.test.tsx, frontend/src/services/api.ts, frontend/src/utils/refusalDetails.ts, frontend/src/i18n/locales/admin/]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [C-75](C-75-reclassified-preferred-bottle.md). Une préférée déplacée garde son lien avec la ligne, ne satisfait plus la préférence et compte de nouveau si elle revient. Le formulaire garde déjà visible une préférée vide, pour qu’on puisse la décocher.

## Problème constaté

### Préférée déplacée avant l’ouverture du formulaire

Reproduit par un test du formulaire dans jsdom, avec une API simulée. Le code du frontend est identique sur `319d2030` et sur la tête de C-75 (`ce4a6144`). La ligne de catégorie Rum préfère Diplomatico, qui appartient maintenant à Whisky.

- Le nom Diplomatico n’apparaît nulle part dans la page. L’alerte « Aucune bouteille préférée disponible » s’affiche alors qu’aucune case n’est cochée. Si la catégorie n’a plus de bouteille, la ligne indique seulement qu’elle est vide.
- Aucune case ne permet de retirer la préférence. Changer la catégorie ou la source puis revenir à la valeur d’origine envoie une liste vide, donc sans les autres préférées de la ligne.

Une modification du nom renvoie la préférence déplacée. Cocher une autre bouteille envoie les deux. L’API de C-75 accepte ces envois et conserve le lien. Il n’y a donc pas de perte de données.

### Bouteille déplacée pendant l’édition

Scénario signalé par la relecture de C-75. L’administrateur coche une bouteille, puis la déplace dans un autre onglet avant d’enregistrer.

- Reproduit dans jsdom avec une API simulée : après le déplacement, le formulaire envoie toujours la bouteille cochée. Le 400 `preferredBottleCategory` de C-75, simulé lui aussi, affiche le message général en français comme en anglais. Ni la ligne ni la bouteille ne sont nommées. Un second enregistrement envoie la même liste.
- Si les listes ne sont pas rechargées, la case reste cochée comme si la bouteille était encore dans la catégorie. Si elles le sont, la case disparaît alors que l’identifiant est toujours envoyé. L’application ne les recharge pas au retour sur l’onglet (`refetchOnWindowFocus: false`).
- Le refus par l’API est vérifié séparément par les tests de route de C-75. Avant C-75, l’API acceptait cet envoi.
- Non vérifié : le parcours réel entre deux onglets d’un navigateur.

Les `details` du refus portent `line`, `categoryId` et `bottleId`. `refusalDetails` ne reconnaît pas cette forme.

## Ce qu'il faut faire

1. Lister aussi les bouteilles cochées de la ligne qui ne sont pas dans sa catégorie, avec une mention de leur catégorie actuelle. Réutiliser la règle des préférées vides. Le cas vaut pour une préférence enregistrée comme pour une case cochée pendant l’édition.
2. Lire les `details` du 400 `preferredBottleCategory` dans `refusalDetails` pour nommer la ligne fautive. Ne pas les confondre avec ceux de `unknownReference`, qui annoncent un élément supprimé.
3. Traduire les textes en français et en anglais.

## Critères d'acceptation

- [ ] Une préférée déplacée est visible sur sa ligne, avec sa catégorie actuelle, que la catégorie de la ligne contienne ou non d’autres bouteilles.
- [ ] La décocher puis enregistrer retire cette seule préférence.
- [ ] Une modification sans rapport envoie toujours la préférence déplacée.
- [ ] Une bouteille d’une autre catégorie qui n’est pas cochée n’est jamais proposée.
- [ ] Après le refus d’une bouteille déplacée pendant l’édition, le message nomme la ligne fautive en français et en anglais. La bouteille reste visible et peut être décochée.
- [ ] Ce refus n’efface ni les autres préférées ni les autres saisies du formulaire.

## Tests à ajouter ou adapter

Compléter `CocktailFormPage.test.tsx` avec et sans autre bouteille dans la catégorie, plusieurs préférées dont une déplacée, une préférée déplacée et vide, et le retour dans la catégorie. Vérifier les corps envoyés et le nom accessible de la case. Ajouter le déplacement pendant l’édition, le refus dans les deux langues, avec et sans rechargement des listes, puis un enregistrement réussi après avoir décoché la bouteille. Compléter les tests de `refusalDetails` avec cette forme de `details`, une ligne autre que la première et plusieurs lignes fautives.

## Points d'attention

- Ne retirer aucune préférence automatiquement, ni au chargement ni à l’enregistrement.
- Ne pas changer l’API ni les règles de C-08 et C-75. Une préférence retirée puis enregistrée ne peut pas être remise tant que la bouteille est dans une autre catégorie.
- Le comportement n’a pas été vérifié dans un navigateur.

## Journal

- 2026-12-22 — Créée pendant C-75 à partir d’essais du formulaire dans jsdom et de l’API sur une base de test.
