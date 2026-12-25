---
id: E-108
title: "Dégager de la marge sous les 140 000 octets de JavaScript public"
phase: E
lane: frontend
criticite: haute
effort: M
status: done
owner: agent
depends_on: []
touches: [frontend/src/services/api.ts, frontend/src/services/http.ts, frontend/src/services/importErrors.ts, frontend/src/App.tsx, frontend/src/main.tsx, frontend/src/contexts/AuthContext.tsx, frontend/src/contexts/ConfirmContext.tsx, frontend/src/contexts/SiteSettingsContext.tsx, frontend/src/queries/availability.ts, frontend/src/queries/cocktails.ts, frontend/src/queries/public.ts, frontend/src/queries/queryClient.ts, frontend/src/utils/validationMessage.ts, frontend/src/utils/refusalDetails.ts, frontend/src/hooks/useExportFailure.tsx, frontend/src/components/admin/AdminFeedback.tsx, frontend/src/components/layout/AdminLayout.tsx, frontend/src/components/ui/ExportCocktailButton.tsx, frontend/src/components/ui/ToastStore.ts, frontend/src/i18n/locales/public/en.json, frontend/src/i18n/locales/public/fr.json, frontend/src/i18n/locales/admin/en.json, frontend/src/i18n/locales/admin/fr.json, frontend/src/test/feedback.tsx, frontend/vite.config.ts, .github/scripts/bundle-budget.mjs, .github/scripts/bundle-budget.test.mjs]
sources: ["14-audit.md §S1", "14-audit.md §Accords"]
branch: feature/E-108-public-js-headroom
pr: "#421"
---

## Contexte

Le propriétaire maintient le plafond gzip du premier chargement public. La dernière mesure citée par E-91 est de 139 986 octets. L’audit n’a pas refait la mesure.

## Problème constaté

Les appels administratifs et les lecteurs d’erreurs d’import partagent le module utilisé par les invités. Leur coût réel après compilation reste à isoler.

## Ce qu'il faut faire

Depuis `frontend`, mesurer avant et après avec `npm run build -- --sourcemap hidden` puis `node ../.github/scripts/bundle-budget.mjs dist 140`. Examiner les modules réellement embarqués. Isoler les dépendances publiques, de session et HTTP des fonctions réservées à l’administration. Empêcher leur retour dans l’entrée et le précache.

## Critères d'acceptation

- [x] La PR donne les deux poids gzip, le gain et la marge reproductible, supérieure aux variations entre builds. Viser 2 000 octets de marge comme objectif de travail, sans nouveau seuil.
- [x] Le contrôle refuse un module d’import réintroduit. Les polices et ressources publiques nécessaires restent précachées.
- [x] L’accueil, la carte, la recette hors ligne, l’authentification et l’export administrateur fonctionnent toujours.

## Tests à ajouter ou adapter

Construire deux fois avec les mêmes versions. Ajouter des cas négatifs au contrôle du poids et vérifier les appels HTTP, les erreurs, les sessions expirées et les parcours Playwright publics hors ligne et connectés.

## Points d'attention

