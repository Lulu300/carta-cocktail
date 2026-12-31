---
id: E-153
title: "Permettre de retirer une préférence refusée que le formulaire ne montre plus"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: review
owner: agent
depends_on: [E-142]
touches: [frontend/src/components/admin/cocktails/CocktailEditor.tsx, frontend/src/components/admin/cocktails/CocktailEditor.refusal.test.tsx, frontend/src/components/admin/cocktails/IngredientsFields.tsx, frontend/src/components/admin/cocktails/IngredientRowFields.tsx, frontend/src/components/admin/cocktails/cocktailFormSchema.ts, frontend/src/components/admin/cocktails/cocktailFormSchema.test.ts, frontend/src/pages/admin/CocktailFormPage.test.tsx, frontend/src/queries/cocktails.deletion.test.tsx, frontend/src/i18n/locales/admin/fr.json, frontend/src/i18n/locales/admin/en.json, docs/plan/tasks/E-154-recipe-save-no-answer.md, docs/plan/tasks/E-155-toast-keyboard-focus.md]
sources: []
branch: fix/E-153-refused-hidden-preference
pr:
---

## Contexte

[E-142](E-142-reselect-deleted-bottle.md) retire une préférence du brouillon quand le DELETE ordinaire réussit dans ce client et dans la même session. Une bouteille supprimée autrement peut rester dans le brouillon, par exemple depuis un autre onglet. L’API refuse alors l’enregistrement en 400. Pour une bouteille préférée, la réponse contient un message traduit (`errors.unknownReference`) et une entrée de `details` avec `field` égal à `preferredBottleIds`. Le numéro à afficher vient de `id`. La position `line` sert à retrouver la ligne soumise.

[C-38](C-38-cocktail-reference-errors-ui.md) nomme déjà la ligne et le champ dans la notification. Le propriétaire a choisi d’identifier la bouteille refusée sur sa ligne et de laisser l’administrateur la retirer individuellement. La seule absence du stock ne suffit pas.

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

Appliquer la décision du 31 décembre 2026 à la création et à la modification d’une recette.

1. Partir uniquement d’un refus HTTP 400 dont une entrée de `details` nomme `preferredBottleIds`. Lire toutes les entrées avec `readUnknownReferences` de [importErrors.ts](../../../frontend/src/services/importErrors.ts), même quand un autre champ apparaît en premier. Conserver le message de C-38 pour les autres champs.
2. À partir de `line`, retrouver la ligne envoyée et vérifier qu’elle correspond encore à une ligne du brouillon qui contient cette préférence. Si cette correspondance est incertaine, conserver l’erreur sans modifier la recette.
3. Sur chaque ligne identifiée, afficher « Bouteille n° 7 introuvable lors du dernier enregistrement » pour `id: 7`. Ce message parle du dernier essai, pas du stock actuel. Il revient si la préférence refusée est recochée sur cette ligne. Si un envoi suivant échoue sans signaler la 7, ou reste sans réponse, afficher « Bouteille n° 7 introuvable lors d’un essai précédent » et garder le retrait possible. Un nouveau refus de la 7 rétablit le premier texte. Chaque préférence de chaque ligne suit sa propre histoire. Employer le numéro de la bouteille indiqué par le serveur. Quand sa case a disparu, proposer « Retirer cette préférence ». Si la case est visible, elle reste le seul contrôle de retrait.
4. Attendre l’action de l’administrateur pour retirer cette seule préférence de cette seule ligne. Garder les autres choix et toutes les saisies, y compris celles effectuées pendant l’envoi. Ne jamais retirer ni renvoyer automatiquement. Seule une nouvelle action volontaire d’enregistrement soumet le brouillon, par un clic sur Enregistrer ou par un nouvel appui au clavier. La répétition d’Entrée maintenue depuis le bouton de retrait n’en est pas une.
5. Traduire l’information et le contrôle en français et en anglais. Permettre l’usage au clavier et appliquer la règle de focus d’E-85.

Aucun changement du serveur ni du contrat.

## Critères d'acceptation

