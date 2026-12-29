---
id: E-134
title: "Inclure le nombre visible dans le nom accessible du bouton des usages d’une unité"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [E-117]
touches: [frontend/src/i18n/locales/admin/fr.json, frontend/src/pages/admin/UnitsPage.test.tsx, docs/plan/tasks/D-85-frontend-semver-audit.md]
sources: []
branch: fix/E-134-unit-usage-accessible-name
pr: 490
---

## Contexte

Dans [Unités](../../../frontend/src/pages/admin/UnitsPage.tsx), chaque unité utilisée propose un bouton comptant les recettes qui l’emploient. Son nom accessible précise aussi l’unité. [E-127](E-127-location-button-accessible-name.md) concerne les emplacements des bouteilles sur la carte publique.

## Problème constaté

Pour une seule recette en français, le texte visible contient le chiffre 1, absent du nom accessible. Dans les [traductions françaises](../../../frontend/src/i18n/locales/admin/fr.json), `units.usedIn_one` inclut le nombre et `units.showUsage_one` l’omet. Le même couple de textes est utilisé sur la base `00f4357e`. À 375 px sur `0788db66`, axe signale `label-content-name-mismatch` sur la liste chargée et après un échec de rafraîchissement. Aucun écart relevé au pluriel français ni dans les deux témoins anglais.

## Ce qu'il faut faire

Confirmer la cible et le nom calculé dans le navigateur. Corriger le singulier français en conservant l’action, le nom de l’unité et le texte visible complet dans le nom accessible.

## Critères d'acceptation

- [x] Pour une ou plusieurs recettes, le nom accessible contient le libellé visible et identifie l’unité, en français et en anglais.
- [x] La liste reste utilisable après un refus de relecture. Le bouton ouvre le dialogue attendu, puis Échap lui rend le focus tant qu’il existe.
- [x] À zéro recette, aucun bouton d’usages ne subsiste.

## Tests à ajouter ou adapter

Dans les tests d’Unités, vérifier les noms accessibles avec les traductions réelles et comparer au texte visible, y compris après un rafraîchissement refusé. Sur build local à 375 px, refaire le contrôle axe avant et après correction. Distinguer les résultats automatisés des essais avec lecteur d’écran.

## Points d'attention

Conserver le compteur visible et le garde-fou de suppression de [E-67](E-67-inventory-gaps.md). Ne pas modifier le calcul des usages, les requêtes ou la gestion du focus à la disparition du bouton.

## Journal

