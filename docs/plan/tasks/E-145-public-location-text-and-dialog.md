---
id: E-145
title: "Garder les emplacements et leur détail lisibles sur le menu public"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [E-96]
touches: [frontend/src/pages/public/BottleGroupRow.tsx, frontend/src/pages/public/MenuPublicPage.tsx, frontend/src/pages/public/MenuPublicPage.test.tsx, frontend/src/index.css, frontend/src/components/ui/Modal.tsx, frontend/src/components/ui/Modal.test.tsx, e2e/tests/personal-bottle-menu.spec.ts]
sources: []
branch: fix/E-145-public-location-text-and-dialog
pr: 518
---

## Contexte

Pendant [E-96](E-96-menu-names-cut.md), les noms de bouteilles ont été vérifiés dans la rangée de la carte. Le texte d’un emplacement peut lui aussi former un seul mot. Au-delà de trois lieux, le bouton « +1 » ou son équivalent ouvre un dialogue qui répète le nom de la bouteille et affiche les lieux et leurs quantités. [E-127](E-127-location-button-accessible-name.md) a traité le nom accessible du bouton.

Le [formulaire](../../../frontend/src/components/admin/bottles/BottleFormModal.tsx) accepte les textes ci-dessous. Le [schéma de création](../../../backend/src/validation/bottles.ts) exige un [nom non vide](../../../backend/src/validation/common.ts) après retrait des espaces périphériques et accepte un emplacement facultatif ou nul. Ces champs n’imposent pas de longueur maximale.

## Problème constaté

Mesures du build de production de `5bd8b9f349ea44138b9a46d95c08ecaefc743ca6` sous Chromium 1255, données synthétiques et API simulée. Français et anglais, invité et aperçu administrateur, texte agrandi par la racine.

- Une bouteille « Pisco » et un emplacement de 20 lettres P sans espace. À 200 %, la section coupe le texte de la pastille de 100,56 px à 320 px et de 45,56 px à 375 px. Avec deux « Vin » au même lieu de 63 lettres P, le texte dépasse des deux côtés à 320 px et 200 %.
- Quatre bouteilles identiques nommées « Su » suivi de 61 z, réparties entre A, B, C et D. Le nom tient dans la rangée. Ouvrir « +1 ». À 320 px et 200 %, le titre du dialogue fait défiler horizontalement le contenu de 1 202 px à l’ouverture (1 456 px pour 254 px visibles). Les lieux sont hors champ. Le dialogue déborde dans les 16 cas à 320 et 375 px, 100 et 200 %, contre zéro avec « Suze ».
- Quatre « Gin » avec A, B, C et 63 lettres P comme dernier lieu. À 320 px et 200 %, la liste du dialogue occupe 1 380 px sur 254 px, sans défilement initial. La quantité du dernier lieu est hors champ.

**Limite de la comparaison.** Aucun build de `70f93268` n’était disponible pour ces mesures. Une copie masquée de la rangée avec les classes de cette base et la feuille de style de `5bd8b9f3` reproduit la coupe du lieu de 20 lettres. Le code du dialogue et de son appelant est identique sur les deux révisions. L’antériorité du défaut reste à confirmer sur une distribution de référence.

## Ce qu'il faut faire

Reproduire sur la base intégrée. Contenir la pastille dans la section, permettre le retour à la ligne du titre et des emplacements du dialogue. Préserver les données, le bouton de fermeture et les quantités. Privilégier un changement local au menu. Si [Modal](../../../frontend/src/components/ui/Modal.tsx) doit évoluer, contrôler aussi ses autres usages.

## Critères d'acceptation

- [x] Les lieux et leurs comptages sont entiers dans la rangée, sans chevauchement ni débordement à 320 et 375 px, 100 et 200 %, dans les deux langues et les deux rôles.
- [x] Dès l’ouverture, le titre, la fermeture, les lieux et les quantités restent dans la largeur du dialogue. Tous restent accessibles sans défilement horizontal.
- [x] Les libellés ordinaires, le nom accessible du bouton, l’ordre des lieux, les informations réservées à l’administrateur et le retour du focus sont préservés.

## Tests à ajouter ou adapter

Mesurer les fragments de texte contre la section et les largeurs visible et défilable du dialogue avant et après. Vérifier les positions des quantités et du bouton de fermeture, puis fermer au clavier. Réutiliser les données de test et le [parcours de bouteilles personnelles](../../../e2e/tests/personal-bottle-menu.spec.ts) quand possible. Mesurer le coût avant tout appel supplémentaire.

## Points d'attention

Conserver la limite de 140 000 octets JS gzip et le précache public. Éviter les notifications ResizeObserver non livrées sur la rangée. Ne pas tronquer les textes ni limiter les saisies.

## Journal

