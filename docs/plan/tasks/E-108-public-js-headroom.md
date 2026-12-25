---
id: E-108
title: "Dégager de la marge sous les 140 000 octets de JavaScript public"
phase: E
lane: frontend
criticite: haute
effort: M
status: todo
owner: agent
depends_on: []
touches: [frontend/src/services/api.ts, frontend/src/services/http.ts, frontend/src/services/publicApi.ts, frontend/src/services/importErrors.ts, frontend/src/App.tsx, frontend/src/contexts/AuthContext.tsx, frontend/src/contexts/SiteSettingsContext.tsx, frontend/src/queries/public.ts, frontend/src/queries/queryClient.ts, frontend/src/utils/validationMessage.ts, frontend/src/utils/refusalDetails.ts, frontend/src/hooks/useExportFailure.tsx, frontend/vite.config.ts, .github/scripts/bundle-budget.mjs, .github/scripts/bundle-budget.test.mjs]
sources: ["14-audit.md §S1", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Le propriétaire maintient le plafond gzip du premier chargement public. La dernière mesure citée par E-91 est de 139 986 octets. L’audit n’a pas refait la mesure.

## Problème constaté

Les appels administratifs et les lecteurs d’erreurs d’import partagent le module utilisé par les invités. Leur coût réel après compilation reste à isoler.

## Ce qu'il faut faire

Depuis `frontend`, mesurer avant et après avec `npm run build -- --sourcemap hidden` puis `node ../.github/scripts/bundle-budget.mjs dist 140`. Examiner les modules réellement embarqués. Isoler les dépendances publiques, de session et HTTP des fonctions réservées à l’administration. Empêcher leur retour dans l’entrée et le précache.

## Critères d'acceptation

- [ ] La PR donne les deux poids gzip, le gain et la marge reproductible, supérieure aux variations entre builds. Viser 2 000 octets de marge comme objectif de travail, sans nouveau seuil.
- [ ] Le contrôle refuse un module d’import réintroduit. Les polices et ressources publiques nécessaires restent précachées.
- [ ] L’accueil, la carte, la recette hors ligne, l’authentification et l’export administrateur fonctionnent toujours.

## Tests à ajouter ou adapter

Construire deux fois avec les mêmes versions. Ajouter des cas négatifs au contrôle du poids et vérifier les appels HTTP, les erreurs, les sessions expirées et les parcours Playwright publics hors ligne et connectés.

## Points d'attention

Garder 140 000 octets, les protections du précache et la mesure actuelles. Ne pas déplacer du poids vers une requête immédiate cachée. E-95 ne concerne que le CSS. Mesurer chaque ajout public ultérieur.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (S1, Accords).
