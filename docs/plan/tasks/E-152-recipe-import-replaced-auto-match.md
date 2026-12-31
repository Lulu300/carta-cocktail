---
id: E-152
title: "Redemander un choix si une autre bouteille ou une création remplace la correspondance affichée au résumé d’import"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [E-149]
touches: [frontend/src/components/import/ImportCocktailWizard.tsx, frontend/src/components/import/ImportCocktailWizard.test.tsx, frontend/src/components/import/importCocktailReducer.ts, frontend/src/components/import/importCocktailReducer.test.ts, frontend/src/components/import/recipeBottleChoices.ts, frontend/src/components/import/recipeBottleChoices.test.ts, frontend/src/components/import/entitySelection.ts, frontend/src/components/import/entitySelection.test.ts, frontend/src/components/import/ImportEntityRow.test.tsx, e2e/tests/recipe-import.spec.ts]
sources: []
branch: feature/E-152-recipe-import-replaced-auto-match
pr: 519
---

## Contexte

Après un refus, l’assistant actualise en parallèle l’aperçu de la recette et la liste des bouteilles. Si l’administrateur a réaffecté une catégorie du fichier, l’assistant recalcule les propositions automatiques avec la liste reçue. L’administrateur peut atteindre le résumé avant l’arrivée de cette liste.

[E-149](E-149-recipe-import-lost-auto-match.md) traite la liste tardive qui rend la correspondance ambiguë. Il manque alors un choix. Ici, l’assistant dispose encore d’une proposition complète, mais elle diffère de celle que l’administrateur a pu lire. Le propriétaire demande un retour aux correspondances et un choix explicite sur la ligne modifiée, que le remplacement propose une autre bouteille ou une création.

## Problème constaté

Le 31 décembre 2026, essais avec l’assistant en anglais sous jsdom et des réponses simulées, sur la base `ddcabbc6` et sur E-149 `d716cd60`. Mojito est importé, puis Punch est refusé. Pour Punch, Cane est affectée à Rhum n° 10, Maison est reconnue comme n° 1 et Reserve doit être créée à 800 ml. Après actualisation, l’aperçu arrive en premier. Le résumé affiche Maison n° 1 et le focus est sur Confirmer. La liste des bouteilles arrive ensuite, sans envoi en cours.

| Maison dans la liste reçue | Résumé après réception, avant tout geste | Après une nouvelle pression sur Entrée |
| --- | --- | --- |
| n° 2 seule | La même ligne affiche le n° 2. Confirmer reste actif et garde le focus. | Un envoi, où seul l’identifiant de Maison change, de 1 à 2. |
| Aucune | Maison passe dans les créations, sans contenance affichée. Confirmer reste actif et garde le focus. | Un envoi qui demande de créer Maison dans Cane, réaffectée à Rhum, à 700 ml et 100 %. |
| n° 1 seule, témoin | Inchangé. | Un envoi identique au précédent. |

Les résultats sont les mêmes sur les deux révisions. Le comportement existait donc avant E-149.

**Aucun envoi automatique.** Dans les trois cas, le nombre de confirmations reste à deux après l’arrivée de la liste. La troisième part seulement sur une nouvelle pression sur Entrée. Un administrateur qui a lu le n° 1 peut donc confirmer au clavier une autre proposition, sans que l’assistant lui ait signalé le changement.

**Contrôle distinct sur Express et SQLite.** Les corps capturés ont été envoyés sans modification au serveur de `ddcabbc6`.

| Stock du serveur | Proposition automatique envoyée | Résultat |
| --- | --- | --- |
| n° 2 seule | n° 2 | 201, Punch lié au n° 2 |
| Aucune Maison | Création | 201, Maison créée à 700 ml et 100 %, puis liée à Punch |
| n° 1 seule | n° 1 | 201, Punch lié au n° 1 |
| n° 1 seule | Création | 400, rien n’est écrit |
| n° 1 et n° 2 | n° 2 | 400, rien n’est écrit |

Le serveur vérifie que la proposition correspond au stock du moment. Il ne peut pas savoir qu’une autre était affichée auparavant.