Garder 140 000 octets, les protections du précache et la mesure actuelles. Ne pas déplacer du poids vers une requête immédiate cachée. E-95 ne concerne que le CSS. Mesurer chaque ajout public ultérieur.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (S1, Accords).
- 2026-12-25 — Découpage et extensions de périmètre (base `eca687d5`) : `services/http.ts` réunit le transport HTTP et les lectures publiques/session (sans `publicApi.ts` séparé afin de garder 8 chunks initiaux) ; `services/importErrors.ts` isole les lecteurs d’erreurs d’import/export ; `services/api.ts` conserve les appels admin et `settings.get(signal)` d’E-107. Ce découpage seul laisse 1 632 octets de marge (138 368 octets gzip), sous l’objectif de travail de 2 000 octets : périmètre étendu à `main.tsx`, `ConfirmContext.tsx`, `AdminFeedback.tsx`, `AdminLayout.tsx`, `ExportCocktailButton.tsx`, aux quatre fichiers de traduction (`common.cancel`, `common.confirm`, `common.error`), à `queries/availability.ts`, `queries/cocktails.ts` et `test/feedback.tsx` pour déplacer dialogues de confirmation et toasts hors du chargement invité. Chargement initial mesuré deux fois à l’octet près : 139 994 → 136 647 octets gzip (gain 3 347 B, marge 3 353 B, 8 requêtes JS, 22 entrées en précache pour 614,17 KiB). `.github/scripts/bundle-budget.mjs` et ses tests bloquent le retour des modules sortis dans l’entrée et le précache.
- 2026-12-25 — Phase 2 : ajout des tests de non-régression pour les routes invitées (aucun chargement dynamique admin), `common.error` en français sur `/login`, l’export admin direct sur une page recette publique (EN/FR, dialogue de réparation, toast et expiration de session) et l’annulation sur déconnexion dans `AdminLayout`. Vérification ciblée passée sur piles isolées : 162 fichiers / 2 377 tests Vitest, Smoke vert, 31/31 parcours Playwright bureau (500/600 requêtes, 100 libres au pire) et 14/14 mobile (199/600 requêtes, 401 libres au pire). PR `#421` ouverte vers `develop` ; `verify.mjs E-108 --full --json` réservé au signal suivant après avancée de `develop`.
- 2026-12-25 — Correctif de relecture (hors Docker, avant mise à niveau après `#420`) : `<Toaster />` revient à la racine dans `main.tsx` (avec `common.error` dans `locales/public/{en,fr}.json`) pour préserver le contrat E-26 sur les erreurs tardives après navigation et garder le message 401 visible sur `/login`. `AdminFeedback.tsx` ne monte plus que `ConfirmProvider`. `ToastStore.ts` ajoute `toast.clear()`, appelé par `AuthContext.login()` uniquement en cas de connexion réussie pour empêcher qu’un toast d’expiration ne réapparaisse après reconnexion. `ConfirmContext.tsx` suit l’état monté (`mountedRef`, compatible `StrictMode`) et résout immédiatement à `false` tout appel `confirm()` arrivé après démontage (ex. 409 tardif après départ d’une recette) sans promesse bloquée ni navigation indue. `.github/scripts/bundle-budget.mjs` et ses tests restent verrouillés sur `api.ts`, `importErrors.ts`, `downloadBlob.ts`, `components/admin/`, `ConfirmContext.tsx` et `ConfirmDialog.tsx` en entrée et en précache. Mesure reproduite deux fois à l’octet près : 139 994 → 137 766 octets gzip (gain 2 228 B, marge 2 234 B, 8 chunks JS, 22 entrées précache). Limite assumée : le `Toaster` reste dans le chargement initial pour garantir la visibilité des toasts hors `/admin` et sur redirection 401 ; les tests d’intégration sur les promesses différées tournent sous Vitest avec les vrais providers et MSW.
- 2026-12-25 — Mise à niveau sur `origin/develop` (`ea1d7287`, après `#420`/D-75 : planchers 90 % lignes / 85 % branches / 60 % fonctions et instructions / 80 % delta) par fusion sans réécriture d’historique. `verify.mjs E-108 --targeted --frontend-workers 4` vert sur `878bb7dc` (23/23 commandes, 162 fichiers / 2 386 tests Vitest, Smoke vert, 31/31 bureau à 501/600 requêtes soit 99 libres sans 429 ni incohérence, suivi D-83/`#422`, et 14/14 mobile à 200/600 soit 400 libres). Budget reproduit deux fois à l’octet près sur la base fusionnée (`137 766 B` gzip, marge `2 234 B`). Validation complète `verify.mjs E-108 --full --json` exécutée sur ce commit final et consignée sur la PR `#421`.
