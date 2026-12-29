---
id: E-139
title: "Garder le lien du tableau de bord dans l’en-tête public à 320 px et texte à 200 %"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: []
touches: [frontend/src/components/layout/PublicLayout.tsx, frontend/src/components/layout/PublicLayout.test.tsx, e2e/tests/public-layout.spec.ts]
sources: []
branch:
pr:
---

## Contexte

Sur une page publique, [PublicLayout](../../../frontend/src/components/layout/PublicLayout.tsx) ajoute un lien vers le tableau de bord à côté des commandes de thème et de langue si l’administrateur est connecté. Le défaut a été observé pendant [E-96](E-96-menu-names-cut.md), avant toute modification des cartes. Il concerne l’en-tête public, distinct de la navigation des pages d’administration.

## Problème constaté

Sur `c130e8be` puis `eb1d157d`, ouvrir une carte publiée avec une session administrateur, une fenêtre de 320 × 812 px et la taille de police de la racine à 200 % (32 px). Sans recherche, le bord droit du groupe de commandes et du lien vers `/admin` atteint 338 px. Le document dépasse de 18 px alors que le contenu principal tient sur 320 px. Sans session, le lien est absent et la page tient.

Le constat se répète en français et en anglais, dans les deux thèmes, sur les listes et grilles de cocktails et sur les bouteilles. Les témoins à 100 % et à 375 px ne montrent pas ce dépassement. Leur largeur seule ne garantit pas la lisibilité du nom du site.

## Ce qu'il faut faire

Reproduire avec et sans session en mesurant les liens et commandes de l’en-tête séparément du document et de `main`. Adapter l’en-tête aux petits écrans avec texte agrandi. Préserver la navigation au clavier, les libellés accessibles, le retour à l’accueil et la place de la barre de recherche sous l’en-tête fixe.

## Critères d'acceptation

- [ ] À 320 px et 200 %, en français et en anglais, les commandes de thème, de langue et le lien du tableau de bord restent dans la fenêtre et utilisables sans chevauchement ni défilement horizontal.
- [ ] La page invitée tient toujours sans lien administrateur. À 320 et 375 px à taille normale, les commandes et le nom du site gardent leur présentation.
- [ ] Les cibles des boutons à icône mesurent au moins 44 × 44 px et le focus reste visible.

## Tests à ajouter ou adapter

Compléter les [tests de l’en-tête](../../../frontend/src/components/layout/PublicLayout.test.tsx) par un contrôle géométrique en navigateur avec session et témoin invité. Vérifier 320 et 375 px à 100 et 200 %, les deux thèmes, le nom du site, le focus et la position des commandes. Mesurer le coût avant toute navigation supplémentaire.

## Points d'attention

Mesures sur le build dans Chromium sans interface, réponses synthétiques, nom « Carta » avec icône et agrandissement par la racine. Ni réglage par défaut du navigateur, ni autre moteur, ni appareil physique testés. Ne pas masquer le dépassement sur le document. Distinguer le compteur de recherche suivi par [E-98](E-98-search-count-200-percent.md). Remesurer le chargement public avant tout ajout de JavaScript.

## Journal

- 2026-12-29 — Fiche issue des témoins de E-96, identifiant réservé par le coordinateur. Aucun changement de l’en-tête dans E-96.