**Déjà couvert par E-149.** Si la liste reçue contient les n° 1 et 2, E-149 ramène aux correspondances, demande un choix et bloque Suivant. Conserver ce traitement de l’ambiguïté.

**Non vérifié lors du constat.** L’affichage français, un navigateur réel et l’annonce du changement par un lecteur d’écran.

## Ce qu'il faut faire

1. Au résumé, comparer pour chaque occurrence la bouteille reconnue automatiquement et la proposition recalculée après la lecture du stock. Si aucun envoi n’est en cours, revenir aux correspondances de la même recette quand une autre bouteille unique ou une création remplace la bouteille affichée.
2. Signaler sur la ligne modifiée qu’un choix est requis. Garder le même dialogue et placer le focus sur la section nommée des correspondances selon [E-87](E-87-wizard-step-focus.md). La nouvelle proposition reste disponible sans être validée par le simple retour.
3. Maintenir Suivant désactivé et empêcher tout nouvel envoi tant que l’administrateur n’a pas choisi sur cette ligne, même après modification des autres lignes ou recalcul des propositions. Vérifier aussi ce point avant de lancer la confirmation. Après un choix valide et une fois les autres dépendances résolues, permettre de rejoindre le résumé puis de confirmer par un geste distinct.

## Critères d'acceptation

- [x] En français et en anglais, si le stock reçu ne contient que Maison n° 2, le résumé au repos revient aux correspondances de Punch. L’administrateur doit choisir sur la ligne Maison avant de poursuivre, même pour accepter le n° 2.
- [x] Le même retour et le même blocage s’appliquent en l’absence de Maison. La création proposée à 700 ml et 100 % exige elle aussi un choix volontaire.
- [x] Au clavier comme à la souris, la section des correspondances reçoit le focus dans le même dialogue. La ligne modifiée est identifiable, accessible et signalée comme à choisir. Ni la réception du stock, ni le focus, ni l’ouverture de la ligne ou de la liste ne valent choix.
- [x] Suivant reste désactivé avant le choix sur Maison, y compris après une saisie sur une autre ligne. Aucun POST de confirmation ne part au retour, au choix ou au passage au résumé. Seule une nouvelle confirmation volontaire déclenche un envoi.
- [x] Le nouveau résumé et le corps envoyé reprennent le choix effectué pour la bonne occurrence. Le marqueur `explicit` suit le contrat existant. Aucun choix automatique ne reçoit `explicit: true` du seul fait du changement.
- [x] Cane reste affectée à Rhum n° 10. Reserve conserve ses 800 ml, les autres choix et saisies sont préservés, et Mojito conserve son résultat dans le lot.
- [x] Une proposition inchangée, notamment le n° 1 toujours seul, conserve le résumé, le focus et le corps envoyé. En présence des deux homonymes, le choix reste obligatoire selon E-149.
- [x] Une confirmation en cours conserve le résumé et le corps soumis jusqu’à la réponse. La lecture du stock ne provoque aucun retour pendant l’envoi, aucune annulation ni aucun renvoi. Le traitement du succès ou du refus reste inchangé.

## Tests à ajouter ou adapter