- 2026-12-29 — Suivi distinct relevé pendant E-96. À reprendre après son intégration.
- 2026-12-30 — Sur le build de `6888be57` après E-96, à 320 px et 200 %, la carte coupe 100,56 px des 20 lettres du lieu de « Pisco ». Le titre de 63 lettres décale le dialogue de 1 202 px dès la prise de focus. Pour « Gin », le dernier lieu porte la largeur à 1 380 px sur 254 sans déplacement initial. Les trois contrôles échouent séparément avec la même réponse invitée simulée.
- 2026-12-30 — Sur `e0e1e4cc`, les pastilles restent dans la carte et les deux dialogues tiennent dans 254 px sans décalage. La rangée est exclue de l’ancrage du défilement pour que son essai de disposition compacte ne déplace pas le bouton sous la barre fixe. Les styles du dialogue restent propres aux emplacements. Aucun changement de `Modal`, du regroupement ou des saisies.
- 2026-12-30 — Chromium 1255, API simulée, 320 et 375 px, racine à 100 et 200 %, français et anglais, invité et aperçu, sombre et clair. Aucune coupe ou collision mesurée sur 352 rangées, géométrie inchangée sur les 256 témoins aux lieux ordinaires. Les 128 ouvertures préservent la largeur dès le focus, les quantités, leur ordre et le retour visible au bouton après Échap. Aucune alerte de console ou de ResizeObserver. Le débordement de 18 px de l’en-tête administrateur à 320 px et 200 % relève toujours d’E-139.
- 2026-12-30 — Le parcours de bouteilles passe de 145 à 220 lignes pour réutiliser sa réponse invitée sans autre navigation ni écriture. Aucun appel supplémentaire observé pendant les gestes sur API simulée. La feuille de style passe de 758 à 791 lignes pour garder le style local et la page de 274 à 272. JavaScript initial gzip niveau 9 de 139 972 à 139 963 octets sur 140 000, CSS de 13 930 à 14 056, précache conforme de 20 fichiers. Relecture, vérification complète sur pile isolée et coût réel du parcours restent à contrôler.
- 2026-12-30 — Sur `6fc81773`, le même bouton retrouve le focus, mais son contour perd le trait inférieur dès Tab et après Échap dans cinq cas à 100 % et 812 px de haut. Deux cas invités à 375 px existaient sur `6888be57`, trois cas en aperçu à 320 px apparaissent avec les retours à la ligne. Une marge basse de 4 px restitue les pixels à densité 1 mais laisse parfois seulement 3,625 px sous le bouton.
- 2026-12-30 — Sur `08e61590`, une marge de défilement basse de 5 px sur le seul bouton laisse au moins 4,625 px dessous. Les cinq cas et les deux témoins invités à 320 px gardent les quatre côtés du contour. Les 352 rangées et 128 dialogues stabilisés conservent leurs dimensions, les 26 retours précédemment rétablis restent dégagés de la barre collée. Aucune alerte de console navigateur ou de ResizeObserver. Le parcours invité contrôle désormais la place du contour avant et après le dialogue, sans recentrage ni appel supplémentaire observé. Il atteint 243 lignes et la feuille 793. JavaScript initial gzip niveau 9 de 139 961 octets, CSS de 14 065, précache conforme de 20 fichiers. Pile isolée, quota réel et relecture restent à vérifier.
- 2026-12-30 — Deux ciblés indépendants sur `52f34ce3` contre `6888be57`, sans reprise automatique. Premier échec au second retour vers les ruptures, délai de 30 s inexpliqué (87/88 exécutions Playwright réussies). Second succès (88/88), validation incomplète. Les 88 incluent quatre préparations par passage. Les deux ciblés valident 558 tests Node, 3 350 tests frontend, les types et le format frontend et E2E, le lint frontend et Smoke sous deux UID. Sur pile, E-145 passe deux fois avec 29 départs par passage, dont six écritures pour une seule bouteille créée. Les 14 entrées ajoutées à la réponse invitée restent locales. Réserves sur 600 au premier puis au second passage par pile (principal 133 puis 133, menus 394 puis 395, public ordinateur 254 puis 255, mobile 253 puis 255). Aucun 429 ni départ hors fenêtre. La matrice simulée, les pixels, le précache, la marge de 39 octets et la couverture sont antérieurs. Les ciblés excluent les contrôles du paquet backend, la qualité, les builds multiplateformes et les contrôles frontend dédiés d’audit, de build, de budget et de couverture. Validation complète sur la tête propre, nouvelle relecture et CI en attente.
- 2026-12-31 — Après #517, le ciblé sur `2da07c84` contre `4ff6a3af` passe les 23 commandes et 88 exécutions Playwright. Sur 1 367 départs, dont deux sans réponse, chaque pile garde au moins 133 places sur 600, sans 429 ni départ hors fenêtre. Le parcours des ruptures passe en 6,7 s sans expliquer le premier délai du 30 décembre. Celui des bouteilles garde 29 départs, dont six écritures. Il vérifie les lieux en anglais côté invité à 320 px. À 375 px, le contrôle bilingue porte sur l’éditeur.
- 2026-12-31 — Sonde indépendante sur le build de `2da07c84`, Chromium 1255, API simulée. Les 32 passages à 320 et 375 × 812 px, racine à 100 et 200 %, deux langues, rôles et thèmes, valident 768 rangées et 96 dialogues dès le focus puis au repos. Aucun débordement du document observé avec #517, après les 18 px relevés dans l’en-tête en aperçu avant son intégration. Ordre, quantités, noms accessibles et informations réservées préservés. Le même bouton retrouve le focus visible après les 96 fermetures (64 par Échap, 32 par Entrée sur Fermer). Ni autre moteur ni zoom du navigateur. Les dimensions ordinaires ont été comparées le 30 décembre.
- 2026-12-31 — Observation de maintenance distincte de la fermeture. Depuis le bouton suivant, Maj+Tab laisse « +1 » visible dans les 32 cas à la position laissée par Tab. Si la molette l’a placé sous la barre collée ou à cheval sur son bord, Maj+Tab le focalise sans déplacer la page. Il reste alors entièrement ou partiellement masqué dans les 32 cas de chaque position. Aucune comparaison à la base pour ce geste, origine indéterminée. Clôture documentaire pour la PR #518. Le complet sur le dernier commit et la relecture portent sur cette PR.