- [ ] Après refus de la 7 sur une ligne identifiable, « Bouteille n° 7 introuvable lors du dernier enregistrement » s’affiche sur cette ligne. Si la case a disparu, « Retirer cette préférence » permet de retirer la 7. Sinon, seule la case permet de la décocher.
- [ ] Si la 7 est retirée puis recochée sur cette ligne, le même message et la description de sa case reviennent une seule fois, sans envoi ni effet sur les autres lignes.
- [ ] Après une réponse perdue, un 429 ou un 400 qui ne nomme pas la 7, la ligne affiche « Bouteille n° 7 introuvable lors d’un essai précédent », avec la même commande de retrait et sa description. Un nouveau refus de la 7 rétablit « lors du dernier enregistrement ». Les autres préférences et les autres lignes gardent chacune leur texte. Sans refus préalable, aucun message n’apparaît.
- [ ] Ce message ne passe jamais à une autre ligne ni à une autre session. Une connexion remplacée ou une déconnexion dans un autre onglet l’efface aussitôt, avec sa commande, sans toucher au brouillon. Si cette commande avait le focus, il passe à une case de la même ligne, sinon à l’unité. Un enregistrement réussi ou un remplacement des lignes l’efface.
- [ ] La 7 reste dans le brouillon jusqu’au geste de retrait. Après ce geste, l’administrateur peut enregistrer `[8, 9]` sans changer la catégorie ni supprimer la ligne.
- [ ] Le nom, les quantités, les unités, les autres préférences et les autres lignes restent tels que saisis, y compris ce qui est tapé pendant l’envoi.
- [ ] Aucun POST ni PUT ne part sans une nouvelle action volontaire d’enregistrement, au clic ou au clavier. Entrée maintenue sur le bouton de retrait ne retire qu’une préférence et n’envoie rien. Un nouvel appui après relâchement garde l’effet habituel du formulaire.
- [ ] Une ligne ajoutée, supprimée, déplacée ou modifiée pendant l’envoi ne fait jamais changer une autre ligne. Une préférence déjà retirée ne provoque ni modification ni avis de retrait.
- [ ] Un refus reçu après un changement de session, après la sortie de l’éditeur ou après un remplacement des lignes par une relecture ne modifie aucun brouillon.
- [ ] Une bouteille absente du stock, vide ou déplacée, une lecture partielle ou en erreur et un refus d’un autre type ne retirent rien et ne signalent aucune préférence refusée.
- [ ] L’information est annoncée de façon accessible dans les deux langues. Le focus reste sur un contrôle visible quand un élément disparaît. À 375 px, le contour du bouton de retrait est entier quand Tab l’atteint.

## Tests à ajouter ou adapter

Contrôles minimaux, sous MSW avec le formulaire réel. Comparer les cases, le message, les contrôles de retrait, le brouillon entier et le nombre d’envois avant et après le retrait manuel. Vérifier le corps du seul nouvel envoi au clic sur Enregistrer.

1. **Stock.** Refus de la 7 avec stock ancien, puis avec stock relu sans la 7. Édition et création. Inclure le retour du réseau après péremption du stock et du détail, puis la 9 cochée avant ou après la relecture en B.
2. **Suppression ailleurs.** Même session, aucun DELETE dans ce client. Vérifier qu’une simple absence du stock ne suffit pas pour afficher le message.
3. **Plusieurs refus.** Deux bouteilles sur une ligne, puis la même bouteille sur deux lignes. Distinguer les numéros de bouteille, de lien et les positions soumises. Retirer un seul choix sur une seule ligne et contrôler les autres.
4. **Refus mixte.** `preferredBottleIds` et `unitId` dans la même réponse. `details` absents ou mal formés.
5. **Lignes changées pendant l’envoi.** Réponse retenue, puis suppression d’une ligne placée avant, ajout d’une ligne, changement de catégorie, 7 décochée. Prévoir une ligne voisine qui contient aussi la 7 mais n’a pas été envoyée. Elle ne doit pas changer.
6. **Refus périmé.** Session remplacée, éditeur quitté puis rouvert, autre recette ouverte, lignes remplacées par un GET avant le 400. Couvrir aussi le détail différent reçu pendant le PUT qui ne provoque le remontage de la ligne qu’après le 400. Si le lien avec la ligne soumise est alors incertain, garder le message et le brouillon, sans retrait ni renvoi. Comparer à un détail identique et à l’absence de GET.
7. **Témoins sans erreur de préférence.** Bouteille vide, bouteille déplacée avec `preferredBottleCategory`, stock incomplet, 429 du stock, réponse du PUT perdue.
8. **Ligne ancienne avec un défaut conservé**, par exemple une quantité 0. L’enregistrement doit rester possible après le retrait de la 7.
9. **Garde de sortie** après le refus, puis après le retrait.
10. **Accessibilité.** Annonce et commande en français et en anglais, clavier et focus à 375 px dans un navigateur. Contrôler le passage d’une case visible à une case absente sans doublon.