- Dans `ImportCocktailWizard.test.tsx`, étendre `refreshPunch` au seul n° 2 et à la liste vide. Après le refus de Punch, libérer l’aperçu en premier. Atteindre le résumé avec le n° 1 et le focus sur Confirmer, puis libérer le GET du stock. Vérifier la liste effectivement reçue, le retour, le focus avant tout geste, la ligne et Suivant désactivé. Le compteur reste à deux confirmations.
- Dans les deux cas, vérifier que l’ouverture de la ligne et une modification de Reserve ne valident pas Maison. Rétablir Reserve à 800 ml. Choisir volontairement le n° 2 ou la création proposée sur la ligne Maison, contrôler Suivant puis le nouveau résumé. Capturer l’unique troisième POST après confirmation distincte et comparer le JSON complet à celui de Punch refusé. Vérifier la clé `0` de `bottleOccurrences`, l’identifiant ou les données de création, le marqueur correspondant au geste réel, la clé `1` de Reserve et le bilan du lot.
- Couvrir dans les tests de l’état de l’assistant, du calcul des propositions et de la sélection le maintien du choix requis par occurrence après recalcul. Vérifier l’accord entre l’en-tête de ligne, les commandes et le décompte. Conserver les témoins d’une proposition inchangée et des deux homonymes d’E-149.
- Livrer aussi le stock modifié pendant une confirmation retenue. Contrôler le maintien du résumé soumis, les corps et le nombre d’envois, puis le traitement des réponses simulées 400 et 201.
- Vérifier les deux remplacements en français et en anglais, au clavier et à la souris. Dans `recipe-import.spec.ts`, ajouter un seul passage au clavier au parcours existant du lot, avec la lecture du stock retenue jusqu’au résumé. Contrôler le focus avant toute touche, le blocage, le choix sur la ligne puis la confirmation distincte.

## Points d'attention

- Commencer après la fusion d’E-149. Son décompte détecte les choix incomplets. Une autre bouteille unique et une création par défaut peuvent toutes deux être complètes. Comparer à ce qui était affiché au résumé et garder le choix requis sur la seule occurrence concernée, sans le reporter sur une autre recette.
- Le choix explicite demandé par le propriétaire est un geste de l’administrateur sur la ligne. Le champ `explicit` du corps décrit le choix manuel selon les règles par occurrence de [C-71](C-71-recipe-import-identity.md) et [C-83](C-83-recipe-import-bottle-resolution.md). Conserver le traitement des actions manuelles existantes. Ne jamais ajouter ce marqueur à la réception du stock ou au retour aux correspondances. Aucun changement d’API ou de serveur, aucun nouveau test serveur.
- Préserver les choix manuels d’[E-102](E-102-stale-manual-substitute.md), les réutilisations d’[E-126](E-126-invalidated-reuse-apparent-choice.md), les autres entités et les envois en cours. Ne pas imposer une attente générale du stock.
- Coordonner avec [E-86](E-86-folded-row-required-choice.md), [E-103](E-103-recipe-match-narrow-width.md) et [E-116](E-116-mixed-recipe-zip.md), qui touchent au même assistant. Aucune n’est un prérequis.

## Journal

