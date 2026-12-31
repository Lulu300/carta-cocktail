---
id: E-153
title: "Permettre de retirer une préférence refusée que le formulaire ne montre plus"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: blocked
owner: mixed
depends_on: [E-142]
touches: [frontend/src/components/admin/cocktails/CocktailEditor.tsx, frontend/src/components/admin/cocktails/IngredientsFields.tsx, frontend/src/components/admin/cocktails/IngredientRowFields.tsx, frontend/src/components/admin/cocktails/cocktailFormSchema.ts, frontend/src/components/admin/cocktails/cocktailFormSchema.test.ts, frontend/src/pages/admin/CocktailFormPage.test.tsx, frontend/src/queries/cocktails.deletion.test.tsx, frontend/src/i18n/locales/admin/fr.json, frontend/src/i18n/locales/admin/en.json]
sources: []
branch:
pr:
---

## Contexte

[E-142](E-142-reselect-deleted-bottle.md) retire une préférence du brouillon quand le DELETE ordinaire réussit dans ce client et dans la même session. Une bouteille supprimée autrement peut rester dans le brouillon, par exemple depuis un autre onglet. L’API refuse alors l’enregistrement en 400. La réponse contient un message traduit (`errors.unknownReference`) et `details: [{ line, field, id }]` et `field` égal à `preferredBottleIds`.

[C-38](C-38-cocktail-reference-errors-ui.md) nomme déjà la ligne et le champ dans la notification. Elle n’utilise pas `id` et ne prévoit pas comment retirer la préférence.

## Problème constaté

Les [cases](../../../frontend/src/components/admin/cocktails/IngredientRowFields.tsx) viennent du stock reçu, la valeur envoyée vient du brouillon. Quand le stock relu ne contient plus la bouteille, sa case disparaît mais son identifiant reste envoyé. Le message demande de choisir un autre élément, sans case à décocher.

### Observations dans l’éditeur

Les comparaisons privées ont employé jsdom, MSW, le vrai formulaire et des jetons synthétiques. Le DELETE ordinaire de la 7 est parti en session A. B est la nouvelle session après remplacement du jeton stocké avant le retour du 200. Les 400 de ces essais sont simulés. Le renommage seul après changement de session relève d’E-142. Ici, l’administrateur a aussi coché la 9.

| Révision | Constat avec la 9 ajoutée |
|---|---|
| Base `f1edcd6ab6be6e1afaeacbcfa484c07ab27d94b8` | En A comme en B, la relecture masque la 7. Deux clics envoient chacun `[7, 8, 9]` et reçoivent un 400. Aucune coupure réseau nécessaire. |
| `45fa1bb524245b22e879fca8daceab5c2fb16d21`, même code frontend que `b31fb4cf23a5d7002bb9fc3c27a839b4127bd8c0` | En A, il reste `[8, 9]` avec avis. En B, sans relecture, la 7 reste visible. Deux clics envoient `[7, 8, 9]` et empilent deux erreurs. Décocher la 7 à la main permet d’envoyer `[8, 9]`. |
| Même révision, en B, après relecture | Un appel direct du test au stock masque la 7 sans corriger le PUT. Une autre sonde a attendu la péremption des deux lectures puis simulé les événements réseau `offline` et `online`. Les deux ordres de réception du détail et du stock aboutissent au même blocage sur les deux versions. Ce retour du réseau n’ouvre aucune nouvelle session. |

Aucun essai avec un navigateur ni un second onglet réel. E-153 commence au refus de l’enregistrement.

### Observations sur le serveur

La sonde utilise Express et SQLite sur la base `f1edcd6a`, dont l’arbre backend est identique à celui de `b31fb4cf`. Après suppression de la 7, un PUT de la recette 42 avec `[7, 8, 9]` a reçu un 400 et une entrée `{ line: 0, field: "preferredBottleIds", id: 7 }`. Le témoin avec `[8, 9]` a reçu un 200. Pour une préférence, `id` est le numéro de la bouteille, distinct du numéro du lien. `line` est la position de la ligne dans le corps soumis, à partir de zéro.

Un deuxième refus a signalé quatre références sur deux lignes. La bouteille 7 apparaît sur les deux lignes, la bouteille 99901 et l’unité 99902 sur la seconde. La recette relue par GET et les données de la recette dans SQLite sont restées identiques avant et après chacun des deux refus. Une première attente erronée sur la réponse du DELETE avait arrêté la sonde avant tout PUT. Ces essais de [validation serveur](../../../backend/src/services/cocktail/cocktailService.ts) ne couvrent ni les sessions, ni la création, ni le navigateur.

