---
id: E-102
title: "Redemander un choix quand la bouteille de remplacement n’est plus utilisable"
phase: E
lane: frontend
criticite: basse
effort: S
status: review
owner: agent
depends_on: [C-86]
touches: [frontend/src/components/import/recipeBottleChoices.ts, frontend/src/components/import/recipeBottleChoices.test.ts, frontend/src/components/import/ImportCocktailWizard.test.tsx, frontend/src/components/import/ImportCocktailWizard.tsx, frontend/src/components/import/ImportEntityRow.tsx, frontend/src/components/import/ImportStepConfirm.tsx, frontend/src/components/import/ImportStepResolve.tsx, frontend/src/components/import/ImportStepResolve.test.tsx, frontend/src/components/import/useImportReferenceLists.ts, frontend/src/components/import/entitySelection.ts, frontend/src/components/import/entitySelection.test.ts, frontend/src/components/import/importCocktailReducer.ts, frontend/src/components/import/importCocktailReducer.test.ts]
sources: []
branch: fix/E-102-stale-manual-substitute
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
- 2026-12-27 — Avant correction, sur `b673846d`, Chromium 159 affiche Dorado (n° 42) après le déplacement de Clairin (n° 43) vers Gin ou sa suppression. Le badge de Maison indique « À créer » et Suivant reste actif. Le résumé affiche Clairin dans Gin après le déplacement et « ? » après la suppression. Dans les deux cas, la deuxième confirmation renvoie le n° 43.
- 2026-12-27 — Sur `3744b2c8`, tant que le stock s’actualise, le choix reste Clairin. Si la liste chargée l’exclut, le badge passe à « Choix requis », la liste revient à son invitation et Suivant est désactivé. L’action « Utiliser existant » sans identifiant empêche le retour de la création automatique quand on édite une autre ligne. Après le choix de Dorado, le badge indique « Choix effectué » et la confirmation envoie uniquement le n° 42 pour cette ligne.
- 2026-12-27 — Extensions de `touches` dans l’assistant de recettes. `entitySelection.ts` accorde le badge et la liste au choix manuel, même s’il ne reste qu’une option. `ImportCocktailWizard.tsx` oublie l’identifiant perdu pour les lectures suivantes et revient aux choix si le stock arrive sur le résumé. `importCocktailReducer.ts` empêche une nouvelle correspondance de remplacer d’office le substitut de la même référence. Le test du réducteur reproduit le passage du n° 40 choisi au n° 1 proposé avant cette correction. Tests associés ajoutés, sans changement de l’API, de C-71 ni des actions de C-86.
- 2026-12-27 — Huit essais Chromium par version, en français et en anglais, avec un fichier JSON synthétique. Pour chaque changement, le stock arrive en premier à 1 280 px et l’aperçu en premier à 375 px. Après correction, aucun débordement horizontal de la page et aucune violation signalée par axe dans la fenêtre au moment du choix requis. Playwright sélectionne les options. Les tests de composant couvrent aussi le second élément d’un lot, une autre bouteille, une contenance modifiée et un échec de lecture.
- 2026-12-27 — Sur `3744b2c8`, les 319 tests ciblés de l’import et les 2 647 tests du frontend passent avec deux workers. Couverture de 99,58 % des lignes, dont les 22 lignes modifiées mesurées. Types, lint, format, build et contrôles CSS réussis. Chargement public de 139,87 ko gzip sur 140.
- 2026-12-27 — Phase locale en relecture. Tous les refus sont simulés, dans Chromium comme avec MSW. Le déplacement suit le contrat 400 `importBottleCategory` sans détails, la suppression le contrat 400 `importUnresolved` avec la ligne, le type et le nom de la référence. Les réponses et l’absence d’écriture du vrai serveur restent à vérifier au créneau de pile, avant la validation complète et la publication.
- 2026-12-27 — Relecture de `0dcf8655`. Les tests et Chromium confirment les trois défauts. Sur une deuxième actualisation, Maison revenait à une création de 700 ml ou au n° 45 proposé. Une perte constatée pendant l’envoi ou sur l’erreur pouvait être oubliée à la lecture suivante. Un ancien candidat simple ou ambigu restait dans la liste malgré le stock chargé. Ces deux derniers chemins permettaient de renvoyer le n° 43. Le test de catégorie réaffectée retrouve aussi la création à la place du choix valable. Le succès et la recette suivante restaient acquis, mais le résumé en cours pouvait afficher « ? ».
- 2026-12-27 — Sur `cfc0c154`, le réducteur suit le remplacement par occurrence à partir de la destination affichée. Un changement volontaire de destination efface toujours les choix concernés. Une perte avérée retire uniquement les identifiants perdus, même sur l’erreur ou pendant l’envoi. Le résumé en cours garde les données envoyées. Extension de `touches` à `ImportEntityRow.tsx` pour transmettre à la sélection l’état de chargement déjà disponible et ne plus réintroduire un ancien candidat dans les options d’un choix manuel. Aucun changement de contrat, de C-71 ou de C-86.
- 2026-12-27 — Vingt parcours Chromium simulés par version, en français et en anglais, avec captures et comparaison des corps envoyés. Les huit cas initiaux passent toujours. Les douze autres couvrent deux actualisations, la perte pendant l’envoi ou l’erreur suivie d’une lecture retardée puis échouée, et les candidats périmés simples ou ambigus. Après correction, la liste revient à son invitation et Suivant reste bloqué jusqu’au choix explicite. Les fichiers de lot des tests MSW comportent désormais les lignes des aperçus, une préférence en conflit retirée, une contenance modifiée et un autre choix. Le succès retenu conserve le résumé et passe à la recette suivante.
- 2026-12-27 — Sur `cfc0c154`, les 331 tests ciblés et les 2 659 tests frontend passent, avec 99,58 % des lignes et 42 lignes modifiées couvertes sur 42. Types, lint, format, build, contrôles CSS et budget public de 139,87 ko gzip sur 140 réussis. La vérification de disponibilité est isolée dans `isBottleLost`. Selon le barème du dépôt, le calcul principal revient de 12 à 10. Les refus restent simulés. Le plan privé du créneau de pile ajoute une création avant la ligne refusée afin de vérifier son annulation. Nouvelle relecture, refus réels, validation complète et publication restent à faire.
- 2026-12-27 — Deuxième relecture, sur `d7e22cef`. L’aperçu propose deux Maison, 31 et 32. Si le stock antérieur ne connaît que 31, cliquer sur 32 fait disparaître 32 et rétablit l’invitation. Avec un cache initial vide, la liste disparaît. Le cas des deux préférences de C-71 échoue aussi. À l’inverse, si une lecture réussie écarte 32, le seul ancien aperçu peut le proposer à nouveau pendant une lecture retardée ou échouée. Après sélection manuelle, le POST envoie alors 32.
- 2026-12-27 — Sur `4d6d33b4`, l’assistant conserve le compteur des mises à jour réussies du stock au départ de la demande d’aperçu. Les candidats de l’aperçu complètent le cache antérieur. Une lecture réussie depuis cette demande tranche, même si les données sont identiques au cache ou si la lecture suivante échoue. Le calcul ne compare pas les heures de fin des deux requêtes. Extensions de `touches` à `useImportReferenceLists.ts` pour relever le compteur TanStack Query indépendamment de `areBottlesKnown`, à `ImportStepResolve.tsx` pour transmettre la même information à la ligne et à son test pour renseigner cet état. Les préférences en conflit de C-86 gardent leur règle. Aucun changement de contrat.
- 2026-12-27 — Dix nouveaux parcours Chromium simulés avant et après, en français et en anglais, avec un cache vide, un seul homonyme, deux préférences, un déplacement ou une suppression. Le choix de 32 reste visible et transmis explicitement. Après une perte attestée, la liste ne propose plus 32. Suivant reste bloqué pendant l’attente, après le premier 500 sans alerte et après les deux reprises avec alerte. Le nouveau choix de 31 est transmis seul. Les vingt autres parcours rejoués conservent leurs 48 POST. Le plan privé du créneau de pile ajoute un témoin C-71 distinct des deux refus. Aucun de ces parcours serveur n’a été exécuté.
- 2026-12-27 — Sur `4d6d33b4`, trois passages des 11 tests ciblant les candidats, 340 tests d’import et 2 668 tests frontend réussis. Couverture de 99,58 % des lignes et de 50 lignes modifiées sur 50 mesurées. Types, lint, format, build, contrôles CSS et budget public de 139,88 ko gzip sur 140 réussis. Nouvelle relecture, pile isolée, vérification complète et publication restent à faire.
- 2026-12-27 — Troisième relecture, sur `b5aa53c0`. Douze tests MSW échouent et Chromium reproduit les écarts. Un GET initial déjà engagé, vide ou limité à 31, retire 32 avant ou après le choix, même avec deux préférences. Après deux retours au fichier, la liste revient à son invitation alors que le badge indique « Choix effectué », le résumé « ? » et le POST 32. Le renommage et la suppression ne déclenchent aucune relecture. Avec un cache indiquant 32 dans Gin et l’aperçu dans Rhum, le résumé affiche encore l’ancien nom dans Gin.
- 2026-12-27 — Sur `4e56dcd5`, le suivi local numérote les demandes de stock à leur départ et ne retient que celles qui aboutissent. L’actualisation après refus inclut sa propre relecture dans les deux ordres de réponse. Un test supplémentaire a montré qu’une simple invalidation pouvait réutiliser le GET initial encore ouvert. Le contrôle annule ce GET avant de relire. Le réducteur garde par occurrence le libellé du substitut issu de l’aperçu. Si l’aperçu suivant ne le retrouve plus lors du retour au fichier, le contrôle du stock distingue le renommage de la suppression. Extension de `touches` à `ImportStepConfirm.tsx` pour retrouver le nom et la catégorie avec la même sélection que dans la liste. Aucune donnée de suivi ou de présentation ajoutée à la confirmation.
- 2026-12-27 — Vingt-quatre paires Chromium simulées en français et en anglais. Le GET initial retenu laisse 32 disponible et le POST confirme 32 ou les deux préférences 32 et 31. Le renommage actualise le libellé. Après suppression, Suivant reste bloqué jusqu’au choix explicite de 42. Pendant la lecture, après le premier 500 et après les deux reprises, le choix reste identifiable en cas de panne. Les trente autres parcours conservent leurs 58 confirmations. Le protocole privé du créneau de pile compare désormais les deux options natives à l’aperçu et contrôle aussi le nom et la catégorie dans le résumé.
- 2026-12-27 — Sur `4e56dcd5`, deux passages des 13 nouveaux tests, 353 tests d’import et 2 681 tests frontend réussis. Couverture de 99,57 % des lignes et de 88 lignes modifiées sur 89 mesurées. Types, lint, format, build, contrôles CSS et budget de 139,88 ko gzip sur 140 réussis. Relecture, refus sur pile isolée, vérification complète et publication restent à faire.
- 2026-12-27 — Quatrième relecture, sur `957374a2`. Six tests MSW échouent sur huit. Pendant l’actualisation après refus, revenir au fichier puis demander un nouvel aperçu de Maison neutralise le GET déjà engagé. Chromium confirme le décalage après déplacement ou suppression de Clairin. Invitation vide, badge effectué, Suivant actif et résumé « ? » permettent de renvoyer 43. Si le GET arrive au résumé, celui-ci reste ouvert. Même défaut après échec de l’aperçu puis Réessayer. MSW le retrouve aussi si la relecture du cache est en cours à l’ouverture.
- 2026-12-27 — Sur `8f28f8eb`, l’assistant distingue l’absence de données, une lecture réussie engagée avant l’aperçu et une lecture réussie engagée depuis. Le calcul utilise les mêmes options que la liste et le résumé. Le stock peut ainsi invalider 43 sans évincer 32 fourni par l’aperçu plus récent. La dernière lecture réussie compte même si une autre échoue dans le même rendu. Aucun compteur, GET ou mécanisme de reprise ajouté. Avec 31 et 32 au troisième aperçu, 32 reste choisi sans relecture. Avec 31 et 33, une seule relecture vérifie la perte et l’essai choisit ensuite 31. Le réducteur est testé sur deux occurrences et le passage à la recette suivante.
- 2026-12-27 — Quatorze paires Chromium simulées en français et en anglais. Quand le contrôle constate la perte, l’assistant revient aux choix si nécessaire. L’invitation, le badge requis et Suivant bloqué imposent un choix explicite. Seul 42 est alors confirmé. Si 43 reste compatible ou si la lecture échoue, 43 reste identifiable. Le premier 500 est distingué de l’alerte après les deux reprises. Les 54 parcours précédents conservent les mêmes états, résumés et 82 POST.
- 2026-12-27 — Sur `8f28f8eb`, deux passages des 11 nouveaux cas de composant, 366 tests d’import et 2 694 tests frontend réussis. Couverture de 99,59 % des lignes et de 88 lignes modifiées sur 88 mesurées. Types, lint, format, build, contrôles CSS et budget de 139,87 ko gzip sur 140 réussis. Relecture, refus sur pile isolée, vérification complète et publication restent à faire.
- 2026-12-27 — Après contrôle des références et des chemins, renommage sans forcer de la branche locale non publiée en `fix/E-102-stale-manual-substitute`. Fusion locale `9d9ceaf6` de la base `8a8381f4` avec la tête relue `2265258b`. Aucun fichier commun avec les changements d’E-100 et E-112. L’actualisation des recettes garde ses reprises habituelles sur erreur.
- 2026-12-27 — Cinquième relecture, reproduite sur `9d9ceaf6`. Sept échecs sur huit tests ciblés. Après réaffectation de Rhum 10 vers Gin 11, Clairin 43 choisie dans Gin devient Maison 43 dans Rhum. Après le refus simulé et un retour au fichier pendant le contrôle, une correspondance simple ou ambiguë du fichier réintroduit 43 dans la liste de Gin. Suivant reste actif ou le résumé reste ouvert. Le second POST renvoie 43 pour la destination 11.
- 2026-12-27 — Sur `4ba25a85`, la sélection applique le même filtre de destination au stock, aux correspondances et au substitut mémorisé. Le test du réducteur fournit désormais une bouteille dans la catégorie de sa référence au lieu de la catégorie par défaut de la fabrique. Dix paires Chromium simulées en français et en anglais. Dans les huit cas de perte, la liste revient à son invitation, le badge indique « Choix requis » et Suivant est bloqué, avec retour aux choix depuis le résumé. Seul 42 est envoyé après sélection explicite, toujours vers Gin 11. Les deux témoins compatibles gardent 43 dans Gin. Les 68 parcours précédents gardent les mêmes états, résumés et 110 POST.
- 2026-12-27 — Deux passages des huit nouveaux tests, les 392 tests d’import et les 2 771 tests frontend réussissent. Couverture de 99,61 % des lignes et de 92 lignes modifiées sur 92 mesurées. Format, types, lint, build et deux CSS contrôlés. JavaScript public de 139 987 octets gzip à l’intégration puis 139 978 sur 140 000 après correction. Précache de 20 fichiers sans code administrateur. Les essais sur pile, la vérification complète, la publication et la relecture finale restent à faire.
