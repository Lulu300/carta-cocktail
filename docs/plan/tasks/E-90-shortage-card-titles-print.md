---
id: E-90
title: "Imprimer les titres des cartes de pénurie"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: []
touches: [frontend/src/index.css, frontend/src/components/admin/shortages/ShortageCard.tsx, e2e/tests/]
sources: []
branch: fix/E-90-shortage-card-titles-print
pr: 487
---

## Contexte

Constat fait pendant [E-84](E-84-shortage-section-landmarks.md) (PR #395), au contrôle d'impression de `/admin/shortages`. Chaque carte de pénurie place le nom de sa catégorie et le badge de son type dans un élément `header`.

E-84 ne modifie aucun CSS. Le défaut est donc traité à part.

## Problème constaté

Quand le panneau « Liste des courses » est fermé, la page imprimée ne montre ni les noms des catégories ni leurs types. Les quantités, les bouteilles et les cocktails restent imprimés, sans qu'on sache à quelle catégorie ils appartiennent.

### Observé dans le navigateur

- Sur `develop` au commit `cf3b8b46` et sur la branche E-84 au commit `217b8ad7`, avec les mêmes résultats.
- Deux builds de production, API simulée, quatre cartes, Chromium de Playwright sans interface, à 375 et 1024 px, en anglais et en français.
- En média `print`, aucun des quatre titres de carte n'est visible et le texte du PDF ne les contient pas.
- Panneau ouvert, seule la liste des courses (ou le message d'attente) est imprimée : ce cas n'est pas touché.

### Déduit de la lecture du code

La règle d'impression de `frontend/src/index.css` (lignes 212 à 215) masque tout `header` et tout `nav`. Elle vise l'habillage de l'application lors de l'impression d'une fiche recette et date du premier commit (`ee14d7c3`). Elle atteint aussi le `header` de `ShortageCard`.

Les PDF du contrôle, produits avec les fonds imprimés, gardent le thème sombre de l'administration et le format 15 × 10 cm de la fiche recette. Ce rendu n'a pas été évalué.

## Ce qu'il faut faire

- Garder le nom et le type de chaque catégorie à l'impression de la page des pénuries.
- Limiter la règle à l'habillage de l'application, ou ne plus utiliser `header` dans la carte. Vérifier que l'impression d'une fiche recette ne change pas.

## Critères d'acceptation

- [x] Panneau fermé, le PDF de `/admin/shortages` contient le nom et le type de chaque catégorie.
- [x] L'habillage de l'application reste absent de l'impression d'une fiche recette.
- [x] L'impression de la liste des courses reste inchangée, valide ou non.

## Tests à ajouter ou adapter

Parcours Playwright en média `print` sur la page des pénuries et sur une fiche recette. jsdom n'applique pas les règles d'impression.

## Points d'attention

Seul Chromium a été observé. Aucune impression sur papier n'a été faite.

## Journal

- 2026-12-23 — Créée pendant E-84 (PR #395), identifiant réservé par le coordinateur.
- 2026-12-29 — Sur `0a199536`, la règle `@media print` de `index.css` (lignes 533 à 536) masque aussi le `header` des cartes. Remplacement de ce seul conteneur par un `div`, avec les mêmes classes. L’article reste nommé par son h2 et les deux h3 restent sans région, comme dans E-84. Aucun changement de la feuille d’impression ni du portail de la liste.
- 2026-12-29 — Parcours Playwright préparés en média `print` pour deux catégories de types différents, la liste valide puis invalide et l’habillage de la recette dans le parcours existant. L’arbre de départ est identique à celui de `f89ebb2e` (PR #483). Maximum observé sur `chromium-main` avant ajout, 444 appels sur 600 par lancement, annulations comprises. Coût supplémentaire estimé à sept appels, à mesurer sur pile isolée.
- 2026-12-29 — Préparation de `31eddcc4` sous Node 26.15.0. Formatage des deux paquets, typage E2E et lint du composant réussis. Premier passage Vitest, 31/32, délai dépassé pendant le chargement dans le test du lien filtré vers les bouteilles. Sans changement, 32/32 puis 57/57 avec la liste des courses.
- 2026-12-29 — Comparaison de `0a199536` à `31eddcc4` dans Chromium sur données synthétiques, français et anglais à 375 et 1024 px, avec et sans fonds. Les titres et types réapparaissent dans les huit PDF panneau fermé. Les 24 paires écran et les 40 paires de PDF de liste et recette ont les mêmes pixels. Deux réserves sur `31eddcc4` : contraste des titres estimé à 2,89 sur blanc contre 14,19 avec fonds, et détails de bouteille repoussés en page 3 alors que le nom reste en page 2.
- 2026-12-29 — `c8fedf74` inverse à l’impression les couleurs du seul h2 et demande de garder chaque ligne de bouteille ensemble, la première avec son sous-titre. Le parcours vérifie ces styles en média `print` sans requête supplémentaire. Formatage, lint ciblé, typage E2E et 105 tests Vitest réussis. Reste à mesurer le contraste et les coupures dans les nouveaux PDF, comparer les témoins, vérifier poids public, précache et quotas, puis lancer les validations ciblée et complète.
- 2026-12-29 — Sur `5c3b0e7d`, les huit PDF Chromium panneau fermé donnent un contraste estimé de 17,21 sans fonds et 14,19 avec fonds. Les 16 lignes de bouteille restent avec leur sous-titre, mais les cocktails et leur état passent seuls sur une quatrième page. Les 24 paires écran et les 40 paires PDF de liste et recette restent identiques à `0a199536`. Chargement public de 139 982 octets gzip et précache de 20 fichiers vérifié.
- 2026-12-29 — `1633bc84` retire à l’impression la hauteur tactile minimale des deux liens et resserre les intervalles de la carte. Les deux sous-titres demandent désormais à rester avec le premier élément, et chaque cocktail avec son état. Parcours étendu sans nouvel appel API. Formatage, lint ciblé, typage E2E et 57 tests Vitest réussis. Reste à vérifier les trois pages des exemples, les associations, les contrastes et les témoins sur la nouvelle révision, puis le budget public, le précache, les quotas et les validations ciblée et complète.
- 2026-12-29 — Sur `696f3b2b`, les 16 lignes de bouteille et les 16 lignes de cocktail rejoignent leurs sous-titres en page 3. Les huit PDF panneau fermé conservent une quatrième page vide.
- 2026-12-29 — `1a77b7e9` intègre `31359821` après la PR #486, sans conflit ni différence dans les deux apports. `a357e26d` réduit le remplissage inférieur de la carte à 8 px en impression et conserve les 24 px à l’écran. Le parcours vérifie ces deux valeurs sans appel supplémentaire. Formatage des deux paquets, lint du composant, typage E2E et 57 tests Vitest ciblés réussis.
- 2026-12-29 — Comparaison de `31359821` et `a357e26d` dans Chromium sur données synthétiques, français et anglais à 375 et 1024 px, avec et sans fonds. Sur `a357e26d`, les huit PDF panneau fermé comptent trois pages sans feuille vide. Noms et types visibles en page 1, contrastes estimés des titres de 14,19 avec fonds et 17,21 sans fonds. Les 16 lignes de bouteille et les 16 lignes de cocktail restent sous leurs sous-titres dans la bonne colonne en page 3. Les 24 paires écran et les 40 paires PDF des listes et recettes ont les mêmes pixels. Chargement public de 139 992 puis 139 981 octets gzip, précache de 20 fichiers vérifié sur chaque version. Restent les quotas après intégration, les validations ciblée et complète et la relecture indépendante.
- 2026-12-29 — Validation ciblée de `e7677603` sur `31359821` réussie avant ouverture de la PR #487. Les 23 commandes passent, dont 3 192 tests frontend, les deux passages Smoke et les 87 tests Playwright sur quatre piles isolées. Les profils principal, menus, public et mobile consomment respectivement 458, 188, 345 et 346 appels sur 600, sans appel sans réponse, hors fenêtre ni refus 429. Le nouveau parcours coûte huit appels, celui de la recette reste à treize. Les preuves de validation complète et de CI sur la tête finale seront consignées dans la PR.
- 2026-12-29 — Sur `e95eb2a2` et la base `31359821`, le premier contrôle complet échoue à la commande 29 sur 42. Le chargement initial atteint 140 003 octets gzip pour un budget de 140 000. Dans une copie en mémoire de l’entrée JavaScript, remplacer 64 références à 48 noms de ressources par leurs noms sur `a357e26d` redonne exactement l’empreinte SHA-256 de l’entrée antérieure et ses 25 345 octets gzip au lieu de 25 367. Les cinq préchargements sont identiques. Ces références expliquent les 22 octets d’écart entre les deux mesures. L’origine du changement de noms reste inconnue.
- 2026-12-29 — `f31cdbb8` intègre la base `aa4092c1` après [E-138](E-138-public-query-keys.md) (PR #488). Les quatre fichiers d’E-90 et les huit d’E-138 conservent leurs modifications respectives. Les résultats du nouveau contrôle complet et de la CI seront consignés dans la PR #487.
