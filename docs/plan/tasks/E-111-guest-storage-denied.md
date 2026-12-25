---
id: E-111
title: "Ouvrir la carte même quand le stockage du navigateur est refusé"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: [E-108]
touches: [frontend/src/contexts/AuthContext.tsx, frontend/src/services/api.ts, frontend/src/services/http.ts, frontend/src/services/sessionToken.ts, frontend/src/test/setup.ts, e2e/tests/storage.public.spec.ts, e2e/tests/expired-token.spec.ts]
sources: ["14-audit.md §V3", "14-audit.md §S7", "14-audit.md §S1"]
branch:
pr:
---

## Contexte

Le contexte de session est monté avant les pages publiques. Le client HTTP consulte aussi le jeton à chaque requête.

## Problème constaté

Dans Chromium, bloquer la lecture de `localStorage` vide la page avant tout appel à l’API. Un refus limité à l’écriture n’a pas suffi à reproduire cette panne.

## Ce qu'il faut faire

Centraliser lecture, écriture et suppression du jeton, y compris l’accès à la propriété du navigateur. Si le stockage est indisponible, garder la session en mémoire uniquement. Partager cette logique entre le contexte, les requêtes et le traitement des 401.

## Critères d'acceptation

- [ ] L’accueil, une carte et une recette se chargent en invité sans stockage. Aucune requête invitée n’envoie de jeton résiduel.
- [ ] Connexion, déconnexion et expiration restent cohérentes entre contexte et client. Le budget public reste respecté.

## Tests à ajouter ou adapter

Dans Playwright, provoquer une exception dès l’accès à `window.localStorage` avant le rendu, puis isoler les échecs de chaque méthode. Couvrir navigation, requêtes, 401, retrait refusé et stockage normal. Vérifier le double réellement installé dans les tests unitaires.

## Points d'attention

Ne pas journaliser de jeton ni contourner les choix du navigateur. Distinguer les moteurs essayés et les résultats en iframe d’une simple hypothèse.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V3, S7, S1).
