---
id: E-131
title: "Diagnostiquer l’avertissement React act du test de conservation des brouillons de Paramètres"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-98]
touches: [frontend/src/pages/admin/SettingsPage.test.tsx]
sources: []
branch:
pr:
---

## Contexte

Le test `keeps drafts when another settings read finishes during editing` de [SettingsPage.test.tsx](../../../frontend/src/pages/admin/SettingsPage.test.tsx#L746-L779) vérifie que les modifications en cours survivent à une réponse tardive puis à un échec réseau. [C-98](C-98-restore-foreign-keys.md) modifie d’autres tests du même fichier. La dépendance évite de travailler simultanément sur ce fichier.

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

- [ ] Le bilan distingue les passages du fichier et du test isolé, leurs résultats et le nombre d’avertissements par révision.
- [ ] Si une correction est justifiée, le même protocole après correction passe sans cet avertissement et conserve les assertions sur le cache, l’échec réseau et les brouillons.
- [ ] Le diagnostic précise ce qui a pu être observé avant et pendant le démontage, y compris si l’avertissement ne réapparaît pas.

## Tests à ajouter ou adapter

Depuis `frontend/`, lancer `npm test -- --maxWorkers=1 src/pages/admin/SettingsPage.test.tsx` pour le fichier entier, puis ajouter le filtre `-t 'keeps drafts when another settings read finishes during editing'` pour le test seul. Limiter la comparaison à cinq paires de passages par révision et conserver les sorties d’erreur. En cas de correction, répéter la comparaison dans les mêmes conditions. Vérifier que le nom reste vide, qu’aucune icône n’est sélectionnée, que la saisie des sites autorisés est conservée et que « Code Mode » reste désactivé.

## Points d'attention

Les observations ne permettent de conclure ni à une cause, ni à la présence de l’avertissement sur la base de C-98, ni à un défaut produit. Ne pas masquer les avertissements, ajouter de délai arbitraire ou affaiblir les assertions.

## Journal

- 2026-12-28 — Découverte distincte consignée à partir des journaux de C-98 sur `5532e5ad` et `4cf29784`. Le test concerné est inchangé dans le diff de C-98.
- 2026-12-28 — Sur le frontend de E-117 à `0bd1e95b`, une occurrence pour `EmbedMenuSettings` dans le même test au passage groupé de 453 tests sur 17 fichiers, deux processus au maximum. Aucune occurrence au passage complet de 3 107 tests. Ces passages ont réussi. Ni fichier ni test isolé sur cette révision. Aucune cause établie.
