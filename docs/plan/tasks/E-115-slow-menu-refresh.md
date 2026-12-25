---
id: E-115
title: "Actualiser la carte de secours dès le retour de la réponse réseau"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-108]
touches: [frontend/vite.config.ts, frontend/src/pwa/registerServiceWorker.ts, frontend/src/pwa/menuRefresh.ts, frontend/src/queries/public.ts, frontend/src/queries/public.test.tsx, frontend/src/queries/keys.ts, e2e/tests/offline.public.spec.ts]
sources: ["14-audit.md §Réseau", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Le service worker attend trois secondes avant de servir la carte en cache. Les lectures invitées restent normalement fraîches cinq minutes dans TanStack Query.

## Problème constaté

Une réponse de secours pourrait retarder l’apparition d’une nouvelle disponibilité. La combinaison des deux caches reste à reproduire au navigateur.

## Ce qu'il faut faire

Instrumenter une réponse volontairement tardive puis propager la nouvelle carte à la vue active dès que possible, sans rechargement manuel. Conserver le secours à trois secondes et traiter aussi la reconnexion après une vraie coupure.

## Critères d'acceptation

- [ ] Sur réseau lent, la carte connue apparaît après le délai prévu, puis la nouvelle réponse remplace la vue sans attendre cinq minutes.
- [ ] Une absence confirmée ne ressuscite pas une carte retirée. Une erreur passagère laisse le secours utilisable.
- [ ] Aucune donnée privée dans le cache invité, aucune boucle de requêtes ni mise à jour d’une autre carte.

## Tests à ajouter ou adapter

Jouer un build avec service worker actif, cache chaud puis froid, réponse avant et après trois secondes, coupure, reconnexion, 404, changement de slug et session administrateur. Observer les requêtes, l’affichage et le poids gzip.

## Points d'attention

Ne pas invalider toutes les requêtes à chaque navigation. Conserver les garanties hors ligne de F-12. Distinguer ce qui est mesuré de ce qui reste hypothétique.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Réseau, Accords).
