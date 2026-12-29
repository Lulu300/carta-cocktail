---
id: E-135
title: "Distinguer réouverture et retour par l’historique après retrait externe de session"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: [E-117]
touches: [frontend/src/components/admin/ApiTokenSettings.open.test.tsx, frontend/src/contexts/AuthContext.storage.test.tsx, frontend/src/components/admin/ApiTokenSettings.history.test.tsx]
sources: []
branch: feature/E-135-settings-history-after-signout
pr: 491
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

- [x] Les essais distinguent réouverture sur place, retour sans démontage et retour après démontage attesté. Chaque résultat précise la révision, l’ordre des événements et les requêtes reçues, refusées ou annulées.
- [x] Les témoins sans retrait, avec remplacement et avec reconnexion distinguent l’état du fournisseur de celui de la section et du client HTTP.
- [x] Le bilan documente les limites et toute décision encore nécessaire sans changer la politique de session.

## Tests à ajouter ou adapter

Utiliser des données synthétiques et le fournisseur réel dans le même document. Vérifier l’alerte, les lignes visibles, l’absence de renvoi d’écriture et les lectures par vue. Dans deux onglets privés du même contexte, attendre le titre et une commande propres à Unités puis vérifier le démontage avant le retour. Comparer à l’aller-retour immédiat. Conserver des décomptes par route et statut sans valeurs de stockage ni contenu des requêtes ou réponses.

## Points d'attention

Diagnostic uniquement. Un refus simulé ne démontre aucun droit serveur. Une navigation rapide ne permet pas de déduire la collecte du cache. Conserver les protections contre les 401 tardifs de [E-39](E-39-auth-me-keep-session-on-429.md) et le comportement de [E-111](E-111-guest-storage-denied.md) en stockage refusé. Toute modification de comportement relève d’un suivi après arbitrage.

## Journal

- 2026-12-29 — Observation distincte de [E-117](E-117-admin-related-queries.md) sur `0788db66`, Chromium sans fenêtre et API simulée. Aucun essai sur pile ni mesure de quota.
- 2026-12-29 — Départ de `5966eeb1`. Ajout du [test de navigation](../../../frontend/src/components/admin/ApiTokenSettings.history.test.tsx) à `touches` pour isoler le montage de l’application et de sa route protégée des essais de la section seule et du stockage. Aucun changement de production.
- 2026-12-29 — React en anglais, jsdom et MSW. Sur `3bff923a`, 78 tests ciblés réussis dans cinq fichiers, sans situer l’annulation par rapport au clic. Après relecture de `22a9bfa9`, huit tests réussis sur `436e2975`, puis sur `eb51e151` en ordre mélangé. Par passage, sept trajets (67 départs, 66 réponses et une annulation) et un contrôle de normalisation des chemins.
- 2026-12-29 — Chromium 159 à 375 px sur le build de `eb51e151`, API simulée. Deux pages privées du même contexte neuf par cas. Lors d’un retrait ou remplacement sur la seconde, la première reçoit `storage` et navigue dans le même document. Aucun cas ambigu ni incident de fermeture. Décompte par première issue, démarrage inclus, hors documents et ressources.

| Lot | Langue | Cas complets | Retour immédiat sans démontage observé | Retour après démontage attesté | Appels API |
| --- | --- | ---: | ---: | ---: | ---: |
| Pilote | Français | 8/8 | 1/1 | 1/1 | 79 |
| Pilote | Anglais | 8/8 | 1/1 | 1/1 | 79 |
| Série | Français | 12/12 | 3/3 | 3/3 | 113 |
| Série | Anglais | 12/12 | 3/3 | 3/3 | 113 |

**État observé sous React.** Après retrait ou remplacement externe simulé, la section détecte le changement de génération, masque les lignes et retire l’observateur des anciens jetons. Celui des paramètres reste actif. Le fournisseur conserve l’utilisateur et la session initiale. La [route protégée](../../../frontend/src/App.tsx) suit cet utilisateur, sans nouvelle validation. La réouverture exige une session. Un remontage prend la génération courante même sans jeton. La garde de lecture compare les générations. Le client HTTP relit la session à l’envoi. Un 401 sans jeton envoyé ou relatif à un ancien jeton ne déconnecte pas la session courante.

**Trajets.** Mêmes issues dans chaque langue et chaque lot Chromium, également observées sous React avec les différences indiquées. Au départ sur les paramètres, un GET 200 par route sous `/api` pour `auth/me`, `public/settings`, `shortages`, `menus`, `settings` et `api-tokens`, plus `system/upgrade-notice` à 204. Aucun autre appel à `auth/me`.

