---
id: E-115
title: "Actualiser la carte de secours dès le retour de la réponse réseau"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: in-progress
owner: agent
depends_on: [E-108]
touches: [frontend/vite.config.ts, frontend/src/pwa/registerServiceWorker.ts, frontend/src/pwa/publicApiPlugin.ts, frontend/src/pwa/menuRefresh.ts, frontend/src/services/http.ts, frontend/src/queries/public.ts, frontend/src/queries/public.test.tsx, frontend/src/queries/keys.ts, e2e/tests/offline.public.spec.ts, docs/agents/frontend.md]
sources: ["14-audit.md §Réseau", "14-audit.md §Accords"]
branch: feature/E-115-slow-menu-refresh
pr: "#435"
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
- [x] Aucune donnée privée dans le cache invité, aucune boucle de requêtes ni mise à jour d’une autre carte.

## Tests à ajouter ou adapter

Jouer un build avec service worker actif, cache chaud puis froid, réponse avant et après trois secondes, coupure, reconnexion, 404, changement de slug et session administrateur. Observer les requêtes, l’affichage et le poids gzip.

## Points d'attention

Ne pas invalider toutes les requêtes à chaque navigation. Conserver les garanties hors ligne de F-12. Distinguer ce qui est mesuré de ce qui reste hypothétique.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Réseau, Accords).
- 2026-12-25 — Phase 1 (base `b1ebdf6d08884449759d23b7e43732db0b1d9629`, branche `feature/E-115-slow-menu-refresh`) :
  - **Reproduction navigateur sur build de base** (pile isolée `carta-e115-base`, vrai service worker `/sw.js` actif ; délai appliqué uniquement quand `route.request().serviceWorker() !== null`, laissant `route.fallback()` aux requêtes de page afin de ne jamais court-circuiter `/sw.js` ; interception retirée avant `setOffline(true)` pour la coupure réelle) :
    - Cache chaud + délai 1 200 ms (< 3 s) : rendu frais en 1 315 ms, 1 requête SW (200).
    - Cache chaud + délai 3 800 ms (> 3 s) : secours servi à 3 027 ms, réponse réseau reçue à 3 834 ms (cache mis à jour), vue active et réouverture immédiate figées sur l’ancienne carte (écart confirmé).
    - Cache froid + délai 3 800 ms (> 3 s) : rendu frais en 4 328 ms, 1 requête SW (200).
    - Coupure réelle (`setOffline(true)`) puis reconnexion : secours hors ligne servi (`net::ERR_INTERNET_DISCONNECTED` → cache 200), puis 0 requête après reconnexion et vue figée (écart confirmé).
    - Cache chaud + 404 tardive à 3 800 ms : secours servi à 3 330 ms, 404 mise en cache à 3 851 ms, vue active figée sur la carte retirée (écart confirmé).
    - Cache chaud + 503 tardive à 3 800 ms : secours servi à 3 481 ms, cache 200 conservé, vue utilisable.
  - **Mesures navigateur après correction** (pile isolée `carta-e115-fixed`, même sonde) : 1 200 ms rendu en 1 310 ms (1 req SW) ; 3 800 ms secours à 3 028 ms puis vue actualisée en place à 3 863 ms (+26 ms, 1 seule req SW) ; cache froid 3 800 ms rendu en 4 372 ms (1 req SW) ; coupure réelle puis reconnexion actualisée en 26 ms (1 req) ; 404 tardive à 3 800 ms basculée sur « Menu not found » à 3 881 ms (+29 ms, 1 req SW) ; 503 tardive à 3 800 ms secours et cache 200 conservés.
  - **Historique quotas API phase 1** (plafond 600 req/min, marge calculée sur le **total** du lancement sans réponse incluses selon `scripts/test-stack/README.md §Adding a journey`, zéro 429, zéro sans réponse) :
    - Base avant correction (`chromium-public`, `carta-e2e-f0cca8c657941607`) : 18/18, total 241 req, 359 libres.
    - Passage 1 après correction (avant simplification des callbacks Workbox) : `chromium-main` (`carta-e2e-2ba58e14dc8ce43b`) 34/34, total 481 req (417 fenêtre 1 + 64 fenêtre 2, pic glissant 455/60 s distinct), **119 libres** ; `chromium-public` (`carta-e2e-07febdb047b7225a`) 20/20, total 288 req, **312 libres** ; `mobile` (`carta-e2e-0a8cc93bde2075d5`) 20/20, total 291 req, **309 libres**.
    - Passage 2 après simplification (`chromium-public` `carta-e2e-5e307bc8c9f9baf5` et `mobile` `carta-e2e-4f76f0ed82cfb133`) : `chromium-public` 20/20, total 287 req, **313 libres** ; `mobile` 20/20, total 291 req, **309 libres**.
