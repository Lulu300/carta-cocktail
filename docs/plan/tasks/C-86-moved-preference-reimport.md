---
id: C-86
title: "Réimporter une recette exportée dont une bouteille préférée a changé de catégorie"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [C-71, C-75]
touches: [backend/src/services/cocktail/importReferences.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/i18n/, frontend/src/components/import/, e2e/tests/recipe-import.spec.ts, backend/src/validation/cocktailImport.ts, backend/src/routes/cocktails.ts, backend/src/mcp/__snapshots__/tools.json, frontend/src/types/generated.ts, frontend/src/types/importWizard.ts, frontend/src/i18n/locales/admin/, frontend/src/services/api.ts, frontend/src/utils/refusalDetails.ts, docs/plan/tasks/E-102-stale-manual-substitute.md, docs/plan/tasks/E-103-recipe-match-narrow-width.md, docs/plan/tasks/E-104-settled-row-red-status.md]
sources: []
branch: feature/C-86-moved-preference-reimport
pr: 412
---

## Contexte

Constat fait pendant [C-75](C-75-reclassified-preferred-bottle.md). Une préférée déplacée garde son lien avec la ligne de recette. L’export admin écrit cette préférée avec sa catégorie actuelle.

## Problème constaté

Reproduit par les routes sur `319d2030` et sur la tête de C-75 (`ce4a6144`), avec le même résultat.

1. Créer une recette avec une ligne de catégorie Rum qui préfère Havana, une bouteille de Rum. Son export passe l’aperçu.
2. Déplacer Havana vers Whisky par `PUT /api/bottles/:id`.
3. Exporter la recette. La réponse est 200. La ligne porte `sourceName: "Rum"` et `preferredBottles: [{ "name": "Havana", "categoryName": "Whisky" }]`.
4. Envoyer ce fichier à l’aperçu. La réponse est 400 `importBottleCategory`, sans `details`.

Le refus vient de `addPreferredBottles` dans `importReferences.ts`, pendant la collecte des références et avant toute recherche en base. La confirmation passe par la même collecte. Elle refuse aussi le fichier quand l’administrateur choisit d’ignorer cette préférée. Aucune recette n’est créée. Sans cette préférence, le même fichier passe l’aperçu.

C’est une régression depuis la version 1.23.0, qui accepte ce fichier à l’aperçu et à la confirmation. Le contrôle a été ajouté par C-71 (`4bc79884`), après cette version. Il n’est pas encore publié.

## Décision du propriétaire du 23 décembre 2026

C-71 refuse volontairement une préférence qui contredit sa ligne. L’administrateur pourra résoudre cette contradiction à l’aperçu. Pour chaque préférence en conflit, sur chaque ligne, il choisit entre deux actions.

- Retirer cette préférence.
- Choisir une bouteille compatible, donc une bouteille du stock qui appartient à la catégorie retenue pour la ligne.

Sans choix, la confirmation est refusée et rien n’est écrit. L’application ne retire et ne remplace aucune préférence d’office.

Corriger seulement l’export ne suffirait pas, car les fichiers déjà produits resteraient illisibles.

## Ce qu'il faut faire

1. Signaler à l’aperçu chaque préférence en conflit avec sa ligne, la catégorie de cette ligne et la catégorie écrite dans le fichier, au lieu de refuser le fichier entier.
2. Proposer les deux actions pour chaque occurrence. La même bouteille en conflit sur deux lignes demande deux choix. Si la catégorie retenue n’a aucune bouteille, seul le retrait reste possible.
3. Exiger un choix explicite et le revérifier à la confirmation, dans la transaction, y compris l’appartenance de la bouteille choisie à la catégorie de la ligne.
4. Garder la lecture et l’écriture du format v1 telles quelles.

## Critères d'acceptation

- [x] Le fichier de la reproduction peut être importé après le retrait explicite de la préférence, et aussi après le choix d’une bouteille compatible. Le reste de la recette est conservé.
  - Preuve : `importPreferenceConflicts.test.ts` déplace Havana de Rum vers Whisky, exporte, puis importe une fois par choix. Il relit le nom, la description, les notes, les étiquettes, la quantité, l’unité, la catégorie et les étapes. Dans Chromium, l’essai sur `3553c32d` importe un fichier exporté par l’application, par retrait puis par remplacement, en anglais et en français.
  - Limite : l’essai navigateur relit seulement les catégories, les quantités et les préférées. La photo n’est vérifiée ni par ces tests ni par l’essai.
