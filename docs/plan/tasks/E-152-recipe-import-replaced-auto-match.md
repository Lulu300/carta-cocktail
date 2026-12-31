---
id: E-152
title: "Décider de la suite quand une autre proposition complète remplace la bouteille affichée au résumé d’import"
phase: E
lane: frontend
criticite: basse
effort: S
status: blocked
owner: mixed
depends_on: [E-149]
touches: [frontend/src/components/import/ImportCocktailWizard.tsx, frontend/src/components/import/ImportCocktailWizard.test.tsx, e2e/tests/recipe-import.spec.ts]
sources: []
branch:
pr:
---

## Contexte

Après un refus, l’assistant actualise en parallèle l’aperçu de la recette et la liste des bouteilles. Si l’administrateur a réaffecté une catégorie du fichier, l’assistant recalcule les propositions automatiques avec la liste reçue. L’administrateur peut atteindre le résumé avant l’arrivée de cette liste.

[E-149](E-149-recipe-import-lost-auto-match.md) traite la liste tardive qui rend la correspondance ambiguë. Il manque alors un choix. Ici, la nouvelle proposition est complète et aucun choix ne manque.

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

**Déjà couvert par E-149.** Si la liste reçue contient les n° 1 et 2, E-149 ramène aux correspondances, demande un choix et bloque Suivant. Ce cas ne fait pas partie de la décision attendue ici.

**Non vérifié.** L’affichage français, un navigateur réel et l’annonce du changement par un lecteur d’écran.

## Ce qu'il faut faire

1. Obtenir la décision du propriétaire pour deux cas, au résumé et sans envoi en cours. Le n° 1 est remplacé par le seul n° 2, ou par une création à 700 ml.

| Option | n° 1 remplacé par le seul n° 2 | n° 1 remplacé par une création à 700 ml |
| --- | --- | --- |
| A | Retour aux correspondances, ligne signalée | Retour aux correspondances, ligne signalée |
| B | Résumé mis à jour, Confirmer actif | Retour aux correspondances, ligne signalée |
| C | Résumé mis à jour, Confirmer actif | Résumé mis à jour, Confirmer actif |

2. Consigner la réponse au Journal, puis adapter les critères, les tests et `touches` à l’option retenue avant tout changement de code.
3. Avec A ou B, faire préciser si la ligne signalée exige un choix explicite ou si Suivant reste actif avec la nouvelle proposition. Les options soumises ne le disent pas.
4. Avec C, limiter le travail aux tests qui fixent le comportement actuel.

## Critères d'acceptation

**Quelle que soit l’option**

- [ ] L’arrivée de la liste ne déclenche aucun envoi. Chaque confirmation demande un geste distinct de l’administrateur.
- [ ] La bouteille ou la création affichée au résumé au moment de confirmer est celle qui est envoyée. Une proposition automatique ne reçoit jamais `explicit: true` sans choix réel.
- [ ] Si le n° 1 reste la seule correspondance, le résumé, le focus et le corps envoyé ne changent pas.
- [ ] Si les n° 1 et 2 sont présents, le comportement d’E-149 est conservé.
- [ ] Une confirmation en cours garde le résumé et le corps soumis jusqu’à la réponse.
- [ ] Rhum n° 10, Reserve à 800 ml, les autres choix et le résultat de Mojito sont conservés.

**À fixer après la décision**

- [ ] Le remplacement par le seul n° 2 suit l’option retenue, en français et en anglais.
- [ ] Le remplacement par une création à 700 ml suit l’option retenue, en français et en anglais.
- [ ] Pour chaque retour aux correspondances retenu, la ligne Maison est signalée et accessible, et le focus suit la règle d’[E-87](E-87-wizard-step-focus.md).

## Tests à ajouter ou adapter

- Dans `ImportCocktailWizard.test.tsx`, étendre `refreshPunch` pour recevoir une liste avec le seul n° 2 ou sans Maison. Pour chaque cas, contrôler l’écran, le focus et le nombre de confirmations avant tout geste, puis le corps complet après une confirmation volontaire.
- Conserver les tests d’E-149 pour le n° 1 inchangé, les deux homonymes et la réponse retenue en 400 ou en 201. Ajouter une liste avec le seul n° 2 reçue pendant l’envoi, pour vérifier que le résumé soumis ne change pas.
- Si l’option retenue change l’affichage, vérifier un cas dans chaque langue. Ajouter un seul passage au clavier au parcours du lot de `recipe-import.spec.ts`, avec la lecture du stock retenue jusqu’au résumé.
- Avec C, les tests de composant suffisent. Retirer alors `recipe-import.spec.ts` et `ImportCocktailWizard.tsx` de `touches`.
- Aucun nouveau test serveur. Les règles de [C-71](C-71-recipe-import-identity.md) et [C-83](C-83-recipe-import-bottle-resolution.md) ne changent pas.

## Points d'attention

- **Décision du propriétaire requise.** Ne pas commencer le code avant sa réponse.
- Commencer après la fusion d’E-149, qui modifie les trois mêmes fichiers.
- Avec A ou B, l’assistant doit comparer la nouvelle proposition à celle que le résumé affichait. Le contrôle d’E-149 ne suffit pas, car il ne détecte que les choix manquants. Si cette comparaison demande de modifier `importCocktailReducer.ts`, `recipeBottleChoices.ts` ou l’affichage de la ligne, ajouter ces fichiers à `touches` avec la raison au Journal.
- Hors périmètre : l’API, le serveur, le traitement d’une confirmation en cours, les choix manuels d’[E-102](E-102-stale-manual-substitute.md), les réutilisations d’[E-126](E-126-invalidated-reuse-apparent-choice.md), les autres entités et une attente générale du stock.
- Coordonner avec [E-86](E-86-folded-row-required-choice.md), [E-103](E-103-recipe-match-narrow-width.md) et [E-116](E-116-mixed-recipe-zip.md), qui touchent au même assistant. Aucune n’est un prérequis.

## Journal

- 2026-12-31 — Constat fait pendant la vérification d’E-149, sur `ddcabbc6` et `d716cd60`. Quatre scénarios sous jsdom par révision et cinq essais sur Express et SQLite avec des données synthétiques. Aucun navigateur.
- 2026-12-31 — La décision du 30 décembre dans E-149 vise la correspondance devenue ambiguë. Elle ne dit rien d’une proposition complète qui en remplace une autre.
- 2026-12-31 — La coordination vient d’interroger le propriétaire. Au résumé et sans envoi en cours, que faire quand Maison n° 1 est remplacée par le seul n° 2, ou par une création à 700 ml ? Trois options soumises : revenir aux correspondances et signaler la ligne dans les deux cas, y revenir uniquement pour une création, ou garder le résumé mis à jour avec Confirmer actif. Réponse attendue.
- 2026-12-31 — **Condition de reprise.** Attendre que le propriétaire précise la conduite à tenir pour chacun des deux remplacements. Pour chaque cas où il demande un retour aux correspondances, il doit aussi préciser si un choix explicite est requis avant de pouvoir continuer ou si Suivant reste actif avec la nouvelle proposition. Une fois ces réponses consignées au Journal, adapter la fiche et la passer à `todo` et `owner: agent`. Le code attend aussi la fusion d’E-149.
