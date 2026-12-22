---
id: E-74
title: "Distinguer le seuil d’alerte et la quantité à racheter"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: in-progress
owner: agent
depends_on: [D-54]
touches: [frontend/src/components/admin/shortages/, frontend/src/i18n/locales/admin/, frontend/src/pages/admin/ShortagesPage.test.tsx]
sources: ["13-produit.md §Le résumé de pénurie"]
branch: fix/E-74-shortage-target
pr:
---

## Contexte

Le seuil détermine quelles catégories afficher. La cible décrit le stock souhaité après achat.

## Problème constaté

Le test actuel réclame un texte affirmant que 1 plus 1,3 atteint 3. La quantité calculée concerne le seuil de 2,3.

## Ce qu'il faut faire

Présenter l’écart à la cible en équivalents de bouteilles et conserver le seuil à part. Faire relire les deux textes français et anglais.

## Critères d'acceptation

- [ ] Pour une cible de 3 avec une bouteille restante et un seuil à 2,3, la quantité manquante annoncée est 2.
- [ ] Avec 20 % restants et une cible de 1, elle est 0,8 même si le seuil vaut 30 %.

## Tests à ajouter ou adapter

Remplacer les assertions erronées par des cas chiffrés indépendants de la formule applicative. Couvrir les seuils de 0 et 100 %, une alerte désactivée et l’arrondi.

## Points d'attention

Ne pas changer la règle serveur de déclenchement. Des capacités différentes ne se comparent pas directement en millilitres.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-22 — Première phase. La carte annonce l'écart à la cible (`desiredStock × 100 − totalPercent`, arrondi au dixième supérieur) et garde le seuil à part, sous le libellé « Seuil d'alerte » au lieu de « Stock nécessaire ». La règle serveur ne change pas et la barre reste rapportée au seuil. Une alerte désactivée n'est jamais listée par le serveur (déjà testé côté backend) ; le texte affiché dans ce cas est testé en français et en anglais sur `useStockWording`. Tests ciblés, types, lint et format passent. Restent la validation complète, le contrôle de rendu à 375 px et la relecture indépendante.