- [x] Chaque préférence en conflit reçoit son propre choix, y compris quand plusieurs lignes ou plusieurs préférences d’une ligne sont en cause.
  - Preuve : les tests de routes couvrent la même bouteille sur deux lignes avec un choix différent, puis deux préférences d’une même ligne. Le parcours Playwright `recipe-import` fait les deux choix sur deux lignes et relit la recette.
  - Limite : ce parcours utilise un fichier écrit par le test et `selectOption` pour la liste. Les essais avant et après n’avaient qu’un conflit par fichier. Deux conflits sur une même ligne ne sont testés que par les routes.
- [x] Tant qu’il manque un choix explicite, la confirmation est refusée en nommant la ligne et la bouteille, et rien n’est écrit.
  - Preuve : les tests de routes vérifient le refus en anglais et en français, `details` et le nombre de lignes de huit tables, y compris avec un seul choix manquant sur deux. `ImportCocktailWizard.test.tsx` vérifie que l’assistant nomme la ligne, la préférence et la bouteille.
  - Limite : dans le navigateur, Suivant reste désactivé. Ce refus du serveur n’y a donc pas été provoqué, et le test de l’assistant simule l’API.
- [x] Aucune préférence n’est retirée ni remplacée d’office. Un homonyme de la catégorie de la ligne n’est pas présélectionné.
  - Preuve : l’aperçu répond `ambiguous` sans correspondance, même avec un seul homonyme. La confirmation refuse neuf formes de choix qui ne sont pas explicites ou pas permises. Dans Chromium, aucune action n’est active au départ, et le choix est redemandé après un changement de destination ou un déplacement.
  - Limite : l’homonyme d’une préférence en conflit n’est vérifié que par les tests automatiques, pas dans un navigateur.
- [x] Aucune préférence importée ne désigne une bouteille hors de la catégorie de sa ligne.
  - Preuve : la confirmation relit la catégorie de la bouteille dans la transaction. Les tests de routes refusent une bouteille d’une autre catégorie, déplacée ou supprimée après l’aperçu, et suivent la catégorie de destination. Dans Chromium, une bouteille déplacée après l’aperçu donne un vrai refus 400 sans nouvelle recette.
  - Limite : le critère vaut au moment de l’import. Une bouteille déplacée ensuite garde son lien, selon la règle de [C-75](C-75-reclassified-preferred-bottle.md).
- [x] Les fichiers v1 sans contradiction gardent le même résultat.
  - Preuve : les tests d’import existants passent. Côté serveur, un seul a changé, celui du refus d’une préférence contradictoire, comme prévu par cette fiche. Dans l’assistant, deux fichiers de tests existants reçoivent la nouvelle propriété `areBottlesKnown`, sans autre changement. Le nouveau champ de l’aperçu n’apparaît que pour une préférence en conflit.
  - Limite : la preuve repose sur ces tests et sur la lecture du code. Aucune comparaison avant et après n’a été faite sur un lot de fichiers réels.

## Tests à ajouter ou adapter

Tester par les routes l’enchaînement déplacement, export, aperçu et confirmation, avec les deux choix et sans choix. Ajouter plusieurs préférées dont une seule déplacée, la même préférée en conflit sur deux lignes avec un choix différent pour chacune, un seul choix manquant sur deux, une bouteille choisie puis déplacée avant la confirmation, un homonyme dans la catégorie de la ligne et une base où la bouteille n’existe pas. Adapter le test « rejects a preference that contradicts its category line before matching ». Compter les lignes en base après chaque refus.

## Points d'attention

- Ne retirer aucune préférence sans choix, à l’export comme à l’import.
- Ne pas contourner C-71. Les homonymes, les doublons et les contrôles de la confirmation restent stricts. Un homonyme de la catégorie n’est pas retenu d’office.
- Ne pas contourner C-75. Une nouvelle préférence hors catégorie reste refusée à l’enregistrement.
- La décision ne prévoit que ces deux actions. Ne pas ajouter la création d’une bouteille pour une préférence en conflit sans l’accord du propriétaire.
- [C-83](C-83-recipe-import-bottle-resolution.md) et [C-84](C-84-export-legacy-values.md) sont terminées. Partir de leur version des fichiers communs.
- [E-86](E-86-folded-row-required-choice.md) et [E-87](E-87-wizard-step-focus.md) modifient aussi l’assistant d’import. Ne pas les mener en même temps que cette fiche.
- Le schéma de l’aperçu, les types générés et les textes de l’administration ne figurent pas dans `touches`. Les y ajouter avec la raison au Journal s’ils changent.
- L’assistant d’import, l’import par lot et l’export ZIP n’ont pas été essayés.

