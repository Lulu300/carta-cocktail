---
id: E-74
title: "Distinguer le seuil d’alerte et la quantité à racheter"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: [D-54]
touches: [frontend/src/components/admin/shortages/, frontend/src/i18n/locales/admin/, frontend/src/pages/admin/ShortagesPage.test.tsx, docs/plan/tasks/E-82-unreachable-alert-hint.md, docs/plan/tasks/C-85-shortage-descriptions.md, docs/plan/tasks/E-84-shortage-section-landmarks.md]
sources: ["13-produit.md §Le résumé de pénurie"]
branch: fix/E-74-shortage-target
pr: 376
---

## Contexte

Le seuil détermine quelles catégories afficher. La cible décrit le stock souhaité après achat.

## Problème constaté

Le test actuel réclame un texte affirmant que 1 plus 1,3 atteint 3. La quantité calculée concerne le seuil de 2,3.

## Ce qu'il faut faire

Présenter l’écart à la cible en équivalents de bouteilles et conserver le seuil à part. Faire relire les deux textes français et anglais.

## Critères d'acceptation

- [x] Pour une cible de 3 avec une bouteille restante et un seuil à 2,3, la quantité manquante annoncée est 2.
- [x] Avec 20 % restants et une cible de 1, elle est 0,8 même si le seuil vaut 30 %.

## Tests à ajouter ou adapter

Remplacer les assertions erronées par des cas chiffrés indépendants de la formule applicative. Couvrir les seuils de 0 et 100 %, une alerte désactivée et l’arrondi.

## Points d'attention

Ne pas changer la règle serveur de déclenchement. Des capacités différentes ne se comparent pas directement en millilitres.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-22 — Première phase. La carte annonce l'écart à la cible (`desiredStock × 100 − totalPercent`, arrondi au dixième supérieur) et garde le seuil à part, sous le libellé « Seuil d'alerte » au lieu de « Stock nécessaire ». La règle serveur ne change pas et la barre reste rapportée au seuil. Une alerte désactivée n'est jamais listée par le serveur (déjà testé côté backend) ; le texte affiché dans ce cas est testé en français et en anglais sur `useStockWording`. Tests ciblés, types, lint et format passent. Restent la validation complète, le contrôle de rendu à 375 px et la relecture indépendante.
- 2026-12-22 — Relecture indépendante de `b3415d54` favorable sur le fond. Assertions françaises ajoutées pour les seuils de 0 et 100 % et le pluriel avec une cible de 3 et un stock de 1. La clarté de la barre sera jugée au rendu à 375 px.
- 2026-12-22 — Ajout au périmètre des fiches [E-82](E-82-unreachable-alert-hint.md) (formulaire de catégorie annonçant « sous 0 bouteille ») et [C-85](C-85-shortage-descriptions.md) (descriptions OpenAPI et MCP confondant seuil et cible), pour consigner deux constats préexistants sans les corriger ici. Identifiants réservés par le coordinateur.
- 2026-12-22 — Intégration de `develop` à `319d2030` par le commit de fusion `58c1511f`, sans conflit.
- 2026-12-22 — Contrôle de rendu à 375 px en français et en anglais, dans Chromium avec une API simulée, sans pile. La barre presque pleine se lisait comme un objectif presque atteint alors qu'il manquait 0,8 bouteille : elle porte désormais la légende « Stock restant par rapport au seuil d'alerte ». Un nom de type long faisait défiler la page (479 px) : le badge est limité à la moitié de la carte et passe à la ligne, le nom coupe les mots trop longs. L'administration reste sombre quel que soit le thème choisi, comme prévu. Axe signale seulement `landmark-unique` : les sections « Bouteilles » et « Cocktails » de deux cartes au même total portent le même nom. Ce constat précède E-74 et n'est pas corrigé ici.
- 2026-12-22 — Relecture intermédiaire de `9237ac5e`, changements demandés : le badge de type utilise désormais `rounded-card` au lieu de `rounded-xl`, hors des deux rayons documentés.
- 2026-12-22 — Nouveau contrôle à 375 et 1024 px, français et anglais, avec les deux préférences système (l'administration ne rend que le thème sombre) et une API simulée. Montants corrects, aucun débordement ni chevauchement, badge long sans espace compris. Dans les cartes étroites à 1024 px, les noms et types extrêmes se coupent au milieu des mots. Le script sort en échec à cause du seul `landmark-unique`, préexistant.
- 2026-12-22 — Ajout au périmètre de la fiche [E-84](E-84-shortage-section-landmarks.md) pour `landmark-unique`, non corrigé ici.
- 2026-12-22 — Tâche terminée dans la [PR #376](https://github.com/Lulu300/carta-cocktail/pull/376). La vérification ciblée passe sur `9237ac5e` (2 033 tests frontend, Smoke, 27 parcours sur ordinateur et 13 sur Pixel 7, aucun 429). La vérification complète et la relecture de la tête finale sont consignées dans la PR.
