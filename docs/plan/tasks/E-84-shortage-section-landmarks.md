---
id: E-84
title: "Nommer de façon unique les sections des cartes de pénurie"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [E-74]
touches: [frontend/src/components/admin/shortages/, frontend/src/pages/admin/ShortagesPage.test.tsx, frontend/src/i18n/locales/admin/, docs/plan/tasks/E-89-availability-warning-contrast.md, docs/plan/tasks/E-90-shortage-card-titles-print.md]
sources: ["13-produit.md §Le résumé de pénurie"]
branch: feature/E-84-shortage-section-landmarks
pr: 395
---

## Contexte

Chaque carte de pénurie a une section « Bouteilles de cette catégorie (n) » et une section « Cocktails qui l'utilisent (n) », chacune exposée comme une région nommée par son titre.

## Problème constaté

Deux cartes avec le même total donnent le même nom à leurs régions : axe signale `landmark-unique`, et un lecteur d'écran ne peut pas les distinguer dans la liste des régions. Le constat précède E-74 : ces sections et leurs noms ne sont pas modifiés par cette tâche. Il a été relevé sur la version après E-74, au contrôle de rendu à 375 et 1024 px en français et en anglais, avec trois éléments signalés par passage.

Limites du constat : API simulée dans Chromium, sans pile ni lecteur d'écran réel, et avec des totaux volontairement identiques entre cartes. La version avant E-74 n'a pas été mesurée au navigateur.

## Ce qu'il faut faire

Donner à chaque région un nom qui identifie sa catégorie, ou retirer le rôle de région, sans alourdir les titres visibles.

## Critères d'acceptation

- [x] Avec au moins deux cartes aux mêmes totaux de bouteilles et de cocktails, axe ne signale plus `landmark-unique`, en français et en anglais.
- [x] Les titres visibles et les liens des cartes restent compréhensibles et inchangés au clavier.

## Tests à ajouter ou adapter

Passer axe dans `ShortagesPage.test.tsx` avec plusieurs cartes de même total, en français et en anglais, et le confirmer dans un navigateur.

## Points d'attention

Deux catégories peuvent avoir des noms traduits proches : vérifier l'unicité sur le nom affiché.

## Journal

- 2026-12-22 — Créée depuis le contrôle de rendu de E-74 (PR #376). Identifiant réservé par le coordinateur.
- 2026-12-23 — Retrait du rôle de région des blocs « Bouteilles » et « Cocktails » (autre possibilité de la fiche). Aucun texte, lien ni fichier d'i18n modifié. Ajouter le nom de catégorie aux régions ne suffirait pas : d'après le schéma, `Category.name` est unique mais pas ses traductions (déduction). La carte reste un `article` nommé par sa catégorie, avec ses titres h3.
- 2026-12-23 — Essais, phase légère sous Node 26.15.0, base `1d8f4458`. Mêmes cas (commit `aa67d152`) joués avec le composant de la base puis de la branche : sur la base, les quatre cas axe (FR et EN, liste fermée et ouverte) signalent `landmark-unique` et la présence de régions dans les cartes, et les 28 autres tests passent ; sur la branche, 32/32 passent. La violation est d'impact « moderate » : le test lit `violations` directement, car `toHaveNoViolations` ne retient que « serious » et « critical ».
- 2026-12-23 — Déductions non essayées : un lecteur d'écran ne propose plus ces blocs dans sa liste de régions (aucune navigation au lecteur d'écran essayée) ; l'administration reste sombre sous les préférences système claire et sombre ; la règle d'impression `header, nav` de `index.css` masquerait l'en-tête des cartes quand le panneau de liste est fermé, défaut antérieur à confirmer sur la base et la tête.
- 2026-12-23 — Reste à faire : intégrer la dernière base, contrôle navigateur comparatif (quatre cartes, 375 et 1024 px, FR et EN, préférences claire et sombre, Tab et Maj+Tab, liens, panneau fermé, ouvert valide et invalide, captures et PDF), `verify.mjs E-84 --full --json`, puis cocher les critères. jsdom ne vérifie ni le rendu ni l'impression, et le test clavier part du premier lien d'une seule carte.
- 2026-12-23 — Extension de `touches` aux deux fiches de suivi, à la demande du coordinateur, sans mise en œuvre. E-89 : brouillon relu par le coordinateur, copié à l'identique, pour le suivi accessibilité du lot 11 ; son constat de contraste vient de la PR #394 (C-78), déjà fusionnée. E-90 : titres de cartes absents à l'impression, observé sur la base et la tête pendant le contrôle de cette fiche.
- 2026-12-23 — Clôture. `develop` (`cf3b8b46`) intégré par le commit de fusion `217b8ad7`, sans conflit. Les mentions « reste à faire » ci-dessus sont soldées.
- 2026-12-23 — Mesuré au navigateur sur `217b8ad7`, face à `cf3b8b46` : deux builds de production, Chromium de Playwright sans interface, API simulée, quatre cartes (totaux égaux pour Vodka et Rum, deux « Gin sec » ou « Dry gin »), 375 et 1024 px, FR et EN, préférences système claire et sombre émulées. axe sur le document entier, toutes gravités : la base ne signale que `landmark-unique`, la tête ne signale rien, liste fermée, ouverte valide et ouverte invalide. Régions dans l'arbre d'accessibilité : 8 puis 9 sur la base, 0 puis 1 sur la tête. Titres, articles, ordre Tab et Maj+Tab sur les 18 liens et leurs cibles, focus visible : conservés. Les 492 comparaisons de captures (base et tête, puis clair et sombre sur la tête) n'ont aucun pixel différent. Aucun débordement horizontal, aucune erreur de page, aucune requête imprévue.
- 2026-12-23 — Impression mesurée en média `print` et sur les PDF : liste valide seule ou message d'attente seul, sans l'emplacement fictif des bouteilles (F-24 conservé) ; texte identique sur la base et la tête dans les trois états. Panneau fermé, les titres des cartes manquent sur les deux versions : défaut antérieur, suivi par [E-90](E-90-shortage-card-titles-print.md).
- 2026-12-23 — Limites : API simulée ; préférences système émulées, aucun réglage de la machine changé ; service worker bloqué, comportement PWA non exercé par ce contrôle ; Chromium seul. Aucune navigation au lecteur d'écran essayée : l'effet sur la liste des régions reste déduit de l'arbre d'accessibilité.
- 2026-12-23 — `verify.mjs E-84 --targeted` réussi sur `1bb16b1d` (2203 tests frontend, smoke, 29 parcours Chromium et 14 Pixel 7, au plus 475 requêtes sur 600 par minute). Le bilan complet du commit final est dans la PR.
