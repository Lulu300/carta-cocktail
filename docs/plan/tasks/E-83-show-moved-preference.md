---
id: E-83
title: "Montrer dans le formulaire une bouteille préférée qui a changé de catégorie"
phase: E
lane: frontend
criticite: basse
effort: M
status: done
owner: agent
depends_on: [C-75]
touches: [frontend/src/components/admin/cocktails/IngredientRowFields.tsx, frontend/src/pages/admin/CocktailFormPage.test.tsx, frontend/src/services/api.ts, frontend/src/utils/refusalDetails.ts, frontend/src/queries/, frontend/src/i18n/locales/admin/, docs/plan/tasks/E-85-preference-untick-focus.md]
sources: []
branch: feature/E-83-show-moved-preference
pr: 388
---

## Contexte

Constat fait pendant [C-75](C-75-reclassified-preferred-bottle.md). Une préférée déplacée garde son lien avec la ligne, ne satisfait plus la préférence et compte de nouveau si elle revient. Le formulaire garde déjà visible une préférée vide, pour qu’on puisse la décocher.

## Problème constaté

### Préférée déplacée avant l’ouverture du formulaire

Reproduit par un test du formulaire dans jsdom, avec une API simulée. Le code du frontend est identique sur `319d2030` et sur la tête de C-75 (`ce4a6144`). La ligne de catégorie Rum préfère Diplomatico, qui appartient maintenant à Whisky.

- Le nom Diplomatico n’apparaît nulle part dans la page. L’alerte « Aucune bouteille préférée disponible » s’affiche alors qu’aucune case n’est cochée. Si la catégorie n’a plus de bouteille, la ligne indique seulement qu’elle est vide.
- Aucune case ne permet de retirer la préférence. Changer la catégorie ou la source puis revenir à la valeur d’origine envoie une liste vide, donc sans les autres préférées de la ligne.

Une modification du nom renvoie la préférence déplacée. Cocher une autre bouteille envoie les deux. L’API de C-75 accepte ces envois et conserve le lien. Il n’y a donc pas de perte de données.

### Bouteille déplacée pendant la création ou l’édition

Scénario signalé par la relecture de C-75. L’administrateur coche une bouteille dans une nouvelle recette ou une recette existante, puis la déplace dans un autre onglet avant d’enregistrer.

- Reproduit dans jsdom pour l’édition, avec une API simulée : après le déplacement, le formulaire envoie toujours la bouteille cochée. Le 400 `preferredBottleCategory` de C-75, simulé lui aussi, affiche le message général en français comme en anglais. Ni la ligne ni la bouteille ne sont nommées. Un second enregistrement envoie la même liste.
- Si les listes ne sont pas rechargées, la case reste cochée comme si la bouteille était encore dans la catégorie. Si elles le sont, la case disparaît alors que l’identifiant est toujours envoyé. L’application ne les recharge pas au retour sur l’onglet (`refetchOnWindowFocus: false`).
- Limite de cette sonde : elle répondait avec une version tronquée de l’ancien message, sans son conseil de recharger la page. Elle montre que le message de l’API s’affiche tel quel, sans la ligne. Elle ne vérifie pas le texte complet.
- Les tests de route de C-75 vérifient séparément le refus par l’API à la création et à l’édition, avec le texte complet dans les deux langues. Le message demande de retirer la préférence ou de choisir une bouteille de la catégorie de la ligne. Il ne conseille plus de recharger la page, ce qui ferait perdre la saisie. Avant C-75, l’API acceptait cet envoi.
- Non vérifié : le formulaire de création, qui utilise le même composant de ligne, et le parcours réel entre deux onglets d’un navigateur.

Les `details` du refus portent `line`, `categoryId` et `bottleId`. `refusalDetails` ne reconnaît pas cette forme.

## Ce qu'il faut faire

1. Lister aussi les bouteilles cochées de la ligne qui ne sont pas dans sa catégorie, avec une mention de leur catégorie actuelle. Réutiliser la règle des préférées vides. Le cas vaut pour une préférence enregistrée comme pour une case cochée pendant l’édition.
2. Lire les `details` du 400 `preferredBottleCategory` dans `refusalDetails` pour nommer la ligne fautive. Ne pas les confondre avec ceux de `unknownReference`, qui annoncent un élément supprimé.
3. Après ce refus, relire seulement les bouteilles si c’est nécessaire pour connaître leur catégorie actuelle. Garder la saisie et les autres choix. Ne pas recharger la page ni le conseiller.
4. Couvrir la création comme l’édition.
5. Traduire les textes en français et en anglais.

