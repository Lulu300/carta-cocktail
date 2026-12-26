---
id: E-120
title: "Actualiser la carte quand le service worker reste brièvement hors ligne après la reconnexion"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: in-progress
owner: agent
depends_on: [E-115]
touches: [frontend/src/pwa/publicApiPlugin.ts, frontend/src/pwa/menuRefresh.ts, frontend/src/queries/public.ts, e2e/tests/offline.public.spec.ts, docs/agents/frontend.md]
sources: ["14-audit.md §Réseau", "14-audit.md §Accords"]
branch: fix/E-120-reconnect-fallback
pr:
---

## Contexte

[E-115](E-115-slow-menu-refresh.md) actualise la carte invitée sans rechargement après une coupure. La page et le service worker peuvent retrouver le réseau à des moments différents.

## Problème constaté

Le 26 décembre, sur [la CI mobile de #436](https://github.com/Lulu300/carta-cocktail/actions/runs/51962156762/job/160657630820) au commit `28b0450f`, la page a relu la carte juste après le retour en ligne. Le service worker a encore rencontré `ERR_INTERNET_DISCONNECTED` et renvoyé la copie de secours. La carte modifiée n’est pas apparue dans les cinq secondes. Le parcours a réussi localement. Distinguer ce que la trace prouve de la fréquence du cas chez les invités.

## Ce qu'il faut faire

Reproduire séparément l’ordre des événements et la reconnexion réelle sur un build avec service worker. Assurer une reprise bornée si la coupure persiste brièvement lors de la première relecture. Préserver la lecture unique en cas de succès immédiat et le secours utilisable en cas d’échec durable.

## Critères d'acceptation

- [ ] Une coupure qui se termine juste après la première relecture ne fige plus la carte de secours. La vue active se met à jour sans intervention.
- [ ] Une reconnexion normale conserve une seule lecture et une panne persistante ne déclenche pas de boucle ni de rafale.
- [ ] Les garanties de F-12 et E-115 restent vérifiées, notamment l’absence confirmée, les réponses tardives, le changement de carte, le secours à trois secondes et l’isolation des données privées.

## Tests à ajouter ou adapter

Vérifier sur un témoin en échec puis après correction, avec le vrai service worker, l’ordre précis observé en CI et le cas ordinaire. Compter séparément les lectures de la page et du service worker. Couvrir succès, absence, panne durable et sortie du parcours. Mesurer le poids gzip, le précache et les quotas par lancement.

## Points d'attention

Conserver le budget de 140 000 octets, les assertions existantes et le retour réseau réel. Ne pas masquer l’échec par un délai arbitraire de test, une relance CI, une invalidation générale ou une navigation forcée. La branche de C-76 adapte la préparation de la liste de cocktails au contrat versionné dans le même fichier de test. L'intégrer ensuite dans C-76 sans perdre ce changement.

## Journal

- 2026-12-26 — Ouverture à partir du contrôle mobile de C-76. Le dernier changement de carte a reçu HTTP 200 avant la reconnexion.