## Journal

- 2026-12-22 — Créée pendant C-75 à partir d’essais par les routes sur 1.23.0, `319d2030` et `ce4a6144`. Décision à soumettre au propriétaire à son retour, avant la prochaine publication : autoriser la résolution explicite d’une préférence qui contredit sa ligne ? Reprise après sa réponse, avec `status: todo` et `owner: agent`.
- 2026-12-23 — Le propriétaire a répondu à la question du 22 décembre. L’administrateur choisit à l’aperçu, pour chaque préférence en conflit sur chaque ligne, entre la retirer et choisir une bouteille compatible. Sans choix, la confirmation est refusée sans écriture. Rien n’est retiré ni remplacé d’office. La condition de reprise est remplie et les prérequis sont terminés. La fiche passe à `todo` et `agent`. Aucun code n’est modifié.
- 2026-12-23 — Phase légère sur `5d976fbe`. L’aperçu accepte le fichier et signale chaque préférence en conflit par `conflictingCategoryName`, la catégorie écrite dans le fichier. `categoryName` reste celle de la ligne. Le statut est toujours `ambiguous`, sans correspondance retenue, même avec un seul homonyme dans la catégorie. La catégorie du fichier ne s’ajoute pas aux catégories à résoudre, car la ligne n’en a pas besoin.
- 2026-12-23 — La confirmation n’accepte que deux choix, envoyés avec `explicit: true` sous la clé de l’occurrence : `skip` ou `use_existing`. Une création, `reuse_created`, un choix sans `explicit` ou une ancienne clé par nom sont refusés avant toute écriture par `importPreferenceConflict`. `details` donne `line`, `preferredIndex` (à partir de zéro) et `name` pour chaque choix manquant. L’appartenance de la bouteille à la catégorie retenue est revérifiée dans la transaction, comme pour C-71.
- 2026-12-23 — Dans l’assistant, aucune action n’est active au départ et « Créer » n’est pas proposé. Si la catégorie de la ligne change, ou si la bouteille choisie a quitté la catégorie ou le stock après une actualisation, le choix est redemandé. Sans bouteille dans la catégorie, seul le retrait est possible.
- 2026-12-23 — Une préférence en conflit compte sous la catégorie du fichier dans la règle des références répétées de C-71. Une ligne Havana de Whisky demande donc un choix si une autre ligne préfère Havana de Whisky, comme toute répétition. Elle garde sa correspondance si la préférence désigne Havana de Gin.
- 2026-12-23 — Extensions de `touches`. `validation/cocktailImport.ts`, `generated.ts`, `importWizard.ts` et `tools.json` portent le nouveau champ de l’aperçu. `routes/cocktails.ts` décrit les deux choix et le nouveau refus. `locales/admin/`, `api.ts` et `refusalDetails.ts` nomment la ligne, la préférence et la bouteille en anglais et en français. Un seul instantané est actualisé, celui des outils MCP, pour ce champ.
- 2026-12-23 — Tests ciblés, sans navigateur. 12 tests de routes dans `routes/importPreferenceConflicts.test.ts` suivent le déplacement, l’export, l’aperçu et la confirmation. Contrôle négatif : avec le code de `5d976fbe`, 13 tests backend et 9 tests frontend échouent, l’aperçu répondant 400 au lieu de 200. Le parcours Playwright existant est étendu, sans appel API ajouté dans le test, mais il n’a pas encore été exécuté.
- 2026-12-23 — Stratégie proposée pour la phase finale, au signal du coordinateur. Avant : sur `5d976fbe`, capture du refus à l’aperçu en anglais et en français. Après : même fichier, retrait et remplacement au clavier seul (Tab, Entrée, Espace), focus conservé, textes complets et axe dans les deux langues, à 1280 px et 375 px sans débordement. Le parcours Playwright est ensuite lancé seul, puis avec tout le profil Chromium, pour comparer le total de requêtes à celui de la base. Enfin `verify.mjs` complet sur le dernier commit.
- 2026-12-23 — Constat hors périmètre, à attribuer par le coordinateur. Une bouteille ordinaire absente du stock, remplacée à la main par une bouteille déplacée ensuite, garde ce choix après l’actualisation. La liste ne contient plus la bouteille, mais l’assistant l’envoie encore. Le serveur refuse et rien n’est écrit. Le défaut vient de code antérieur à cette fiche.
- 2026-12-23 — Première CI navigateur sur `cc559d66` (run 51310754764) : échec du parcours étendu, 29 autres parcours Chromium et 14 mobiles réussis. Le test attendait les préférées dans l’ordre du fichier, que l’API ne garantit pas. Le parcours compare maintenant les identifiants exacts et leur nombre pour chaque ligne, sans leur ordre. L’ordre des lignes, leurs catégories et leurs quantités restent vérifiés. Le produit n’est pas modifié pour cela. Le pic mesuré est de 495 requêtes en 60 s pour Chromium, comme celui noté dans E-94, et de 227 pour le mobile. L’échec arrive après la dernière requête du parcours.
- 2026-12-23 — Relecture intermédiaire sur `cc559d66`, modifications demandées et transcrites dans la PR. L’assistant n’affirme plus qu’une catégorie est vide tant que la liste des bouteilles charge, s’actualise ou n’a pas pu être lue. Il affiche alors un texte neutre, l’alerte d’erreur reste et aucun choix n’est actif. Une liste vide en cache suit la même règle pendant l’actualisation et après son échec. Le message nomme la catégorie de la ligne comme celle du fichier, même si la destination a changé.
- 2026-12-23 — Les tests séparent deux refus. Un choix manquant donne `importPreferenceConflict` avec `details`. Une bouteille choisie puis déplacée donne `importBottleCategory` sans `details`. Les deux cas vont jusqu’à la nouvelle demande de choix, et le second jusqu’à l’import.
- 2026-12-23 — Le défaut des bouteilles ordinaires devient [E-102](E-102-stale-manual-substitute.md), identifiant attribué par le coordinateur. La fiche est ajoutée à `touches`. Une nouvelle sonde donne le même résultat avec les modules de `5d976fbe`, pour un déplacement et une suppression. Rien n’est corrigé ici.
- 2026-12-23 — Plan navigateur complété, qui remplace la stratégie du même jour. Rien n’est exécuté avant le signal du coordinateur.
  1. Fichier : créer la recette, déplacer la bouteille et exporter par l’application, puis importer ce fichier. Sur `5d976fbe`, relever le refus de l’aperçu. Sur la branche, importer une fois par retrait et une fois par remplacement.
  2. Clavier : Tab, Entrée et Espace pour les boutons. Dans la liste native, choisir avec les flèches et Entrée ou la frappe du nom, puis vérifier la valeur. `selectOption` ne prouve pas ce geste. Noter le système et le navigateur, car les touches en dépendent.
  3. Cas : catégorie sans bouteille, destination changée après le choix, bouteille déplacée après l’aperçu avec le vrai refus du serveur, puis actualisation et nouveau choix.
  4. Affichage : chaque état en anglais et en français, à 1280 et 375 px, avec des noms longs sans espace à 375 px. Vérifier l’absence de débordement, la visibilité du texte et des boutons dans la zone défilante, le contour du focus et axe.
  5. Limites à ne pas attribuer à C-86 : le focus sur `BODY` au changement d’étape relève d’E-87. Une ligne ordinaire repliée qui redemande un choix relève d’E-86. Une ligne en conflit est dépliée au départ, mais elle reste repliée si l’administrateur la replie.
  6. Requêtes : ces contrôles n’ajoutent aucun parcours à la suite et leurs requêtes sont comptées à part. Le pic en 60 s est de 499 pour Chromium et de 227 pour le mobile sur `4ad2ae31`. Il était de 495 pour Chromium sur `cc559d66`, dont la CI a échoué. La cause de l’écart est inconnue. Après l’intégration d’E-94, garder pour les validations `--targeted` et `--full` les comptes par parcours et par route de chaque profil complet, les requêtes sans réponse et le pic, puis retenir le maximum. Les deux validations se comparent si le code est identique et que seule la fiche change. Chaque profil reste à 500 au plus, sans aucun 429. Aucun lancement n’est ajouté pour l’instant.