- 2026-12-29 — Suivi distinct de [E-117](E-117-admin-related-queries.md). Observation sous Chromium sans fenêtre, API simulée et axe 4.14.1 sur `0788db66`. Sur `17151eba`, même écart après refus de rafraîchissement. Aucun essai vocal.
- 2026-12-29 — Sur `96940adb`, avec les traductions réelles et les deux noms d’unité explicites, le singulier français échoue au chargement et après un 429 simulé. Le bouton affiche « 1 recette » et son nom calculé sous jsdom est « Voir la recette qui utilise Pièce ». Le pluriel français et les deux témoins anglais passent.
- 2026-12-29 — Dans `15d02c02`, seul le message français `units.showUsage_one` change en production. Le nom devient « Voir 1 recette qui utilise Pièce ». Les quatre cas et six tests existants sur les usages et la suppression passent avec un seul processus Vitest. Le dialogue, ses liens, le focus du bouton après l’événement `cancel` et la cellule sans bouton après reprise à zéro sont contrôlés sous jsdom. Formatage du frontend et lint du fichier de tests réussis.
- 2026-12-29 — Chromium 159.0.8154.6 à 375 × 812 px, axe 4.14.1 et API simulée. Sur `96940adb`, le nom calculé omet le chiffre de « 1 recette » au chargement et après le 429. Axe attribue les deux violations de `label-content-name-mismatch` au bouton lui-même. Les six témoins passent. Sur `15d02c02`, le nom « Voir 1 recette qui utilise Pièce » inclut le texte visible et les huit contrôles passent. L’entrée publique et les modules préchargés totalisent 139 991 octets gzip sur `96940adb` et 139 999 sur `15d02c02`. Le précache de 20 fichiers est validé sur chaque build.
- 2026-12-29 — Sur ces deux révisions, Entrée ouvre le dialogue avec les liens attendus et Échap restitue le focus visible au même bouton dans les 16 observations. Aucun débordement horizontal du document ni rognage détecté. La suppression d’une unité utilisée affiche l’aide sans DELETE. À la reprise sans recette, les huit parcours ferment le dialogue et retirent le bouton. Le focus revient sur `body`, puis Tab atteint un bouton connecté qui correspond à `:focus-visible` et dont le rectangle est dans la fenêtre. La sonde ne relève ni son identité ni un éventuel recouvrement. Par révision, 16 observations de contraste de la page restent indéterminées, sans attribution à ce bouton. Aucun essai avec lecteur d’écran ni mesure de quota réel.
- 2026-12-29 — Fusion locale de `c130e8be` avec [E-138](E-138-public-query-keys.md) et [E-90](E-90-shortage-card-titles-print.md) dans `07360801`. Les diffs des deux apports sont identiques avant et après intégration. Sur ce commit propre, une construction avec cartes de sources cachées sous Node 26.15.0 donne 139 867 octets gzip pour les six scripts initiaux, soit 133 octets de marge. Le contrôle officiel valide le précache de 20 fichiers. Aucun nouveau passage en navigateur sur cette fusion. Restent les vérifications effectives et la relecture de la tête finale.
- 2026-12-29 — Sur `a87eebfd94ab31a68b0e17ab339461b04de11b21` propre, base `c130e8be9513b43430b4d1a369647964b4836a40`, les 23 commandes du ciblé passent sans relance ni chemin hors périmètre. Les 557 tests Node et 3 202 tests frontend passent, dont les 34 tests d’Unités. Les deux passages Smoke et les 87 exécutions Playwright, quatre préparations comprises, réussissent. Ce ciblé ne répète ni la comparaison axe du bouton ni la mesure du budget public. La validation complète, les couvertures et la relecture de la tête finale restent à faire.
- 2026-12-29 — Quota réel sur `a87eebfd`. Les journaux recensent 458 appels pour `chromium-main`, 186 pour `chromium-menus`, 345 pour `chromium-public` et 344 pour `mobile`. Les 345 appels de `chromium-public` incluent un GET sans réponse, pour 344 au compteur API et 255 de réserve sur 600. Au total, 278 réponses 304 et trois appels sans réponse sont inclus. Aucun appel hors fenêtre ni 429. La réserve minimale est de 142 requêtes.
- 2026-12-29 — Extension de `touches` à la seule fiche [D-85](D-85-frontend-semver-audit.md) pour suivre séparément l’alerte modérée de npm également relevée sur [E-119](E-119-localized-search-order.md). Le verrou frontend est identique à celui de la base. E-134 ne modifie aucune dépendance.
- 2026-12-29 — PR nº 490. Intégration de `2716c8072993256121e82fd3ca080332be55764f` après [E-132](E-132-bottle-recipe-queries.md) dans `cb8b2bb89111f2df75409ee17761e30535de07c2`. Les deux apports sont conservés à l’identique. Les 23 commandes du ciblé passent sur cette tête propre, dont 557 tests Node, 3 212 tests frontend avec les 34 tests d’Unités, deux passages Smoke et 87 exécutions Playwright. La comparaison axe du bouton et les budgets précédents restent attachés à leurs builds respectifs.
- 2026-12-29 — Sur `cb8b2bb8`, les mêmes profils dans le même ordre totalisent 466, 188, 347 et 349 appels, dont 288 réponses 304 et deux appels sans réponse. Le compteur API indique respectivement 466, 188, 346 et 349. Réserves prudentes de 134, 412, 253 et 251 sur 600. Aucun appel hors fenêtre ni 429. Le bilan complet de la tête finale est à consigner dans la PR.