- 2026-12-31 — Constat fait pendant la vérification d’E-149, sur `ddcabbc6` et `d716cd60`. Quatre scénarios sous jsdom par révision et cinq essais sur Express et SQLite avec des données synthétiques. Aucun navigateur.
- 2026-12-31 — La décision du 30 décembre dans E-149 vise la correspondance devenue ambiguë. Elle ne dit rien d’une proposition complète qui en remplace une autre.
- 2026-12-31 — La coordination vient d’interroger le propriétaire. Au résumé et sans envoi en cours, que faire quand Maison n° 1 est remplacée par le seul n° 2, ou par une création à 700 ml ? Trois options soumises : revenir aux correspondances et signaler la ligne dans les deux cas, y revenir uniquement pour une création, ou garder le résumé mis à jour avec Confirmer actif. Réponse attendue.
- 2026-12-31 — **Condition de reprise.** Attendre que le propriétaire précise la conduite à tenir pour chacun des deux remplacements. Pour chaque cas où il demande un retour aux correspondances, il doit aussi préciser si un choix explicite est requis avant de pouvoir continuer ou si Suivant reste actif avec la nouvelle proposition. Une fois ces réponses consignées au Journal, adapter la fiche et la passer à `todo` et `owner: agent`. Le code attend aussi la fusion d’E-149.
- 2026-12-31 à 11 h (Paris) — Première réponse du propriétaire. « Revenir aux correspondances et signaler la ligne modifiée dans les deux cas (recommandé) ».
- 2026-12-31 à 11 h (Paris) — Deuxième réponse du propriétaire. « Exiger un choix explicite sur la ligne modifiée dans les deux cas (recommandé) ».
- 2026-12-31 — Condition de reprise remplie. La fiche passe à `todo` et `owner: agent`. L’implémentation attend la fusion d’E-149. Ajout à `touches` de `importCocktailReducer.ts`, `recipeBottleChoices.ts` et `entitySelection.ts` avec leurs tests et celui de `ImportEntityRow` pour suivre la proposition affichée, maintenir le choix requis après recalcul et distinguer à l’écran une suggestion d’un choix effectué.
- 2026-12-31 — Début sur `9010c44a`, E-149 fusionnée. Les deux réponses du propriétaire s’appliquent telles quelles.
- 2026-12-31 — Tests d’abord, sur `7af63e29`. Les huit essais de remplacement (n° 2 seul ou aucune Maison, en français et en anglais, au clavier et à la souris) échouent parce que le résumé reste affiché. Les treize témoins du même groupe passent, dont le n° 1 toujours seul, les deux homonymes et les six réponses 400 ou 201 retenues pendant l’envoi.
- 2026-12-31 — Correction dans `1bdb5fa7`. L’assistant retient les choix de bouteilles affichés au résumé au repos. Si une bouteille reconnue automatiquement cède la place à une autre ou à une création, il revient aux correspondances et note l’occurrence. La nouvelle proposition reste offerte, sans bouton enfoncé ni liste préremplie, et reste incomplète jusqu’au choix sur la ligne. Le décompte de Suivant et le contrôle avant l’envoi la bloquent donc sans règle supplémentaire. Le marqueur `explicit` ne vient que du geste.
- 2026-12-31 — Périmètre inchangé. Une création affichée puis remplacée par une bouteille reconnue ne ramène pas aux correspondances. Après un refus reçu pendant que le stock changeait, Réessayer montre la nouvelle proposition avec Suivant actif, comme avant.
- 2026-12-31 — Sur `38ca45f2`, 405 essais de dix fichiers passent avec un seul worker, ainsi que les types du frontend et d’e2e, le lint du dossier et le format.
- 2026-12-31 — Le parcours Playwright du lot reçoit une troisième recette et un seul passage au clavier, où une autre bouteille remplace la correspondance. Il est typé et reste à exécuter, tout comme la mesure de son coût en requêtes. Restent aussi les vérifications ciblée et complète, la PR et la relecture indépendante. Les critères restent ouverts.
- 2026-12-31 — PR #519 vers `develop`. Après intégration de #517 et #518 sur `491408ab`, les onze chemins d’E-152 sont identiques à ceux de `0f77f254`. Le code et les essais de `38ca45f2` n’ont pas changé depuis.
- 2026-12-31 — Le ciblé de `f13b3289` propre passe les 23 commandes sans chemin hors périmètre, dont 597 essais Node, 3 696 essais frontend à quatre workers, deux passages Smoke et 88 exécutions Playwright. Il exclut la couverture, le build et les contrôles frontend dédiés, le paquet backend, la qualité et les builds multiplateformes.
- 2026-12-31 — Premier passage réel de la troisième recette, sur pile isolée, en anglais et au clavier. Sour perd sa bouteille, remplacée par une homonyme de même catégorie. L’assistant revient aux correspondances, bloque Suivant, puis envoie le choix fait sur la ligne. Les cinq confirmations répondent dans l’ordre 201 pour Water, 400 puis 201 pour Punch, 400 puis 201 pour Sour. Le parcours prend 4,9 s et 44 départs, dont 37 du navigateur, contre 2,9 à 3,1 s et 32 départs dont 28 avant l’ajout. `chromium-main` compte 479 départs et garde 121 places sur 600. Les trois autres piles en gardent au moins 391. Aucun 429 ni départ hors fenêtre.
- 2026-12-31 — Restent prouvés sous jsdom seulement, avec des réponses simulées, le remplacement par une création, le français, la souris, le témoin inchangé et les réponses retenues pendant l’envoi. Aucun lecteur d’écran ni autre moteur. Les deux comportements notés plus haut restent inchangés.
- 2026-12-31 — Clôture documentaire. Le rapport complet, la CI et la relecture indépendante de ce commit seront consignés dans la PR.
