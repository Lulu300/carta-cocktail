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
- 2026-12-29 — Diagnostic intermédiaire sur `3bff923a` propre. Sous Node 26.15.0, 78 tests ciblés réussis sur cinq fichiers dont sept parcours en anglais avec jsdom, MSW, `App`, `AppProviders` et le client de requêtes réel. Chaque parcours conserve le même document. Au départ, un GET 200 par route sous `/api` pour `auth/me`, `public/settings`, `shortages`, `settings`, `api-tokens` et `menus`, plus un GET 204 pour `system/upgrade-notice`. Aucun nouvel appel à `auth/me` ensuite.
- 2026-12-29 — Après retrait simulé puis événement `storage`, la section masque ses lignes et retire l’observateur de la génération précédente. Celui des paramètres reste actif. « Rouvrir » demande une connexion sans lecture. Si le départ vers Unités et le retour sont groupés avant le rendu intermédiaire, l’adresse change deux fois, le même champ et le même bouton restent connectés, l’alerte persiste. Aucun ajout ni retrait d’observateur pendant ce trajet, aucun appel. Cela ne renseigne pas sur la collecte du cache.
- 2026-12-29 — Après retrait et réouverture refusée, si le titre et la commande d’ajout d’Unités apparaissent, le champ précédent est détaché et la section absente. Des trois requêtes, seule celle des unités a encore un observateur. Son GET `/api/units` reçoit un 401 simulé. Après retour, un observateur pour les paramètres et un pour les jetons, aucun pour Unités. Un GET `/api/settings` et un GET `/api/api-tokens` reçoivent chacun un 401. Ces trois appels sont anonymes. Deux commandes de nouvel essai, aucune ancienne ligne ni faux vide.
- 2026-12-29 — Le fournisseur monté garde l’utilisateur et la session initiale. La [route protégée](../../../frontend/src/App.tsx) suit cet utilisateur. À chaque montage, les paramètres relisent leur état et la section prend la génération courante, même sans jeton. La garde de lecture compare les générations. Le client HTTP relit la session à l’envoi et ignore pour la déconnexion un 401 sans jeton envoyé ou relatif à un jeton dépassé. Le bouton de réouverture vérifie explicitement la présence d’une session.
- 2026-12-29 — Sans retrait ou après remplacement, les trois GET du trajet complet reçoivent chacun un 200, avec la session initiale ou celle de remplacement. Le fournisseur reste inchangé. Sur place après remplacement, une confirmation périmée ne révoque rien et « Rouvrir » relit seulement les jetons (200). Dans un essai distinct sur `3bff923a`, le GET des jetons est annulé avant réponse entre la réouverture et le contrôle sur Unités (200). Ce premier essai ne situe pas l’annulation par rapport au clic.
- 2026-12-29 — Témoin de reconnexion au même compte. Avant retrait, un POST `/api/api-tokens` (201) puis un GET (200). Après le 401 anonyme d’Unités, un POST explicite `/api/auth/login` (200) via le fournisseur renouvelle sa session et la génération. Au retour, un GET 200 pour chaque section avec la nouvelle session. Ni retour du panneau à usage unique ni renvoi d’écriture. Sur les sept parcours, aucun PUT ni DELETE et aucun autre POST.
- 2026-12-29 — Aucune conclusion sur les droits serveur, le quota ou le comportement natif entre onglets. Restent le contrôle Chromium privé à 375 px en français et anglais et les validations du prochain créneau autorisé. Pour un éventuel suivi, arbitrer si un retrait externe doit quitter immédiatement l’administration ou suspendre les lectures jusqu’à reconnexion, et si un remplacement doit être revalidé avant usage. Préciser le sort des autres brouillons. Préserver les 401 tardifs et le repli en mémoire en cas de stockage refusé. Aucune politique modifiée.
- 2026-12-29 — Après relecture de `22a9bfa9`, huit tests réussis sur `436e2975` propre dans le fichier de navigation. Les sept parcours et un contrôle de normalisation des chemins couvrent aussi le cas d’un DELETE imprévu sans conserver son identifiant. Sur place, aucun appel entre la confirmation périmée et la réouverture. Dans le septième parcours, MSW observe le GET de remplacement en attente avant et au clic sur Unités. Une fois Unités affichée, son GET a reçu un 200, l’observateur des jetons a disparu et le même GET des jetons est annulé avant libération. Cette chronologie n’établit pas la cause de l’annulation. Le 401 retenu ne compte pas comme réponse reçue. Le relevé garde la première issue de chaque départ, soit 66 réponses et une annulation pour 67 appels sur les sept parcours.
- 2026-12-29 — Le témoin React appelle la connexion du fournisseur depuis Unités. Le protocole privé révisé prévoit en Chromium un départ distinct sur la page de connexion, un retour direct à cette entrée puis, après son remplacement par le tableau de bord, une avance jusqu’aux paramètres. Vérifier le même document, les montages, les appels annexes et les issues incertaines séparément. Aucun essai natif à cette étape.
