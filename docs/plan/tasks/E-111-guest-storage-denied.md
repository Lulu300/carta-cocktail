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
touches: [frontend/src/contexts/AuthContext.tsx, frontend/src/services/api.ts, frontend/src/services/http.ts, frontend/src/services/sessionToken.ts, frontend/src/queries/settings.ts, frontend/src/i18n/index.ts, frontend/src/test/setup.ts, e2e/tests/storage.public.spec.ts, e2e/tests/expired-token.spec.ts]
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
- 2026-12-25 — Extension à `queries/settings.ts` pour comparer la session avant et après la lecture des réglages même en mémoire (E-107). Extension à `i18n/index.ts` car, sous jsdom, un refus limité à `getItem` interrompt aussi la détection de langue avant le montage de React. Le détecteur d’origine teste l’écriture et la suppression puis lit sans protection.
- 2026-12-25 — La session de secours reste dans le document courant. Si la suppression échoue, la déconnexion et le 401 tentent de vider la même clé. Une valeur vide équivaut à une absence. Si le stockage est en lecture seule, l’ancienne valeur reste masquée dans le document. Un rechargement perd cette mémoire et peut retrouver cette valeur, que l’application soumet alors à la validation habituelle. Aucun autre stockage ne prend le relais.
- 2026-12-25 — Après le ciblé de `b0325ac8`, cinq tests reproduisent le risque de retirer la session d’un autre onglet ou une valeur invérifiable. La déconnexion, le 401 et le nettoyage après renouvellement refusé comparent la valeur persistée à la session concernée avant le retrait, puis avant toute écriture vide. Si la lecture échoue ou diffère, aucun effacement et les requêtes invitées restent anonymes dans le document. Web Storage ne garantit pas l’atomicité entre comparaison et mutation. Le témoin E-107 couvre deux sessions en mémoire avec stockage inchangé et échoue avec l’ancien lecteur direct.