## Critères d'acceptation

- [x] Une préférée déplacée est visible sur sa ligne, avec sa catégorie actuelle, que la catégorie de la ligne contienne ou non d’autres bouteilles.
- [x] La décocher puis enregistrer retire cette seule préférence.
- [x] Une modification sans rapport envoie toujours la préférence déplacée.
- [x] Une bouteille d’une autre catégorie qui n’est pas cochée n’est jamais proposée.
- [x] Après le refus d’une bouteille déplacée pendant la création ou l’édition, le message nomme la ligne fautive en français et en anglais, sans conseiller de recharger la page. La bouteille reste visible avec sa catégorie actuelle et peut être décochée.
- [x] Ce refus, et la relecture des bouteilles qui peut le suivre, n’effacent ni les autres préférées ni les autres saisies du formulaire.

## Tests à ajouter ou adapter

Compléter `CocktailFormPage.test.tsx` avec et sans autre bouteille dans la catégorie, plusieurs préférées dont une déplacée, une préférée déplacée et vide, et le retour dans la catégorie. Vérifier les corps envoyés et le nom accessible de la case. Ajouter le déplacement pendant la création et pendant l’édition, le refus dans les deux langues, avec le texte complet renvoyé par l’API, avec et sans relecture des bouteilles, puis un enregistrement réussi après avoir décoché la bouteille. Compléter les tests de `refusalDetails` avec cette forme de `details`, une ligne autre que la première et plusieurs lignes fautives.

## Points d'attention

- Ne retirer aucune préférence automatiquement, ni au chargement ni à l’enregistrement.
- Ne pas changer l’API ni les règles de C-08 et C-75. Une préférence retirée puis enregistrée ne peut pas être remise tant que la bouteille est dans une autre catégorie.
- Le comportement n’a pas été vérifié dans un navigateur.

## Journal