### Déductions à vérifier

- Une suppression dans un autre onglet et la création avec le même éditeur pourraient exposer une préférence invisible.
- Changer la catégorie ou le type de source vide les préférences de la ligne. Supprimer la ligne ferait aussi perdre des choix valides.

## Ce qu'il faut faire

Attendre la réponse du propriétaire inscrite au Journal, puis appliquer une seule des deux options.

1. Partir uniquement d’un 400 dont les `details` nomment `preferredBottleIds`. Examiner toutes les entrées, y compris si un autre champ figure en premier. Réutiliser `readUnknownReferences` de [importErrors.ts](../../../frontend/src/services/importErrors.ts). Les autres champs gardent le message de C-38, y compris dans un refus mixte.
2. Rattacher chaque refus à la ligne réellement envoyée, pas à la ligne qui occupe cet indice à la réception. Si ce lien n’est plus certain, ne rien modifier et garder le message.
3. Appliquer l’option retenue à ces seules préférences, en création comme en édition.
   - **Option A.** Afficher sur la ligne la préférence refusée avec son numéro, même absente du stock, et permettre de la retirer à la main.
   - **Option B.** Retirer seulement la préférence refusée du brouillon et prévenir l’administrateur.
4. Garder toutes les autres saisies. N’envoyer qu’après un nouveau clic sur Enregistrer.
5. Traduire les textes en français et en anglais.

Aucun changement du serveur ni du contrat.

## Critères d'acceptation

- [ ] Après le refus de la 7, avec ou sans sa case dans le stock reçu, l’administrateur peut enregistrer `[8, 9]` sans changer la catégorie ni supprimer la ligne. Avec l’option A, il retire lui-même la 7, affichée avec son numéro. Avec l’option B, la 7 est déjà retirée et un avis le dit.
- [ ] Le nom, les quantités, les unités, les autres préférences et les autres lignes restent tels que saisis, y compris ce qui est tapé pendant l’envoi.
- [ ] Aucun POST ni PUT ne part sans un nouveau clic.
- [ ] Une ligne ajoutée, supprimée, déplacée ou modifiée pendant l’envoi ne fait jamais changer une autre ligne. Une préférence déjà retirée ne provoque ni modification ni avis de retrait.
- [ ] Un refus reçu après un changement de session, après la sortie de l’éditeur ou après un remplacement des lignes par une relecture ne modifie aucun brouillon.
- [ ] Une bouteille absente du stock, vide ou déplacée, une lecture partielle ou en erreur et un refus d’un autre type ne retirent rien et ne signalent aucune préférence refusée.
- [ ] L’information est annoncée de façon accessible dans les deux langues. Le focus reste sur un contrôle visible quand un élément disparaît.

## Tests à ajouter ou adapter

Contrôles minimaux, sous MSW avec le formulaire réel. Comparer chaque fois les cases, le brouillon entier, le corps envoyé et le nombre d’envois.

1. **Stock.** Refus de la 7 avec stock ancien, puis avec stock relu sans la 7. Édition et création. Inclure le retour du réseau après péremption du stock et du détail, puis la 9 cochée avant ou après la relecture en B.
2. **Suppression ailleurs.** Même session, aucun DELETE dans ce client.
3. **Plusieurs refus.** Deux bouteilles sur une ligne, puis la même bouteille sur deux lignes, dont une autre que la première.
4. **Refus mixte.** `preferredBottleIds` et `unitId` dans la même réponse. `details` absents ou mal formés.
5. **Lignes changées pendant l’envoi.** Réponse retenue, puis suppression d’une ligne placée avant, ajout d’une ligne, changement de catégorie, 7 décochée. Prévoir une ligne voisine qui contient aussi la 7 mais n’a pas été envoyée. Elle ne doit pas changer.
6. **Refus périmé.** Session remplacée, éditeur quitté puis rouvert, autre recette ouverte, lignes remplacées par un GET avant le 400.
7. **Témoins sans retrait.** Bouteille vide, bouteille déplacée avec `preferredBottleCategory`, stock incomplet, 429 du stock, réponse du PUT perdue.
8. **Ligne ancienne avec un défaut conservé**, par exemple une quantité 0. L’enregistrement doit rester possible après le retrait de la 7.
9. **Garde de sortie** après le refus, puis après le retrait.
10. **Accessibilité.** Annonce en français et en anglais, clavier et focus à 375 px dans un navigateur.