- Retrait sur place. La réouverture demande une connexion sans appel. Cas autonome sous Chromium et première étape des retours après retrait sous React.
- Retour immédiat après retrait. L’adresse passe par Unités puis revient aux paramètres. La demande de connexion persiste sans appel supplémentaire. Le test React groupe les gestes avant le rendu intermédiaire, sans ajout ni retrait d’observateur. Il vérifie au retour que le même champ et le même bouton sont attachés. Sous Chromium, aucun retrait de ces éléments ni montage d’Unités n’est observé pendant la traversée.
- Après démontage. Titre et commande d’Unités présents, ancien champ détaché et section absente. Un GET `units` à 401, puis au retour un GET `settings` et un GET `api-tokens` à 401 chacun, tous trois sans autorisation jointe. Nouvelle section, deux commandes de reprise, aucune ancienne ligne ni faux vide. Le test React compare trois clés à chaque étape. À l’aller, Unités a un observateur, les paramètres et les jetons de la génération initiale n’en ont plus. Au retour, Unités n’en a plus, les paramètres et les jetons de la génération courante en ont un chacun.
- Sans retrait ou après remplacement, ces trois GET reçoivent chacun un 200 avec la session initiale ou celle de remplacement.
- Remplacement pendant le dialogue. La confirmation périmée ne révoque rien. Aucun appel jusqu’au dernier contrôle avant la demande de clic sur Rouvrir, puis un seul GET des jetons à 200 jusqu’au relevé final. L’ordre exact entre clic natif et départ reste inconnu.
- Lecture retenue après remplacement. Le GET des jetons est en attente avant et au clic sur Unités. GET `units` à 200. Sous React, l’observateur des jetons a disparu au contrôle sur Unités. Sous Chromium, signal applicatif et interruption réseau constatés avant libération, promesse rejetée. Dans les deux cas, une annulation sans statut reçu. Le 401 prévu ne compte pas. La cause de l’annulation reste indéterminée.
- Reconnexion au même compte. Avant retrait, création par POST `api-tokens` (201) puis GET (200). Après le 401 anonyme d’Unités, le POST `auth/login` (200) renouvelle la session. Le test React appelle directement le fournisseur depuis Unités et constate le changement de génération. Au retour, un GET 200 par route `settings` et `api-tokens` avec la nouvelle session. Aucun retour du panneau à usage unique. Sur tous les trajets, seuls ces deux POST explicites, sans renvoi d’écriture.
- Sous Chromium, ce témoin passe par la connexion, l’accueil, le tableau de bord, les paramètres et Unités. Aux sept GET initiaux s’ajoutent `public/menus`, `categories`, `bottles`, `cocktails` et `availability/cocktails`, chacun à 200. Recul de quatre entrées, puis connexion. Un second tableau de bord distinct remplace cette entrée sans appel API supplémentaire. Les deux GET du retour partent dans la fenêtre ouverte juste avant l’avance de trois entrées vers les paramètres, sans montage intermédiaire détecté.

**Limites et arbitrages ultérieurs.** Les observations Chromium s’arrêtent au relevé stabilisé avant fermeture et ne mesurent pas l’état interne du fournisseur ni les observateurs React. Les simulations ne déterminent ni droits serveur, ni quota, ni collecte du cache, ni comportement d’un autre moteur. Pour un éventuel suivi, soumettre au propriétaire le choix entre sortie de l’administration et suspension des lectures après retrait, la revalidation éventuelle d’un remplacement et le sort des brouillons. Aucune décision prise. Politique de session, protections des 401 tardifs et repli en mémoire si le stockage est refusé inchangés.

- 2026-12-29 — Le premier ciblé sur `cc130c5b` a échoué au contrôle final après déplacement de la base. Le ciblé suivant sur `025671c0` après intégration de `2716c807` a réussi. Les mesures Chromium à deux onglets restent celles de `eb51e151`.
- 2026-12-29 — Après intégration de `75ecfa17`, ciblé réussi sur `c8884979` propre, 23 commandes sur 23. Les huit tests d’historique passent parmi 3 220 tests frontend. Le test du 401 tardif est distinct de la lecture annulée sans statut. Smoke réussi dans les deux configurations et 87 tests Playwright réussis. Les quatre piles principale, menus, publique et mobile ont émis 465, 189, 345 et 344 requêtes, réponses 304 comprises. Chaque départ a reçu une réponse et a été rattaché à une fenêtre. Réserves de 135, 411, 255 et 256 sur 600, aucun 429. Les preuves du contrôle complet du dernier commit seront consignées dans la PR.
