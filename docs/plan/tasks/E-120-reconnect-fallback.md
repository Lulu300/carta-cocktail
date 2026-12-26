---
id: E-120
title: "Actualiser la carte quand le service worker reste brièvement hors ligne après la reconnexion"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [E-115]
touches: [frontend/src/pwa/publicApiPlugin.ts, e2e/tests/offline.public.spec.ts, docs/agents/frontend.md]
sources: ["14-audit.md §Réseau", "14-audit.md §Accords"]
branch: fix/E-120-reconnect-fallback
pr: "#439"
---

## Contexte

[E-115](E-115-slow-menu-refresh.md) actualise la carte invitée sans rechargement après une coupure. La page et le service worker peuvent retrouver le réseau à des moments différents.

## Problème constaté

Le 26 décembre, sur [la CI mobile de #436](https://github.com/Lulu300/carta-cocktail/actions/runs/51962156762/job/160657630820) au commit `28b0450f`, la page a relu la carte juste après le retour en ligne. Le service worker a encore rencontré `ERR_INTERNET_DISCONNECTED` et renvoyé la copie de secours. La carte modifiée n’est pas apparue dans les cinq secondes. Le parcours a réussi localement. Distinguer ce que la trace prouve de la fréquence du cas chez les invités.

## Ce qu'il faut faire

Reproduire séparément l’ordre des événements et la reconnexion réelle sur un build avec service worker. Assurer une reprise bornée si la coupure persiste brièvement lors de la première relecture. Préserver la lecture unique en cas de succès immédiat et le secours utilisable en cas d’échec durable.

## Critères d'acceptation

- [x] Une coupure qui se termine juste après la première relecture ne fige plus la carte de secours. La vue active se met à jour sans intervention.
- [x] Une reconnexion normale conserve une seule lecture et une panne persistante ne déclenche pas de boucle ni de rafale.
- [x] Les garanties de F-12 et E-115 restent vérifiées, notamment l’absence confirmée, les réponses tardives, le changement de carte, le secours à trois secondes et l’isolation des données privées.

## Tests à ajouter ou adapter

Vérifier sur un témoin en échec puis après correction, avec le vrai service worker, l’ordre précis observé en CI et le cas ordinaire. Compter séparément les lectures de la page et du service worker. Couvrir succès, absence, panne durable et sortie du parcours. Mesurer le poids gzip, le précache et les quotas par lancement.

## Points d'attention

Conserver le budget de 140 000 octets, les assertions existantes et le retour réseau réel. Ne pas masquer l’échec par un délai arbitraire de test, une relance CI, une invalidation générale ou une navigation forcée. La branche de C-76 adapte la préparation de la liste de cocktails au contrat versionné dans le même fichier de test. L'intégrer ensuite dans C-76 sans perdre ce changement.

## Journal

- 2026-12-26 — Ouverture à partir du contrôle mobile de C-76. Le dernier changement de carte a reçu HTTP 200 avant la reconnexion.
- 2026-12-26 — Correction dans le service worker, PR #439 (base `03bae79c22e5b488b8123eeae60d5c392ffa81a5`) :
  - **Cause.** La page relit la carte une seule fois, à l'événement `online`. Dans la trace de #436, la requête du service worker échoue alors en `ERR_INTERNET_DISCONNECTED`, la page reçoit le secours et plus rien ne relance la lecture. Playwright rétablit la page avant le service worker dans `setOffline`, ce qui explique le décalage en CI. La trace prouve cet ordre, pas la fréquence du cas chez les invités.
  - **Mécanisme.** `fetchDidFail` (`publicApiPlugin.ts`) renvoie en arrière-plan une requête restée sans réponse, 0,5 s, 2 s puis 6 s après l'échec. Une seule série par chemin. Elle s'arrête si une requête plus récente part, si aucun onglet n'attend ou si le serveur répond, même par une erreur. Rien ne part tant que `navigator.onLine` vaut `false`. Le résultat suit les jetons d'ordre et le message `carta:public-updated` d'E-115.
  - **Choix du niveau.** Dans la page, la reprise aurait ajouté une lecture et du JavaScript public. Dans le service worker, la page garde une seule lecture et son JavaScript ne change pas : 139 876 octets avant et après, 124 libres. `sw.js` passe de 2 803 à 3 186 octets gzip, hors du premier chargement. Précache inchangé, 22 fichiers.
  - **`touches`.** `menuRefresh.ts` et `queries/public.ts` retirés, car la correction n'y touche pas. Test associé ajouté : `publicApiPlugin.test.ts`.
  - **Témoins.** Le nouveau parcours échoue avec l'ancien service worker sur `chromium-public` et `mobile`, puis réussit. Il couvre la panne durable, la carte modifiée et la carte retirée, avec une lecture de page et une requête parvenue au serveur par reconnexion. Sur une sonde avec le vrai `sw.js` et une API synthétique, l'ordre de la CI forcé par CDP fige l'ancienne version et pas la nouvelle. Une simple reconnexion a aussi perdu la course avec l'ancienne version, sur les deux profils. WebKit 27.2 et Firefox 159 se rétablissent aussi, avec un événement `online` émis par la sonde pour Firefox.
  - **Piège de construction.** `workbox-build` transforme l'étalement d'objet en une fonction absente de `sw.js`. Les tests Vitest ne le voient pas, seul le service worker construit échoue. Limite notée dans le code et dans `docs/agents/frontend.md`.
  - **Quotas** (`--targeted` sur `a4e52a5180dd29db8d43aca408b235b35a21a6b1`, 23 commandes sur 23, aucun 429, aucune requête sans réponse) : `chromium-main` 482 requêtes et 118 libres, `chromium-public` 339 et 261, `mobile` 341 et 259. Le nouveau parcours coûte 14 requêtes par profil.
  - **Complexité.** `retry` à 15, fichier de 398 lignes. Workbox copie chaque fonction séparément, elles ne peuvent pas partager de fonction du module.
  - **Limites.** Au-delà d'environ 6 s de décalage, le secours reste jusqu'à la lecture ou l'événement `online` suivant. Un invité qui change de page dans ce délai peut provoquer une requête pour la carte quittée. Aucun essai sur téléphone physique ni sur Safari 16.
  - **Suite.** C-76 (#436) modifie la préparation des cocktails dans `offline.public.spec.ts`. Son auteur devra garder les deux changements, y compris pour le nouveau parcours.
  - **Reprise après la CI.** Le premier commit final, `77d40d880d5d3ba1ae8eace04d8842082c4988e9`, a échoué en CI et en local sur la couverture des lignes modifiées (22,2 % pour un seuil de 80 %). Les tests n'exécutaient que la copie sérialisée des fonctions, que la couverture ignore. Chaque cas passe désormais sur le code source et sur cette copie, soit 36 lignes couvertes sur 36. Le code livré n'a pas changé.
