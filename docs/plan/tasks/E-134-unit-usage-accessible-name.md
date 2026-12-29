---
id: E-134
title: "Inclure le nombre visible dans le nom accessible du bouton des usages d’une unité"
phase: E
lane: frontend
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: [E-117]
touches: [frontend/src/i18n/locales/admin/fr.json, frontend/src/pages/admin/UnitsPage.test.tsx]
sources: []
branch: fix/E-134-unit-usage-accessible-name
pr:
---

## Contexte

Dans [Unités](../../../frontend/src/pages/admin/UnitsPage.tsx), chaque unité utilisée propose un bouton comptant les recettes qui l’emploient. Son nom accessible précise aussi l’unité. [E-127](E-127-location-button-accessible-name.md) concerne les emplacements des bouteilles sur la carte publique.

## Problème constaté

Pour une seule recette en français, le texte visible contient le chiffre 1, absent du nom accessible. Dans les [traductions françaises](../../../frontend/src/i18n/locales/admin/fr.json), `units.usedIn_one` inclut le nombre et `units.showUsage_one` l’omet. Le même couple de textes est utilisé sur la base `00f4357e`. À 375 px sur `0788db66`, axe signale `label-content-name-mismatch` sur la liste chargée et après un échec de rafraîchissement. Aucun écart relevé au pluriel français ni dans les deux témoins anglais.

## Ce qu'il faut faire

Confirmer la cible et le nom calculé dans le navigateur. Corriger le singulier français en conservant l’action, le nom de l’unité et le texte visible complet dans le nom accessible.

## Critères d'acceptation

- [ ] Pour une ou plusieurs recettes, le nom accessible contient le libellé visible et identifie l’unité, en français et en anglais.
- [ ] La liste reste utilisable après un refus de relecture. Le bouton ouvre le dialogue attendu, puis Échap lui rend le focus tant qu’il existe.
- [ ] À zéro recette, aucun bouton d’usages ne subsiste.

## Tests à ajouter ou adapter

Dans les tests d’Unités, vérifier les noms accessibles avec les traductions réelles et comparer au texte visible, y compris après un rafraîchissement refusé. Sur build local à 375 px, refaire le contrôle axe avant et après correction. Distinguer les résultats automatisés des essais avec lecteur d’écran.

## Points d'attention

Conserver le compteur visible et le garde-fou de suppression de [E-67](E-67-inventory-gaps.md). Ne pas modifier le calcul des usages, les requêtes ou la gestion du focus à la disparition du bouton.

## Journal

- 2026-12-29 — Suivi distinct de [E-117](E-117-admin-related-queries.md). Observation sous Chromium sans fenêtre, API simulée et axe 4.14.1 sur `0788db66`. Sur `17151eba`, même écart après refus de rafraîchissement. Aucun essai vocal.
- 2026-12-29 — Sur `96940adb`, avec les traductions réelles et les deux noms d’unité explicites, le singulier français échoue au chargement et après un 429 simulé. Le bouton affiche « 1 recette » et son nom calculé sous jsdom est « Voir la recette qui utilise Pièce ». Le pluriel français et les deux témoins anglais passent.
- 2026-12-29 — Dans `15d02c02`, seul le message français `units.showUsage_one` change en production. Le nom devient « Voir 1 recette qui utilise Pièce ». Les quatre cas et six tests existants sur les usages et la suppression passent avec un seul processus Vitest. Le dialogue, ses liens, le focus du bouton après l’événement `cancel` et la cellule sans bouton après reprise à zéro sont contrôlés sous jsdom. Formatage du frontend et lint du fichier de tests réussis.
- 2026-12-29 — Restent la comparaison des deux builds à 375 px sous Chromium avec axe, le retour natif du focus par Échap, la mesure du budget public et les vérifications effectives. Aucun essai avec lecteur d’écran.