- 2026-12-22 — Créée pendant C-75 à partir d’essais du formulaire dans jsdom et de l’API sur une base de test.
- 2026-12-22 — Une bouteille cochée reste listée sur sa ligne quand elle est dans une autre catégorie, avec la mention « maintenant dans … ». Une fois décochée, elle disparaît, comme une préférée vide. L’aide de la ligne explique en plus qu’elle ne compte plus, sauf si elle revient. Quand il ne reste que des bouteilles déplacées, l’aide continue de dire que la catégorie est vide.
- 2026-12-22 — `ApiError.foreignPreferences()` lit les `details` de `preferredBottleCategory` et `refusalDetails` nomme la ligne, sans annoncer d’élément supprimé. Comme pour les autres refus, la notification montre la première ligne fautive. L’assistant d’import ne nomme pas la ligne dans ce cas : la confirmation est refusée plus tôt, avec `importBottleCategory`, sans `details`. L’import n’est pas modifié.
- 2026-12-22 — Après ce refus seulement, la création et l’édition relisent les bouteilles, et rien d’autre (`invalidatesOnError` dans `queries/crud.ts`). La relecture a lieu même si la liste indique déjà une autre catégorie, car la bouteille a pu être déplacée deux fois. Si elle échoue, le formulaire reste en place. La bouteille garde alors son ancien libellé et peut être décochée.
- 2026-12-22 — Aucune extension de `touches`. Les tests ajoutés dans `api.test.ts`, `refusalDetails.test.ts` et `crud.test.tsx` sont associés aux fichiers prévus.
- 2026-12-22 — Phase légère sous Node 26 : types, lint des fichiers modifiés, format et 600 tests ciblés réussis. Sans la correction de la ligne, 9 des 13 nouveaux tests du formulaire échouent, et 6 sans la relecture des bouteilles. Le poids gzip de `api.ts` seul augmente d’environ 42 octets, estimation à confirmer par le contrôle du budget de 140 ko.
- 2026-12-22 — CI réussie sur `2c9fef24` : 2 096 tests frontend, couverture des lignes modifiées de 100 %, chargement initial de 139,25 ko sur 140. La relecture indépendante intermédiaire est favorable sur le fond pour ce commit et caduque depuis les commits suivants. Elle a relevé l’erreur sur l’import, corrigée ci-dessus, et demande de vérifier dans un navigateur où va le focus quand la case décochée au clavier disparaît.
- 2026-12-22 — Restent la base finale, la vérification complète et le contrôle dans un navigateur à 375 px, avec deux onglets, en création et en édition, en français et en anglais. Ce contrôle temporaire est prêt et n’a pas été lancé. Les critères seront cochés après ces contrôles.
- 2026-12-22 — Constat hors périmètre, non corrigé : en français, le formulaire titre ce groupe « Bouteilles favorites », alors que les messages de refus disent « Bouteilles préférées ». L’écart existait déjà pour un élément supprimé.
- 2026-12-22 — Contrôle dans un navigateur réussi sur `ebeef070`, en un seul lancement avec Chromium à 375 px : 15 tests sur 15, dont six parcours temporaires pour E-83, non versionnés. En création et en édition, en français et en anglais, une bouteille est déplacée dans un second onglet avant l’enregistrement. Le vrai 400 porte le message complet et désigne la deuxième ligne. Les bouteilles sont relues une seule fois et la page n’est pas rechargée. Réseau coupé, la relecture est tentée trois fois et le formulaire reste en place. Le sixième parcours couvre une bouteille déplacée avant l’ouverture, conservée par une modification sans rapport puis retirée.
- 2026-12-22 — Persistance vérifiée en relisant chaque recette enregistrée par l’API : seule la préférence décochée est absente. Les autres préférées, les deux lignes, les étapes, les tags et les textes sont conservés. Axe ne relève aucune violation sérieuse ou critique, avant comme après le déplacement, et la page ne déborde pas.
- 2026-12-22 — Quota de cette pile : 376 requêtes sur 600, 224 restantes, aucun 429. Une lecture de `/api/availability/cocktails`, abandonnée par le navigateur avant la réponse (499 dans le journal nginx), est comptée dans ce total.
- 2026-12-22 — Focus : dans les cinq cas où la case décochée au clavier disparaît, il passe sur `BODY`. La touche suivante mène au contrôle voisin, dans le formulaire et avec un contour visible : Tab au bouton « Ajouter une étape », Maj+Tab à la case précédente de la ligne. Le critère fixé avant les essais accepte provisoirement ce résultat. Le focus n’est donc pas modifié ici.
- 2026-12-22 — Limites de ces essais : la case retirée était toujours la dernière de son groupe, sur la dernière ligne de la recette, et le script lui donnait le focus. Le milieu du groupe, la seule case d’une ligne, une préférée vide, un lecteur d’écran et un autre navigateur n’ont pas été essayés. Axe ne juge pas l’ordre du focus.
- 2026-12-22 — Extension de `touches` : la fiche [E-85](E-85-preference-untick-focus.md) est ajoutée pour suivre ce constat sans le corriger ici. La disparition d’une préférée vide décochée existait avant E-83, et la solution doit valoir pour les deux cas. Restent la dernière base, la vérification complète et une nouvelle relecture. Les critères seront cochés ensuite.
- 2026-12-22 — Portée d’axe dans le contrôle du navigateur : cinq parcours sur six, avant et après le déplacement. Il n’a pas été passé pendant la coupure du réseau ni avec la notification affichée.
- 2026-12-22 — Relecture intermédiaire favorable sur le fond pour `a9733b2a`, sans correction demandée, et caduque depuis les commits suivants. Elle a examiné les preuves et les 11 captures sans rejouer les tests, et reprend les limites ci-dessus sur le focus et le lecteur d’écran.
- 2026-12-22 — Phase finale. `develop` intégré à `620beaed` par le commit de fusion `d2f7543e`, sans conflit. Les preuves du navigateur sur `ebeef070` restent applicables : `frontend/`, `e2e/`, `docker-compose.yml` et `scripts/test-stack/` sont identiques. Les deux seuls fichiers backend modifiés sont des fichiers de test exclus de l’image, et aucun Dockerfile ne change. Le contrôle temporaire n’a donc pas été rejoué.
- 2026-12-22 — Vérification ciblée réussie sur `d2f7543e` avec Node 26.15.0 : 2 096 tests frontend, 342 tests de scripts sans aucun ignoré, Smoke, Playwright 28/28 sur ordinateur et 14/14 sur téléphone. Il reste au moins 160 et 374 requêtes sur 600, sans 429. Deux requêtes de la pile de bureau n’ont pas reçu de réponse et sont comptées dans ce reste.
- 2026-12-22 — Une première passe ciblée sur le même commit est exclue de ce bilan. Une erreur de l’auteur l’avait lancée avec Node 24, sur un autre moteur Docker que celui prévu et sans `yq`, ce qui ignorait 23 tests. Les variables sont depuis contrôlées dans le processus qui lance la vérification.
- 2026-12-22 — Critères couverts par les tests du formulaire et par le contrôle du navigateur. Le focus après décochage est suivi dans E-85. Le bilan complet de la tête finale, la couverture et le budget figurent dans la PR.