Le test existant « reads the bottles again only for that refusal » de [CocktailFormPage.test.tsx](../../../frontend/src/pages/admin/CocktailFormPage.test.tsx) attend que la préférence reste cochée après ce refus. L’option B oblige à modifier cette attente, l’option A la conserve.

## Points d'attention

- **Décision du propriétaire requise.** Ne pas commencer avant sa réponse.
- **Règle d’E-83.** [E-83](E-83-show-moved-preference.md) demande de ne retirer aucune préférence automatiquement. E-142 a obtenu un accord limité au DELETE ordinaire confirmé dans ce client et la même session. L’option B demande donc un accord propre à ce refus. Dans les deux cas, garder les préférées vides ou déplacées visibles et décochables.
- **Stock.** Ne rien déduire de l’absence d’une bouteille, comme dans [E-137](E-137-deleted-preferred-bottle.md) et E-142. Le refus seul désigne la préférence. Ne pas modifier le couple liste et version du stock.
- **Portée du refus.** Il prouve l’absence au moment de la requête. Une restauration peut ramener la bouteille. Ne pas l’ajouter aux suppressions confirmées d’E-142, qui agissent sur tous les brouillons du client.
- **Identité des lignes.** Les lignes du brouillon n’ont pas d’identifiant métier. `useFieldArray` en donne un dans `IngredientsFields.tsx`, mais l’éditeur ne le joint pas à la copie envoyée et un `reset` le renouvelle. L’interface actuelle ajoute et supprime des lignes sans les réordonner. Un autre ordre peut toutefois venir d’une relecture.
- **Filtre d’E-142.** `withoutDeletedPreferences` agit sur toutes les lignes qui contiennent l’identifiant. L’appeler tel quel pourrait toucher une ligne non refusée. Sa règle sur `storedLine` reste utile, car sans elle, une ligne ancienne avec un défaut serait validée comme une nouvelle.
- **Numéro de ligne.** Celui de la notification compte les lignes envoyées. Il peut désigner une autre ligne à l’écran après une suppression pendant l’envoi.
- **Case encore visible.** Avec l’option A et un stock ancien, ne pas proposer deux contrôles pour la même préférence.
- **Focus.** Suivre la règle d’[E-85](E-85-preference-untick-focus.md) si l’élément retiré avait le focus.
- **Hors périmètre.** Import de recettes, dont E-149 et E-152, versions concurrentes de [C-102](C-102-recipe-write-conflicts.md), autres champs d’`unknownReference`, serveur.

### Fichiers à coordonner

- E-142 modifie `CocktailForm.tsx`, `CocktailEditor.tsx`, `IngredientRowFields.tsx`, `cocktailFormSchema.ts`, leurs tests et les deux traductions. Partir de `develop` après sa fusion.
- C-102 vise aussi `CocktailEditor.tsx` et les traductions. Ne pas mener les deux en même temps.
- C-90, F-29 et F-30 déclarent tout le dossier `components/admin/cocktails/`, ou un dossier parent, et les traductions. Recalculer le lot avant de commencer.
- `refusalDetails.ts` sert aussi à l’import. Si son texte doit changer, l’ajouter à `touches` avec la raison et contrôler les messages de l’assistant.

## Journal

- 2026-12-31 — Fiche préparée pendant la relecture de la [PR 511](https://github.com/Lulu300/carta-cocktail/pull/511), après comparaison de la base `f1edcd6a` et de `45fa1bb5` sous jsdom et MSW, puis vérification séparée sur Express et SQLite. La correction locale d’E-142 sur `01a03755117ce7de3b175dc016dcf6eeb373bd31` vise la fraîcheur des données après remplacement de session. Le [témoin suivi](../../../frontend/src/queries/cocktails.deletion.test.tsx) confirme alors en B le cas de la 9 ajoutée avant la relecture. Le détail reçu indique `[8]`, la case de la 7 a disparu, le brouillon et le seul PUT volontaire gardent `[7, 8, 9]`, le 400 est simulé.
- 2026-12-31 — Le choix du propriétaire reste ouvert. Après un refus pour une préférence inconnue, faut-il afficher la préférence avec le numéro de la bouteille et permettre de la retirer à la main (A), ou retirer seulement cette préférence et prévenir (B) ? Les autres saisies restent et seul un nouveau clic enregistre.
- 2026-12-31 — Reprendre après réponse du propriétaire consignée ici et fusion d’E-142. Retirer alors l’option écartée et adapter les critères. Passer à `todo` et `owner: agent` si aucune autre décision ne reste.
