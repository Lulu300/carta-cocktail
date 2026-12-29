---
id: E-145
title: "Garder les emplacements et leur détail lisibles sur le menu public"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-96]
touches: [frontend/src/pages/public/BottleGroupRow.tsx, frontend/src/pages/public/MenuPublicPage.tsx, frontend/src/pages/public/MenuPublicPage.test.tsx, frontend/src/index.css, frontend/src/components/ui/Modal.tsx, frontend/src/components/ui/Modal.test.tsx, e2e/tests/personal-bottle-menu.spec.ts]
sources: []
branch:
pr:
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

- [ ] Les lieux et leurs comptages sont entiers dans la rangée, sans chevauchement ni débordement à 320 et 375 px, 100 et 200 %, dans les deux langues et les deux rôles.
- [ ] Dès l’ouverture, le titre, la fermeture, les lieux et les quantités restent dans la largeur du dialogue. Tous restent accessibles sans défilement horizontal.
- [ ] Les libellés ordinaires, le nom accessible du bouton, l’ordre des lieux, les informations réservées à l’administrateur et le retour du focus sont préservés.

## Tests à ajouter ou adapter

Mesurer les fragments de texte contre la section et les largeurs visible et défilable du dialogue avant et après. Vérifier les positions des quantités et du bouton de fermeture, puis fermer au clavier. Réutiliser les données de test et le [parcours de bouteilles personnelles](../../../e2e/tests/personal-bottle-menu.spec.ts) quand possible. Mesurer le coût avant tout appel supplémentaire.

## Points d'attention

Conserver la limite de 140 000 octets JS gzip et le précache public. Éviter les notifications ResizeObserver non livrées sur la rangée. Ne pas tronquer les textes ni limiter les saisies.

## Journal

- 2026-12-29 — Suivi distinct relevé pendant E-96. À reprendre après son intégration.