Le test existant « reads the bottles again only for that refusal » de [CocktailFormPage.test.tsx](../../../frontend/src/pages/admin/CocktailFormPage.test.tsx) attend que la préférence reste cochée après ce refus. Garder cette attente et vérifier l’absence de second contrôle lorsque la case reste visible.

## Points d'attention

- **Démarrage.** Attendre la fusion de la PR 511 d’E-142 et le recalcul du lot avant toute activation.
- **Règle d’E-83.** [E-83](E-83-show-moved-preference.md) demande de ne retirer aucune préférence automatiquement. E-142 a obtenu un accord limité au DELETE ordinaire confirmé dans ce client et la même session. Un 400 ne constitue pas un tel succès. Garder les préférées vides ou déplacées visibles et décochables.
- **Stock.** Ne rien déduire de l’absence d’une bouteille, comme dans [E-137](E-137-deleted-preferred-bottle.md) et E-142. Le refus seul désigne la préférence. Ne pas modifier le couple liste et version du stock.
- **Portée du refus.** Il prouve l’absence au moment de la requête. Une restauration peut ramener la bouteille. Ne pas l’ajouter aux suppressions confirmées d’E-142, qui agissent sur tous les brouillons du client.
- **Identité des lignes.** Les lignes du brouillon n’ont pas d’identifiant métier. `useFieldArray` en donne un dans `IngredientsFields.tsx`, mais l’éditeur ne le joint pas à la copie envoyée et un `reset` le renouvelle. L’interface actuelle ajoute et supprime des lignes sans les réordonner. Un autre ordre peut toutefois venir d’une relecture.
- **Filtre d’E-142.** `withoutDeletedPreferences` agit sur toutes les lignes qui contiennent l’identifiant. L’appeler tel quel pourrait toucher une ligne non refusée. Sa règle sur `storedLine` reste utile, car sans elle, une ligne ancienne avec un défaut serait validée comme une nouvelle.
- **Numéro de ligne.** Celui de la notification compte les lignes envoyées. Il peut désigner une autre ligne à l’écran après une suppression pendant l’envoi.
- **Case encore visible.** Si le stock relu rétablit une case, éviter de proposer deux contrôles pour la même préférence.
- **Focus.** Suivre la règle d’[E-85](E-85-preference-untick-focus.md) si l’élément retiré avait le focus.
- **Hors périmètre.** Import de recettes, dont E-149 et E-152, versions concurrentes de [C-102](C-102-recipe-write-conflicts.md), autres champs d’`unknownReference`, serveur.

### Fichiers à coordonner

- E-142 modifie `CocktailForm.tsx`, `CocktailEditor.tsx`, `IngredientRowFields.tsx`, `cocktailFormSchema.ts`, leurs tests et les deux traductions. Partir de `develop` après sa fusion.
- C-102 vise aussi `CocktailEditor.tsx` et les traductions. Ne pas mener les deux en même temps.
- C-90, F-29 et F-30 déclarent tout le dossier `components/admin/cocktails/`, ou un dossier parent, et les traductions. Recalculer le lot avant de commencer.
- `refusalDetails.ts` sert aussi à l’import. Si son texte doit changer, l’ajouter à `touches` avec la raison et contrôler les messages de l’assistant.

## Journal