- 2026-12-23 — Deuxième relecture intermédiaire sur `4ad2ae31`, favorable et transcrite dans la PR. À sa demande, le texte neutre porte maintenant sur la liste, pour ne pas faire croire à une rupture de stock : « La liste des bouteilles de la catégorie choisie pour cette ligne n’est pas disponible pour le moment. » Il reste exact pendant un chargement, une actualisation ou après un échec. Le comportement ne change pas.
- 2026-12-23 — La CI de `4ad2ae31` est verte du premier coup, avec 499 requêtes pour Chromium et 227 pour le mobile. Celle de `e0cc14ff`, qui n’en diffère que par cette phrase, ses tests et la fiche, donne 494 et 225. Le total varie donc d’un lancement à l’autre sans changement de comportement. Pour Chromium, l’écart est de cinq lectures du navigateur, 338 contre 333. Le client d’API en envoie 161 les deux fois. La cause reste inconnue. Le détail par parcours et par route de ces lancements figure dans leur résumé sur GitHub, qui demande une session et n’a pas été lu ici. Le journal des requêtes n’est joint qu’après un échec.
- 2026-12-23 — Essais navigateur avant et après, un seul lancement chacun, avec le même protocole, le même moteur et Chromium 159.0.8154.6 sur macOS. Avant, `c4235974` : terminé sans constat. Après, `3553c32d` : terminé avec huit constats et deux mesures indécises, 17 parcours réussis sur 17. Chaque côté a son propre stock, où l’application déplace la bouteille et exporte son propre fichier. Les fichiers des deux côtés sont identiques, à la date et à la partie aléatoire des noms près. Le plan nommait `5d976fbe` comme base. La base essayée est `c4235974`, dont le code d’import est identique. Le détail et les empreintes sont gardés hors dépôt.
  - **Avant.** L’application refuse le fichier qu’elle vient d’exporter : vraie réponse 400 de l’aperçu, en anglais et en français. Rien n’est importé.
  - **Après, avec les réponses du vrai serveur, dans les deux langues.** Le retrait et le remplacement sont enregistrés et relus. Une catégorie vide, essayée avec des noms longs, ne laisse que le retrait. Une autre destination redemande le choix. Ces deux scénarios s’arrêtent avant la confirmation. Une bouteille déplacée après l’aperçu donne un vrai refus 400 sans écriture. Après l’actualisation et un nouveau choix, l’import passe.
  - **Après, pannes simulées.** Liste des bouteilles en échec, avec des réponses 500 fabriquées, et liste en retard. L’assistant affiche le texte neutre et n’accepte que le retrait. Ces deux états ne prouvent pas le comportement lors d’une vraie panne.
  - **Clavier.** Espace pour le retrait dans son scénario principal, Entrée pour les autres boutons. La frappe du nom choisit la bonne option dans la liste native, 12 fois sur 12.
  - **Affichage.** Aucun débordement, aucun défaut axe sérieux ou critique, contour du focus entier sur les 16 mesures. Aucun des messages et boutons mesurés n’a de texte coupé. La liste native fermée n’entre pas dans cette mesure : à 375 px, elle coupe la fin de sa valeur.
  - **Hors de ces essais.** Deux conflits dans un fichier, une confirmation sans choix et un homonyme. Ces cas reposent sur les tests automatiques. Parmi eux, seul le cas de deux conflits, sur deux lignes, passe aussi dans Chromium, avec le parcours Playwright de la suite.
  - **Requêtes.** 91 avant et 275 après, au total comme au pic, sans 429. Elles sont comptées à part de la suite Playwright.
