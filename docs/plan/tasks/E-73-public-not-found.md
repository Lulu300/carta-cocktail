---
id: E-73
title: "Respecter un retrait de publication confirmé après une première lecture"
phase: E
lane: frontend
criticite: haute
effort: M
status: todo
owner: agent
depends_on: [D-54]
touches: [frontend/src/pages/public/MenuPublicPage.tsx, frontend/src/pages/public/CocktailPublicPage.tsx, frontend/src/queries/public.ts, frontend/src/queries/keys.ts, frontend/src/pages/public/PublicErrorState.tsx, e2e/tests/offline.public.spec.ts, e2e/tests/not-found.public.spec.ts]
sources: ["12-mesures.md §Observations dans Chromium"]
branch:
pr:
---

## Contexte

Un invité déjà passé par la carte peut revenir depuis la fiche. Une réponse antérieure existe dans le cache de requêtes.

## Problème constaté

Après dépublication et six minutes simulées, le serveur répond 404 mais l’interface affiche encore la carte. Une recharge complète affiche la bonne erreur.

## Ce qu'il faut faire

Donner priorité à une absence confirmée pour la carte et la fiche, en réutilisant la détection existante du 404. Vérifier le titre du document et le retour. Traiter séparément l’absence de réseau.

## Critères d'acceptation

- [ ] Après réponse 404 effective, le contenu retiré disparaît et le lien de retour fonctionne.
- [ ] La dernière copie autorisée reste lisible lors d’une simple perte de réseau. La prévisualisation admin reste distincte.

## Tests à ajouter ou adapter

Simuler succès puis 404 avec MSW. Dans Chromium, dépublier côté admin, avancer l’horloge plutôt que patienter et revenir côté invité. Tester en parallèle le cas hors ligne sans 404.

## Points d'attention

La fenêtre de fraîcheur de cinq minutes est prévue. Ne pas promettre une révocation des copies déjà téléchargées.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
