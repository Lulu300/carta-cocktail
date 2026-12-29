---
id: E-135
title: "Distinguer réouverture et retour par l’historique après retrait externe de session"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: in-progress
owner: agent
depends_on: [E-117]
touches: [frontend/src/components/admin/ApiTokenSettings.open.test.tsx, frontend/src/contexts/AuthContext.storage.test.tsx, frontend/src/components/admin/ApiTokenSettings.history.test.tsx]
sources: []
branch: feature/E-135-settings-history-after-signout
pr:
---

## Contexte

Dans [E-117](E-117-admin-related-queries.md), la section des jetons ouverte détecte le retrait de session dans un autre onglet. Son bouton de réouverture demande alors une connexion sans lancer de lecture. Le retour par l’historique peut remonter la section dans le même document.

## Problème constaté

Sur `0788db66`, en français et en anglais à 375 px, deux essais du retour rapide n’ont pas abouti. Une alerte de la vue initiale pouvait satisfaire l’attente avant le montage d’Unités. Deux séries complémentaires de trois essais par langue ont séparé ces situations.

- Retour immédiat sans démontage constaté, six fois. Le même bouton reste connecté et aucune lecture supplémentaire des jetons ni d’Unités ne part.
- Après montage d’Unités et démontage vérifié des jetons, six fois. Au retour, un GET des paramètres et un GET des jetons partent sans session et reçoivent chacun un 401 simulé. La liste ne montre ni ancienne ligne ni faux vide.

## Ce qu'il faut faire

Établir le diagnostic avec le [fournisseur de session](../../../frontend/src/contexts/AuthContext.tsx), le [client HTTP](../../../frontend/src/services/http.ts) et la [section des jetons](../../../frontend/src/queries/apiTokens.ts). Décrire séparément le changement observé dans l’onglet, le montage des vues, l’état de la route protégée et les conditions de départ des lectures. Consigner ce qui est reproductible et les questions de comportement à soumettre au propriétaire.

## Critères d'acceptation

- [ ] Les essais distinguent réouverture sur place, retour sans démontage et retour après démontage attesté. Chaque résultat précise la révision, l’ordre des événements et les requêtes reçues, refusées ou annulées.
- [ ] Les témoins sans retrait, avec remplacement et avec reconnexion distinguent l’état du fournisseur de celui de la section et du client HTTP.
- [ ] Le bilan documente les limites et toute décision encore nécessaire sans changer la politique de session.

## Tests à ajouter ou adapter

Utiliser des données synthétiques et le fournisseur réel dans le même document. Vérifier l’alerte, les lignes visibles, l’absence de renvoi d’écriture et les lectures par vue. Dans deux onglets privés du même contexte, attendre le titre et une commande propres à Unités puis vérifier le démontage avant le retour. Comparer à l’aller-retour immédiat. Conserver des décomptes par route et statut sans valeurs de stockage ni contenu des requêtes ou réponses.

## Points d'attention

Diagnostic uniquement. Un refus simulé ne démontre aucun droit serveur. Une navigation rapide ne permet pas de déduire la collecte du cache. Conserver les protections contre les 401 tardifs de [E-39](E-39-auth-me-keep-session-on-429.md) et le comportement de [E-111](E-111-guest-storage-denied.md) en stockage refusé. Toute modification de comportement relève d’un suivi après arbitrage.

## Journal

- 2026-12-29 — Observation distincte de [E-117](E-117-admin-related-queries.md) sur `0788db66`, Chromium sans fenêtre et API simulée. Aucun essai sur pile ni mesure de quota.
- 2026-12-29 — Départ de `5966eeb1`. Ajout du [test de navigation](../../../frontend/src/components/admin/ApiTokenSettings.history.test.tsx) à `touches` pour isoler le montage de l’application et de sa route protégée des essais de la section seule et du stockage. Aucun changement de production.
