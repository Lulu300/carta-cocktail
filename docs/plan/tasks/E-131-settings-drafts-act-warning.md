---
id: E-131
title: "Diagnostiquer l’avertissement React act du test de conservation des brouillons de Paramètres"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [C-98]
touches: [frontend/src/pages/admin/SettingsPage.test.tsx]
sources: []
branch: fix/E-131-settings-drafts-act-warning
pr: 483
---

## Contexte

Le test `keeps drafts when another settings read finishes during editing` de [SettingsPage.test.tsx](../../../frontend/src/pages/admin/SettingsPage.test.tsx#L747-L790) vérifie que les modifications en cours survivent à une réponse tardive puis à un échec réseau. [C-98](C-98-restore-foreign-keys.md) modifie d’autres tests du même fichier. La dépendance évite de travailler simultanément sur ce fichier.

## Problème constaté

React a signalé `An update to EmbedMenuSettings inside a test was not wrapped in act(...).` pendant ce test. Tous les passages ci-dessous ont réussi. Les nombres indiquent les occurrences de cet avertissement dans chaque journal.

| Révision | Passage groupé | Fichier seul (65 tests) | Test seul |
|---|---|---|---|
| `5532e5ad` | 1 (7 fichiers, 256 tests, 2 workers maximum) | 1 | 0 |
| `4cf29784` | 0 (22 fichiers, 581 tests, 1 worker) | 1 | 0 |

Le fichier seul et le test seul ont été lancés une fois chacun par révision, avec un seul worker.

## Ce qu'il faut faire

Examiner l’ordre des réponses, des notifications de TanStack Query, des mises à jour React et du démontage. Si la cause est confirmée dans le test, le synchroniser sur la fin du travail observé. Si la cause reste indéterminée, consigner les limites du diagnostic sans correction spéculative.

## Critères d'acceptation

- [x] Le bilan distingue les passages du fichier et du test isolé, leurs résultats et le nombre d’avertissements par révision.
- [x] Si une correction est justifiée, le même protocole après correction passe sans cet avertissement et conserve les assertions sur le cache, l’échec réseau et les brouillons.
- [x] Le diagnostic précise ce qui a pu être observé avant et pendant le démontage, y compris si l’avertissement ne réapparaît pas.

## Tests à ajouter ou adapter

Depuis `frontend/`, lancer `npm test -- --maxWorkers=1 src/pages/admin/SettingsPage.test.tsx` pour le fichier entier, puis ajouter le filtre `-t 'keeps drafts when another settings read finishes during editing'` pour le test seul. Limiter la comparaison à cinq paires de passages par révision et conserver les sorties d’erreur. En cas de correction, répéter la comparaison dans les mêmes conditions. Vérifier que le nom reste vide, qu’aucune icône n’est sélectionnée, que la saisie des sites autorisés est conservée et que « Code Mode » reste désactivé.

## Points d'attention

Les observations ne permettent de conclure ni à une cause, ni à la présence de l’avertissement sur la base de C-98, ni à un défaut produit. Ne pas masquer les avertissements, ajouter de délai arbitraire ou affaiblir les assertions.

## Journal

- 2026-12-28 — Découverte distincte consignée à partir des journaux de C-98 sur `5532e5ad` et `4cf29784`. Le test concerné est inchangé dans le diff de C-98.
- 2026-12-28 — Cinq paires par révision, fichier puis test isolé, un seul worker. Les deux premières paires utilisent le fichier intact à la révision indiquée. Les trois suivantes ajoutent des traces temporaires dans ce test, susceptibles de modifier l’ordonnancement. Tous les passages réussissent. Chaque nombre ci-dessous compte les avertissements React visant `EmbedMenuSettings` dans un passage.

| Révision | Fichier seul (65 tests) | Test seul (1 test) |
|---|---|---|
| `7a0cc702` avant correction | 0, 1, 0, 0, 1 | 0, 0, 0, 0, 0 |
| `aa6d3194` après correction | 0, 0, 0, 0, 0 | 0, 0, 0, 0, 0 |

- Au cinquième passage du fichier avant correction, quand `findByDisplayValue` renvoie le champ du nom, les menus sont déjà en cache et le code d’intégration n’est pas encore affiché. React émet l’avertissement pendant la notification TanStack de `menus`, après le lancement de la relecture des paramètres et avant la reprise du test après `await read.body`. Le code apparaît avant cette reprise et avant toute saisie. Dans le test isolé correspondant, la notification arrive pendant `user.clear`, sans avertissement.
- Le deuxième passage du fichier, sans instrumentation, identifie le test et le composant. Il ne permet pas de déterminer quel rappel a déclenché l’avertissement ni de le situer par rapport au démontage. Ces passages ne permettent pas d’estimer la fréquence du problème.
- Lors du troisième passage isolé avant correction, le cache contient déjà l’erreur réseau quand les assertions passent. La notification d’erreur arrive après le retrait des observateurs et le démontage, sans avertissement.
- Le test attend désormais le code d’intégration avant de relire les paramètres, puis les notifications des deux relectures dans `act`. Les six passages instrumentés après correction montrent la notification des menus avant la relecture, puis celles du succès et de l’erreur avant la fin de leurs blocs `act` respectifs. Le démontage suit les assertions inchangées sur le cache, l’erreur, le nom vide, l’absence d’icône, les sites saisis et « Code Mode » désactivé. Traces retirées, aucun changement produit.
- 2026-12-28 — Précisions après relecture, sans nouveau passage. Aucun avertissement observé au démontage dans les traces. Dans chacune des deux sorties de la paire 3 après correction, quatre rappels sans clé apparaissent encore après le constat d’un DOM vide. Impossible de les attribuer à une requête précise. Les sondes des paires 4 et 5 ne consignent alors que les rappels des menus et ne permettent pas de conclure à l’arrêt de toute activité.
- 2026-12-28 — PR #483. Après intégration de `00f4357e`, le frontend de `970805c2` est identique à celui de `aa6d3194`. La validation ciblée sur `970805c2` passe les 23 commandes prévues avec trois workers frontend. Les 3 042 tests frontend réussissent, dont les 65 de Paramètres, sans avertissement `EmbedMenuSettings` dans le journal de cette suite. Les deux passages Smoke et les quatre profils Playwright réussissent. Aucune paire supplémentaire. Le bilan complet du dernier commit est à consulter dans la PR.