- 2026-12-31 — Fiche préparée pendant la relecture de la [PR 511](https://github.com/Lulu300/carta-cocktail/pull/511), après comparaison de la base `f1edcd6a` et de `45fa1bb5` sous jsdom et MSW, puis vérification séparée sur Express et SQLite. La correction locale d’E-142 sur `01a03755117ce7de3b175dc016dcf6eeb373bd31` vise la fraîcheur des données après remplacement de session. Le [témoin suivi](../../../frontend/src/queries/cocktails.deletion.test.tsx) confirme alors en B le cas de la 9 ajoutée avant la relecture. Le détail reçu indique `[8]`, la case de la 7 a disparu, le brouillon et le seul PUT volontaire gardent `[7, 8, 9]`, le 400 est simulé.
- 2026-12-31 — Sur `8621afc7`, une sonde privée sous jsdom et MSW a forcé les relectures du stock puis du détail. Seul un détail différent reçu pendant le PUT a renouvelé l’identité de la ligne après le 400. Le brouillon a conservé `[7, 8, 9]` dans les trois variantes du cas 6. Aucun GET spontané ni renvoi automatique observé.
- 2026-12-31 — Déduction à vérifier pour un éditeur ouvert pendant deux suppressions en attente. Si le succès de la 7 partie en A précède celui de la 8 partie en B après remplacement de connexion, la relecture du stock de B peut masquer la 7 avant le retour du détail. L’écart pourrait persister si ce GET échoue aussi. Ce cas n’a pas été reproduit.
- 2026-12-31 — Le propriétaire a répondu « On part la dessus » à la recommandation de retrait manuel (option A). Après un refus explicite, afficher sur la ligne identifiable le numéro de bouteille reçu dans `details` et proposer un retrait individuel quand la case a disparu. Conserver toutes les saisies et attendre un clic distinct pour enregistrer. Passage à `todo` et `owner: agent`. Aucune activation avant fusion d’E-142 et recalcul du lot.
- 2026-12-31 — Activation après la fusion de la PR 511 et le recalcul du lot par la coordination, sur `73fe2718`. C-102 n’est pas lancée. Le fichier `CocktailEditor.refusal.test.tsx` rejoint `touches` pour réunir les essais du refus avec la vraie page d’administration, sa session et sa garde de sortie, sans allonger encore les deux suites existantes de 1 617 et 2 350 lignes.
- 2026-12-31 — Témoin privé sous Chromium à 375 px, avant correction, sur `73fe2718`, API simulée. Six parcours en français et en anglais, dont quatre refus en création et en modification. La notification nomme la ligne, mais rien ne s’affiche sur celle-ci et aucune action n’y figure après la disparition de la case. Le refus ne relance pas la lecture du stock. Après péremption puis reconnexion simulée, avec un détail identique en modification, le second clic volontaire renvoie `[7, 8, 9]` et reçoit un autre 400. Les deux témoins sans refus n’enregistrent rien. Ce relevé ne dit rien de la correction ni du serveur réel.
- 2026-12-31 — Reproduction sous jsdom et MSW dans le commit de tests `df1751cb`, avant toute correction. 31 des 211 essais des trois suites échouent, faute de message ou de commande sur la ligne.
- 2026-12-31 — Correction dans `9d4afaa7`. L’éditeur relève les identifiants de `useFieldArray` et la session au clic sur Enregistrer. Au refus, seules les lignes encore présentes, de même catégorie et contenant encore la préférence sont signalées. L’état reste hors des valeurs du formulaire. Le retrait touche la ligne et sa `storedLine`, par la commande comme par la case. Un nouveau refus de références remplace le signalement, un enregistrement réussi l’efface, une panne ou un autre refus le conserve.
- 2026-12-31 — Focus. Au clavier, il passe à la dernière case de la ligne, sinon à l’unité, jamais à une autre commande de retrait. Si une relecture du stock remplace la case par la commande, ou l’inverse, le focus suit la même bouteille.
- 2026-12-31 — Limites. Si une relecture remplace les lignes, le signalement disparaît et seule la notification de huit secondes reste. Un autre clic sur Enregistrer signale de nouveau la bouteille. Après un retrait à la souris, le focus n’est pas déplacé, selon la règle d’E-85. Restent à faire les contrôles du correctif dans un navigateur à 375 px, l’essai avec un lecteur d’écran, la vérification complète et la relecture indépendante. Les critères restent ouverts jusque-là.
- 2026-12-31 — Contrôle privé du correctif `9d4afaa7` sous Chromium à 375 px, API simulée, en français et en anglais. Les six parcours passent. Le refus affiche le message sur la ligne et la case reste le seul contrôle. Après une reconnexion simulée, un seul bouton de retrait la remplace. Entrée, pressée une fois sur ce bouton, retire la 7 et place le focus visible sur la case 9. L’enregistrement volontaire suivant envoie `[8, 9]`. Aucun envoi automatique, saisies conservées. Le clic, le toucher, les refus multiples, les lignes modifiées, la session, un serveur réel et un lecteur d’écran ne sont pas couverts.
- 2026-12-31 — Essai ajouté pour une autre recette ouverte pendant l’envoi. Le 400 de la recette 42, reçu dans l’éditeur de la 43 qui préfère aussi la 7, ne signale rien, ne change pas le brouillon et n’envoie rien.
- 2026-12-31 — Régression trouvée avec Entrée maintenue sur « Retirer cette préférence », sous jsdom avec les événements synthétiques de `user-event`. Le retrait reste unique. Quand le focus passe à une case, la répétition de la touche soumet pourtant le formulaire et un second PUT `[8, 9]` part sans clic sur Enregistrer. Quand il passe à l’unité, rien ne part. L’essai qui le montre échoue volontairement. Le produit n’est pas corrigé, en attendant le recoupement avec Chromium. Un nouvel appui distinct sur Entrée garde son comportement habituel.
- 2026-12-31 — Question au propriétaire. Si l’administrateur retire la 7 puis la recoche, l’ancien message « Bouteille n° 7 introuvable » et la description de la case reviennent sans nouveau refus. C’est le cas avec un stock ancien comme avec un stock où la 7 est revenue. Rien n’est envoyé et les autres lignes ne changent pas. Trois options, aucune n’est retenue. (1) Préciser que la bouteille était introuvable lors du dernier essai d’enregistrement. (2) Effacer le signalement au retrait et attendre un nouveau refus. (3) Garder le texte actuel jusqu’au prochain résultat du serveur.
- 2026-12-31 — Passage à `blocked` et `owner: mixed`. Reprise quand la coordination transmet le choix du propriétaire. Reprendre alors ce choix, puis le cas d’Entrée maintenue selon le résultat de Chromium, avant la vérification complète et la relecture indépendante.
- 2026-12-31 — Décision du propriétaire sur la 7 retirée puis recochée. Réponse exacte : « Garder une indication datée du dernier essai, par exemple “Bouteille n° 7 introuvable lors du dernier enregistrement” (recommandé) ». Condition de reprise remplie, retour à `owner: agent`. Le texte ne porte ni heure ni date chiffrée. Il reste lié à la préférence refusée de la ligne et ne dit rien du stock actuel.
- 2026-12-31 — Recoupement privé sous Chromium à 375 px, en français, sur le code produit de `9d4afaa7`, API simulée. Les douze parcours confirment la régression d’Entrée maintenue. Le `keydown` répété soumet le formulaire depuis la case voisine comme depuis l’unité, en création et en modification, et un second envoi part sans clic. jsdom ne le montrait que pour la case. Un appui simple n’envoie rien. Deux appuis distincts envoient au second, comportement ordinaire à conserver. Une seule répétition, produite par l’outil, a été mesurée.
- 2026-12-31 — Texte corrigé dans `42d3e84a`, après les essais de `8ac84b89` qui échouaient. En anglais, « Bottle no. 7 was not found during the last save attempt ». Retrait par la case, ou par le bouton puis retour de la 7 dans le stock. Une fois recochée, la 7 retrouve un seul message et sa description, sans envoi ni effet sur l’autre ligne, en création et en modification, dans les deux langues.
- 2026-12-31 — Entrée maintenue corrigée dans `b95219e0`, après les essais de `cd01feaf` qui échouaient pour la case et pour l’unité. Seules les répétitions de l’appui commencé sur le bouton de retrait sont annulées, jusqu’au relâchement. Une touche déjà enfoncée en arrivant sur ce bouton ne retire rien. L’appui suivant, le bouton Enregistrer, les autres champs et la composition gardent leur comportement. jsdom ne soumet pas depuis l’unité, l’essai y vérifie donc l’annulation de l’événement.
- 2026-12-31 — Limites. Si un essai suivant se perd ou reçoit un autre refus, le message reste et désigne alors un essai antérieur. Restent à faire le contrôle de cette révision sous Chromium, un lecteur d’écran, la vérification complète et une nouvelle relecture indépendante. Les critères restent ouverts.
- 2026-12-31 — Base `d875607b` intégrée par la fusion locale `459a3d0b`, après E-140. Aucun fichier commun. L’arbre et les deux deltas correspondent à ceux attendus. E-140 modifie des aides de test qu’E-153 utilise. Les tests n’ont pas encore été relancés sur cette combinaison.
- 2026-12-31 — Contrôle privé de `4e1c5f03` sous Chromium à 375 px, API et répétition de touche simulées. Les douze parcours d’Entrée sont conformes, en création et en modification, vers la case voisine et vers l’unité. Après le retrait, trois répétitions sont annulées et rien ne part. Un nouvel appui après le relâchement envoie une fois. Les huit parcours de recochage sont conformes, par la case et par le bouton, en français et en anglais.
- 2026-12-31 — Même contrôle, parcours généraux. 160 assertions sur 162 réussissent. Les deux écarts concernent le français, en création et en modification. Le bord bas du contour de focus du bouton « Retirer cette préférence » n’est pas peint quand Tab l’atteint. La cause n’est pas établie, le diagnostic est en cours.
- 2026-12-31 — Précision de l’étape 4 et de son critère. L’enregistrement volontaire peut aussi se faire au clavier. Entrée maintenue depuis le bouton de retrait reste exclue. Aucun changement du produit.
- 2026-12-31 — Question complémentaire au propriétaire. Si le serveur a signalé la bouteille n° 7 puis qu’un nouvel envoi échoue pour une autre raison ou reste sans réponse, que doit afficher la ligne ? (1) Garder le retrait possible avec « Bouteille n° 7 introuvable lors d’un essai précédent ». (2) Masquer l’avertissement et le bouton jusqu’à un nouveau refus concernant la 7. Dans les deux cas, aucun retrait ni renvoi automatique. La décision sur le simple recochage reste inchangée. Aucune option n’est retenue.
- 2026-12-31 — Passage à `blocked` et `owner: mixed`. Reprise à réception du choix du propriétaire, transmis par la coordination. Le diagnostic du contour en français reste à conclure séparément.
- 2026-12-31 — Décision complémentaire du propriétaire. Réponse exacte : « Garder le retrait possible et écrire “Bouteille n° 7 introuvable lors d’un essai précédent” (recommandé) ». Condition de reprise remplie, retour à `owner: agent`. L’étape 3 et les critères sont précisés.
- 2026-12-31 — Essais dans `ece4c931`, avant la correction. 25 des 200 essais échouent. L’ancien essai qui attendait l’effacement après un 400 sur `unitId` est remplacé, car il contredit cette décision. Celui de `CocktailFormPage.test.tsx` attend désormais le texte historique après une réponse perdue.
- 2026-12-31 — Correction dans `d60261ac`. Chaque préférence refusée retient le numéro du dernier échec qui l’a nommée. Le texte compare ce numéro à celui du dernier échec. En anglais, « Bottle no. 7 was not found during an earlier save attempt ». Un formulaire invalide ou un envoi en attente ne change rien. Si la session a changé, le premier échec reçu ensuite efface les messages de l’ancienne.
- 2026-12-31 — Préférence décochée pendant un envoi qui la refuse. Elle ne provoque toujours ni modification ni avis. Si elle est recochée ensuite, la ligne affiche « lors du dernier enregistrement », car cette réponse l’a bien signalée.
- 2026-12-31 — Contour du bouton de retrait. Un contrôle privé de `4e1c5f03` sous Chromium retrouve le bord bas absent en anglais aussi, sur un trajet réel au clavier en modification. Le défaut est intermittent et ne dépend pas de la langue. Le défilement fait entrer le bouton dans la fenêtre, pas son contour de 4 px.
- 2026-12-31 — Témoin privé sur `4e1c5f03`, même outil, avec `scroll-margin-block: 5px` injecté dans la page. Le contour est entier dans huit arrivées sur huit, contre aucune sans la règle. Le bouton déjà bien visible et l’arrivée par le haut n’ont pas été mesurés. Un seul moteur sans fenêtre, positions préparées par la sonde. Ce témoin ne porte pas sur la classe compilée.
- 2026-12-31 — Marge ajoutée au seul bouton de retrait dans `046f4cb1`, par la classe `scroll-my-[5px]`, après l’essai de `e7070083` qui échouait. Le CSS produit contient `scroll-margin-block:5px`. jsdom vérifie seulement que ce bouton est le seul à la porter.
- 2026-12-31 — Restent à faire le contrôle de cette révision sous Chromium, dont le nouveau texte et la marge compilée, un lecteur d’écran, la vérification complète et une nouvelle relecture indépendante. Les critères restent ouverts.
- 2026-12-31 — Retour de relecture sur `dac68a67`. Un message affiché en session A restait visible en B jusqu’au résultat suivant. La coordination maintient le critère écrit, sans l’assouplir.
- 2026-12-31 — Reproduction dans `1d666e03`, avant la correction, avec le stockage réellement modifié puis un événement `storage`. 15 des 18 nouveaux essais échouent. Les trois autres sont des témoins, dont le renouvellement local du jeton.
- 2026-12-31 — Correction dans `b638746d`. L’éditeur écoute `storage` et compare la session à celle des messages, comme `useTokenSession`. Les messages de l’ancienne session, même masqués par une case décochée, disparaissent sans attendre un envoi. Le brouillon, la garde et les saisies ne changent pas, et aucune requête ne part. Un événement sans rapport n’efface rien. Une réponse tardive de A ne marque et ne date rien en B. L’écouteur est retiré à la sortie de l’éditeur. Ceci remplace la limite notée plus haut pour `d60261ac`.
- 2026-12-31 — Focus après ce changement de session. S’il était sur le bouton de retrait, il passe à la dernière case de la ligne, sinon à l’unité. Il ne quitte aucun autre champ. Le retrait à la souris garde la règle d’E-85.
- 2026-12-31 — Observations de la relecture, déduites du code et non reproduites, laissées hors de cette correction. (1) Si la catégorie change pendant l’envoi et n’est rétablie qu’après le refus, celui-ci n’est pas retenu. Une marque plus ancienne indique alors « essai précédent ». Le refus suivant la corrige. (2) Sur une ligne ancienne à quantité 0, décocher la 7 pendant l’envoi ne la retire pas de `storedLine`. Le formulaire demande ensuite une quantité. Selon la relecture, recocher puis décocher la 7 débloque. Si la case a disparu, il faut saisir une quantité ou rouvrir la recette.
- 2026-12-31 — Limites. Les changements de session sont simulés sous jsdom, sans second onglet réel. Le contrôle Chromium en cours porte sur `dac68a67`, donc pas sur cette correction. Restent un contrôle de la nouvelle tête dans un navigateur, un lecteur d’écran, la vérification complète et une nouvelle relecture indépendante. Les critères restent ouverts.
- 2026-12-31 — Deux défauts distincts, relevés pendant les contrôles, sont laissés hors de cette correction. Leurs fiches de suivi rejoignent `touches` pour être enregistrées avec les constats qui les motivent. Cette extension est seulement documentaire et ne lance aucune des deux tâches.
- 2026-12-31 — Suivi [E-154](E-154-recipe-save-no-answer.md), `blocked` et `owner: mixed`. Quand aucune réponse n’arrive, la notification reprend le texte brut du navigateur, et enregistrer de nouveau une création peut créer un doublon. L’interface a été essayée avec une API simulée et le serveur réel a été essayé séparément, sans coupure. Aucun essai ne montre une coupure réelle de bout en bout. La question posée au propriétaire reste sans réponse. La tâche attend aussi la fusion d’E-153.
- 2026-12-31 — Suivi [E-155](E-155-toast-keyboard-focus.md), `todo` et `owner: agent`. À 375 px sous Chromium, avec une API simulée, la notification d’erreur couvre la case qui a le focus clavier. Le recouvrement a été mesuré sur la base `d875607b`, sans E-153, puis sur `2cc1f7e7`, qui contient la correction de session. Les coordonnées sont les mêmes sur les deux révisions, avant et après le changement de session. Sur ce parcours, E-153 ne crée donc pas ce défaut et ne le corrige pas.
