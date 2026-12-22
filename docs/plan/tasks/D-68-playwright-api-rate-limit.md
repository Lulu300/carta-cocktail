---
id: D-68
title: "Prévenir les réponses HTTP 429 lors de l’ajout de parcours Playwright"
phase: D
lane: ci
criticite: moyenne
effort: M
status: in-progress
owner: agent
depends_on: []
touches: [scripts/test-stack/, e2e/support/, e2e/tests/, e2e/playwright.config.ts, docs/agents/frontend.md, scripts/workflow/checks.mjs]
sources: []
branch: chore/D-68-playwright-api-rate-limit
pr:
---

## Contexte

Les parcours Playwright sur ordinateur et mobile partagent une pile jetable. Le quota par défaut de l’API est de 600 requêtes par minute pour une même adresse. L’ajout de parcours peut épuiser le quota pendant la suite, même quand chaque scénario réussit seul.

## Problème constaté

Les 34 parcours standard ont réussi avec 567 requêtes API hors contrôle de santé en 36 secondes pour un même client. Si elles sont comptées dans la même fenêtre, il reste 33 requêtes. Après ajout de deux contrôles temporaires du cache de navigation avant et arrière (bfcache), trois parcours mobiles ont échoué sur cette pile. Deux ont reçu une réponse HTTP 429. Le troisième a signalé une erreur de chargement dont la cause reste à vérifier.

## Ce qu'il faut faire

1. Mesurer les requêtes par client, fenêtre de limitation et étape de la suite. Distinguer la préparation des données des actions du navigateur. Vérifier quels appels consomment effectivement le quota.
2. Comparer les possibilités de réduire les requêtes redondantes ou de répartir les parcours sur des piles isolées. Retenir une solution qui permette d’étendre la suite tout en conservant les protections et les limites de l’API.
3. Documenter les mesures et la méthode à suivre lors de l’ajout de parcours.

## Critères d'acceptation

- [ ] Les mesures expliquent les réponses 429 et permettent d’évaluer la marge disponible lors de l’ajout de scénarios.
- [ ] La suite standard et les contrôles supplémentaires réussissent avec les mêmes limites API. Les parcours existants et l’isolation des données sont conservés.
- [ ] Un dépassement de quota reste visible et les protections du serveur demeurent actives.

## Tests à ajouter ou adapter

Comparer la suite standard et la suite enrichie de deux contrôles bfcache sur des piles jetables distinctes. Relever les codes HTTP, le nombre de requêtes par méthode et par fenêtre ainsi que la durée des exécutions. Vérifier aussi les parcours mobiles et le nettoyage de chaque pile.

## Points d'attention

Employer le lanceur isolé et des données synthétiques. Ne pas relever ni désactiver les limites, masquer les réponses 429 ou relancer automatiquement les échecs. Coordonner les changements avec D-60.

## Journal

- 2026-12-13 · [PR #352](https://github.com/Lulu300/carta-cocktail/pull/352), commit `c4c2eee1bf0c874644878666910a73d650f28805`. Les 34 parcours standard ont généré 145 POST, 28 PUT et 394 GET en 36 s, hors santé. Deux réponses 429 explicites et une erreur de chargement sur mobile après ajout des contrôles temporaires sur la même pile. Les essais séparés sur pile dédiée ont réussi.
- 2026-12-22 · Première phase, sans pile. Le code du limiteur montre une fenêtre fixe de 60 s par client, ouverte à sa première requête. `/api/health` est monté avant le limiteur et ne compte pas, `/uploads` non plus. Le navigateur et le client API de Playwright passent par la même adresse. Chaque chargement d’une page `/menu/` ajoute une sous-requête de nginx vers `/api/public/embed-origins`. Refusée, elle reste invisible pour l’invité, car nginx sert quand même la page.
- 2026-12-22 · Instrumentation du lanceur. Un second journal nginx, propre aux piles de test, relève chaque requête, les en-têtes `RateLimit` du backend et `Sec-Fetch-Mode`, qui distingue le navigateur du client API. Un repère servi par nginx seul marque le début de chaque parcours. Le lanceur affiche l’usage par fenêtre, le compare au compteur du backend et échoue sur toute réponse 429, même masquée. Limites et protections inchangées. Le format du journal n’a pas encore été éprouvé sur un vrai nginx.
- 2026-12-22 · Deux contrôles bfcache ajoutés, un scénario sur ordinateur et Pixel 7. Constat sur des pages synthétiques : le navigateur réduit (`headless shell`) n’a pas de bfcache et `page.goBack()` expire sur une page restaurée. Le fichier utilise donc Chromium complet et `history.back()`. `scripts/workflow/checks.mjs` rejoint le périmètre, car la vérification n’installait que le navigateur réduit. La préparation du menu filtré passe dans `e2e/support/filteredMenu.ts`, assertions inchangées. Parcours typés et listés (39 tests avec la préparation de session), pas encore exécutés.
- 2026-12-22 · Reste à faire sur le créneau : mesurer la suite standard puis enrichie sur des piles distinctes, comparer la réduction des requêtes et la répartition sur plusieurs piles, choisir, mesurer à nouveau, documenter.
- 2026-12-22 · Relecture préliminaire de `fccbcf16`, corrections demandées avant toute mesure. Des journaux synthétiques reproduisent les défauts sur l’ancienne version : abandon 499 ignoré, ligne perdue acceptée, réponse hors ordre comptée dans la fenêtre suivante, statut `000` illisible. Un 429 masqué par nginx était déjà signalé.
- 2026-12-22 · Comptage corrigé. Les en-têtes `RateLimit` prouvent qu’une requête est comptée et désignent sa fenêtre. L’heure ne sert qu’aux requêtes sans cet en-tête. Une requête sans réponse est affichée à part et comptée dans la marge la plus défavorable. Le journal relève les octets transmis au backend pour lever ce doute sur un vrai nginx. Ligne perdue, rang répété, fenêtres qui se chevauchent ou repère de parcours absent ou en double font échouer le lanceur. Une ligne perdue après la dernière réponse d’une fenêtre reste indétectable. Le rapport donne aussi le pic glissant sur 60 s. Le journal archivé ne garde que les lignes API et les repères, sans adresse ni identifiant.
- 2026-12-22 · Le contrôle bfcache attend que le service worker contrôle la page et détienne ses données avant de la quitter. Il exige toujours `persisted` et montre `notRestoredReasons` en cas d’échec. Les suites standard et enrichie partagent le même commit, `E2E_EXTRA=1` ajoute les parcours `@extra`. La suite par défaut et la matrice D-60 gardent leurs parcours.
- 2026-12-22 · Plan de mesure, sur signal du coordinateur. Une suite standard puis une enrichie, sur deux piles successives et le même commit. Vérifier d’abord sur le vrai nginx les abandons, les repères et l’accord avec le compteur du backend. Comparer ensuite fenêtres, pic glissant, codes, méthodes, parcours, routes et durées, puis évaluer la réduction des requêtes et la répartition sur plusieurs piles avant de choisir.