- 2026-12-23 — Les huit constats sont conservés, sans changer le seuil. Le coordinateur les juge non bloquants.
  - **Six sur le bouton « Retirer la préférence » à 375 px.** Il manque 0,4 à 0,6 px sur 30 après défilement, et le libellé n’est pas coupé. Deux sont observés, quatre viennent des états simulés. À vérifier dans [E-103](E-103-recipe-match-narrow-width.md).
  - **Deux sur Tab, un par langue, pour 62 trajets.** De la liste vers l’en-tête de la catégorie, l’arrêt 4 est `BODY`. D’après l’ordre de l’écran, il suit le dernier contrôle de la fenêtre. Tab y revient seul et atteint l’en-tête à l’arrêt 8. Aucun élément derrière la fenêtre n’a été relevé. La cause est inconnue, et l’essai de la base ne fait pas le tour de la fenêtre. Ce n’est pas la perte de focus au changement d’étape d’[E-87](E-87-wizard-step-focus.md), relevée à part à l’ouverture de l’étape, après le refus et après l’actualisation. Reprendre ce contrôle de Tab avec E-87.
- 2026-12-23 — Limites des essais. Les flèches n’ont choisi aucune option, dans les deux langues : mesure indécise, sans cause établie. Le choix au clavier n’est donc prouvé que par la frappe. L’essai ne couvre que Chromium sur macOS, et Playwright donne le fichier sans la fenêtre du système. Sur la base, seul le premier des deux fichiers de chaque langue a été importé.
- 2026-12-23 — Intégration de develop par une fusion sans conflit, `d39a5097`, qui apporte C-77 (`2fcd30d0`). Paire mesurée : `c4235974` et `3553c32d`. Paire intégrée : `2fcd30d0` et `d39a5097`. Hors documentation, le changement de cette branche est identique à l’octet près dans les deux paires, et les fichiers de l’import n’ont pas bougé. La fusion n’apporte que les huit fichiers de C-77, dont le parcours `availability-warnings`. Aucune dépendance, aucun style et aucune aide e2e ne change.
- 2026-12-23 — C-77 change le calcul des portions quand une recette nomme aussi une bouteille de la catégorie sur une ligne BOTTLE. Les recettes des essais n’ont que des lignes CATEGORY. D’après le code, leur calcul reste donc le même. Les essais n’ont pas été rejoués sur la fusion : ils valent pour la première paire, et cette comparaison les relie à la seconde.
- 2026-12-23 — Extension de `touches` à deux fiches de suivi, identifiants réservés par le coordinateur, sans correction ici. [E-103](E-103-recipe-match-narrow-width.md) porte sur la lisibilité à petite largeur et les guillemets isolés, [E-104](E-104-settled-row-red-status.md) sur le rouge d’une ligne déjà résolue. Les textes de C-86 gardent les espaces ordinaires du fichier `fr.json`.
- 2026-12-23 — CI de `177c106b`, verte du premier coup : CI 51338799556, Smoke 51338799405 et E2E 51338799428. 30 parcours Chromium avec 483 requêtes et 14 parcours mobiles avec 200, au total comme au pic, toutes avec une réponse et sans 429. Lignes modifiées couvertes : 16 sur 16 en backend, 28 sur 28 en frontend. Cette tête ne diffère de la fusion `d39a5097` que par trois fiches.
- 2026-12-23 — Relecture intermédiaire des essais, favorable et transcrite dans la PR. Elle porte sur la paire mesurée. Ses précisions sont reportées ici, dans E-103 et dans E-104, sans changer le produit.
- 2026-12-23 — `verify.mjs C-86 --targeted` réussi sur `a944cddb`, base `2fcd30d0`, lancé une seule fois sur un arbre propre. 29 commandes sur 29 : 2 571 tests backend, 2 349 tests frontend et 384 tests Node, aucun ignoré, le Smoke, 30 parcours Chromium et 14 mobiles. `a944cddb` n’ajoute que trois fiches à `177c106b`.
- 2026-12-23 — Requêtes de ce ciblé, total égal au pic : 486 pour Chromium et 201 pour le mobile, sans 429, sous le plafond de 500 par profil. Une requête mobile, une lecture de carte publique, a été fermée par le navigateur avant la réponse (499). Elle est comptée et son parcours réussit. `keep` a accepté et gardé hors dépôt le rapport et les comptes des deux profils. Les 91 et 275 requêtes des essais avant et après n’entrent pas dans ces chiffres.
- 2026-12-23 — Exclus du ciblé : audit, build, budgets et couverture des deux paquets, images multiplateformes.
- 2026-12-23 — Quatre chemins modifiés sont hors `touches`. Ce sont des tests associés, admis par les règles du plan : `importPreferenceConflicts.test.ts` pour les tests de routes demandés, `cocktailImport.test.ts` pour le test à adapter, `api.test.ts` et `refusalDetails.test.ts` pour deux fichiers déjà dans `touches`.
- 2026-12-23 — Portée des preuves. Les essais avant et après valent pour `c4235974` et `3553c32d`. Le ciblé vaut pour le code intégré avec C-77. Le changement de cette fiche est identique dans les deux, hors documentation. Les huit constats, les flèches indécises et les limites des essais restent valables.
- 2026-12-23 — Suivis laissés ouverts : la valeur coupée dans la liste native fermée à 375 px, l’écart du bouton et les guillemets dans E-103, la couleur dans E-104, le choix d’une bouteille ordinaire devenue inutilisable dans E-102, et le passage de Tab par `BODY` à revoir avec E-87.
- 2026-12-23 — Critères cochés, fiche terminée. `verify.mjs C-86 --full` et la relecture indépendante restent à faire sur ce commit. Leur bilan sera consigné dans la PR.