- 2026-12-25 — Phase 2 (durcissement des cas limites, mesure exacte et préparation de la vérification ciblée) :
  - **Correction ciblée et garde-fous** (sans toucher `registerServiceWorker.ts`, sans baisser le délai de 3 s, sans rechargement ni invalidation globale) :
    - `frontend/vite.config.ts` : plugin Workbox `public-api` (`requestWillFetch`, `cachedResponseWillBeUsed`, `cacheWillUpdate`, `cacheDidUpdate`) avec compteur monotone `cartaPublicApi`, contrôle `!Authorization`, rejet d’une réponse antérieure à une réponse plus récente (y compris 200 tardive après 404 plus récente) avant mise en cache et après lecture JSON, et `postMessage` ciblé sur `event.clientId`.
    - `frontend/src/queries/keys.ts` : `publicGuestQueryForPath` relie `/api/public/menus`, `/api/public/menus/:slug`, `/api/public/cocktails/:id` et `/api/public/units` aux seules clés invitées avec identité attendue (`kind`, `slug`, `id`).
    - `frontend/src/pwa/menuRefresh.ts` (`menuRefresh.test.ts`) : validation d’origine (`event.origin`), de contrôleur (`event.source === controller`) et d’identité de charge utile (`slug`, `id`, tableau), mise à jour sur place via `setQueryData` (0 requête supplémentaire, aucune boucle), suivi des chemins servis par secours (`hasPublicFallbackPath`, `publicFallbackVersion`, `clearPublicFallbackPath`) et invalidation ciblée (`exact: true, refetchType: 'active'`) à la reconnexion.
    - `frontend/src/queries/public.ts` (`public.test.tsx`) : abonnement `useLayoutEffect` réservé au lecteur invité (détaché en session admin) avant la première requête ; `staleTime` passe à `0` pour le seul chemin en attente de rafraîchissement lorsqu’une vue est quittée avant le retour tardif puis rouverte, puis rétablit la fraîcheur de 5 min dès qu’une lecture réseau en ligne réussit sans secours.
    - `e2e/tests/offline.public.spec.ts` : couverture réelle sur réseau lent (> 3 s), isolation d’un autre slug en SPA, 503 transitoire, réponse 200 antérieure arrivant après une 404 plus récente dans un second onglet, 404 tardive avec isolation de l’aperçu admin, et coupure réelle suivie de reconnexion.
  - **Poids, précache, couverture, tailles et complexité** :
    - Poids JS initial gzip exact : `138,06 kB` avant → **`139 269 octets`** (`139,27 kB`) après sur `140 000 octets` (marge `731 octets`) ; précache `sw.js` 22 fichiers, polices latines présentes, 0 code admin, 0 media query en syntaxe range.
    - Couverture paquet `frontend` (166 fichiers, 2 498 tests) : lignes `99,68 %`, branches `96,04 %`, fonctions `98,71 %`, instructions `99,19 %`. Couverture différentielle : `frontend` **`100 %`** (`142/142` : `keys.ts` 18/18, `public.ts` 45/45, `menuRefresh.ts` 79/79) ; `backend` non modifié (N/A).
    - Tailles et scores ESLint `complexity` (seuil indicatif 10) : `frontend/src/queries/keys.ts` 97 lignes (max 10 sur `publicGuestQueryForPath`) ; `frontend/src/pwa/menuRefresh.ts` 200 lignes (max 9 sur `applyPublicRefreshMessage`, borne 200 lignes respectée, fonctions découpées pour garder la validation d’origine, d’identité et le suivi de secours lisibles) ; `frontend/src/queries/public.ts` 202 lignes (max 5 sur `finishGuestRead` et `guestAwareStaleTime`, +2 lignes au-delà de 200 liées aux commentaires JSDoc et au branchement invité) ; `frontend/vite.config.ts` 289 lignes (`cacheDidUpdate` à **14** : dépassement justifié parce que `workbox-build` sérialise chaque callback de plugin isolément par `.toString()` sans pouvoir appeler de fonction auxiliaire externe, et ce callback regroupe les gardes `usedFallback`, `!Authorization`, `clientId`, statut 200/404, existence du client et contrôle anti-désordre post-JSON) ; `e2e/tests/offline.public.spec.ts` 258 lignes.
    - Limites : essais navigateur exécutés sur Chromium (bureau et Pixel 7 émulé) ; Safari 16 physique et Firefox vérifiés par compatibilité d’API uniquement (`clients.get`, `postMessage`, `WeakMap`, `Map`, `Set`, `URL`, cible Vite `safari16`, 0 syntaxe range CSS). La sonde de latence injecte un délai artificiel côté service worker sans simuler une congestion TCP complète.
  - **Vérification ciblée sous garde** sur le commit propre `f519eb9a1d1cfaafaf1e8b47bf972419c1ab0fb7` (`base: b1ebdf6d08884449759d23b7e43732db0b1d9629`, PR `#435`) : `node scripts/workflow/verify.mjs E-115 --targeted --frontend-workers 3 --json` → `status: passed`, `dirty: false`, `complete: false` (mode ciblé, `--full` différé après #434), 23/23 commandes vertes dont `compose-parity.test.mjs`, Smoke (`carta-smoke-ad044162d9403818`) et E2E sur piles isolées (plafond 600 req/min, zéro 429, zéro sans réponse, marge calculée sur le total) :
    - `chromium-main` (`carta-e2e-a0987b621089b6b8`) : 34/34, total 483 req, **117 libres**.
    - `chromium-public` (`carta-e2e-ee7939b114d3d356`) : 20/20, total 297 req (base 241), **303 libres** ; coûts ajoutés : 42 req (réseau lent/désordre/404/503/isolation) et 12 req (coupure/reconnexion) ; F-12 inchangé à 11 req.
    - `mobile` Pixel 7 (`carta-e2e-35849f0423f5a01a`) : 20/20, total 295 req, **305 libres**.
    - Toutes les piles d’E-115 ont été retirées et contrôlées par inventaire. Preuves dans `/private/tmp/oacp-501/847dbf64/run-z4uSGQ/carta.hGF15c`.
- 2026-12-25 — Reprise après relecture intermédiaire sur PR `#435` et fusion de `origin/develop` (`7bf5f78849583c09aa99da1f4fdc6186617a94f4` après `#434`, commit de fusion `b727f68bad61f8d40121b51a620273f31ca4c896`) :
  - **Extensions de `touches` motivées** : `frontend/src/pwa/publicApiPlugin.ts` (extraction des callbacks Workbox de `vite.config.ts` pour couvrir la logique d’ordre par Vitest et la couverture différentielle sans alourdir le bundle navigateur) et `docs/agents/frontend.md` (documentation du mécanisme dans la section Progressive web app).
  - **Correction des 6 constats et remarques mineures** (avec témoins qui échouaient sur `f519eb9a` puis passent, preuves `witnesses-client-before.txt`, `witness-sw-before.txt` et `witnesses-after.txt`) :
    1. Lecture tardive du secours après `carta:public-updated` (200 ou 404) : `snapshotGuestRead` / `resolveGuestRead` dans `menuRefresh.ts` et helper commun `runGuestRead` dans `public.ts` conservent la mise à jour appliquée au lieu de l’écraser par l’ancien secours.
    2. Onglet en secours oublié quand un second onglet reçoit une réponse plus récente : `publicApiRefreshPlugin` suit les onglets en secours (`waiters`) et diffuse l’état récent (200 ou 404) dès `cacheDidUpdate` (et en rattrapage lors du rejet dans `cacheWillUpdate`).
    3. Ancien 200 au corps lent écrasant une 404 plus récente dans Cache Storage : `cacheWillUpdate` lit le corps entier (`await response.arrayBuffer()`) avant de comparer `seq` et renvoie une `Response` tamponnée.
    4. Refus d’accès au getter `navigator.serviceWorker` (`SecurityError`) : `readServiceWorker`, `defaultTarget` et `isTrustedMessageEvent` protègent les accès par `try/catch` ; vérifié en test unitaire et en navigateur réel (`offline.public.spec.ts`, 0 `pageerror`).
    5. Reconnexion double requête / marqueur périmé : `invalidateFallbackQueries` passe `cancelRefetch: false`, l’écouteur `online` est différé d’une micro-tâche pour laisser `onlineManager` se mettre à jour avant l’invalidation, et l’état hors ligne est évalué à la réception ; vérifié à 1 requête sans annulation et 0 requête à la visite suivante dans les 5 min.
    6. Tests d’ordre et synchronisation : `publicApiPlugin.test.ts` exécute les callbacks Workbox (y compris ré-sérialisés par `new Function`) ; `offline.public.spec.ts` vérifie les deux onglets, attend la mise à jour réelle du cache puis contrôle un rechargement hors ligne authentique (sans routeur) restant en 404.
    - Remarques mineures traitées : validation de charge utile avant effacement du marqueur dans `menuRefresh.ts`, retrait des contrôles `Authorization` redondants dans les callbacks (filtrés par `urlPattern`), factorisation `runGuestRead` dans `public.ts`, documentation dans `docs/agents/frontend.md`.
  - **Sonde multi-moteurs réelle** (pile isolée `carta-e115-engines` + proxy HTTP local de latence 3 600 ms derrière `/sw.js`, `engines-probe.json`) : `event.origin === window.location.origin` et `event.source === navigator.serviceWorker.controller` confirmés sur **Chromium 159** (secours 3 317 ms → maj 4 095 ms, reconnexion 23 ms), **Firefox 159.0** (secours 3 372 ms → maj 4 161 ms ; limite observée : `context.setOffline(false)` sous Firefox headless Playwright n’a pas déclenché l’événement `online`) et **WebKit 27.2** (secours 3 338 ms → maj 4 124 ms, reconnexion 26 ms ; limite : WebKit Playwright récent ne remplace pas un essai Safari 16 physique, vérifié par compatibilité d’API et cible `safari16` uniquement).
  - **Poids, tailles, complexité et vérification ciblée** (commit `a22c87aa57faa24a2ca3c2c81f27b2c31906dce4`, base `7bf5f78849583c09aa99da1f4fdc6186617a94f4`) :
    - Poids JS initial gzip exact : `139 388 octets` / `140 000 octets` (`139,39 kB`, `+1 331 octets` depuis la base E-111 à `138 057 octets`, marge `612 octets`) ; précache `sw.js` 22 fichiers, 0 code admin, 0 syntaxe range CSS.
    - Tailles et complexité ESLint (`complexity`) : `vite.config.ts` 207 l. (max 7), `publicApiPlugin.ts` 212 l. (`cacheWillUpdate` à **12** : sérialisé isolément par `workbox-build` sans fonction auxiliaire externe, regroupe tampon de corps, rejet hors ordre, rattrapage d’onglet en secours et décodage JSON), `menuRefresh.ts` 256 l. (max 9 ; dépassement de 200 l. dû aux types exportés, commentaires JSDoc et gardes d’origine/contrôleur/réconciliation), `keys.ts` 97 l. (max 10), `public.ts` 180 l. (max 5), `offline.public.spec.ts` 320 l.
    - `verify.mjs E-115 --targeted --json --frontend-workers 2` : `status: passed`, `dirty: false`, 23/23 commandes vertes (`167` fichiers / `2 510` tests frontend, Smoke `carta-smoke-4f45560291841656`, E2E sur 600 req/min, zéro 429, zéro sans réponse) : `chromium-main` (`carta-e2e-ee1851490f31190a`) 34/34, total 484 req (**116 libres**) ; `chromium-public` (`carta-e2e-4670211f53ba9958`) 20/20, total 299 req (**301 libres**, parcours ajoutés 43 et 16 req, F-12 11 req) ; `mobile` (`carta-e2e-ea18b3eb39f98f18`) 20/20, total 301 req (**299 libres**). Inventaire Docker vide après retrait.
