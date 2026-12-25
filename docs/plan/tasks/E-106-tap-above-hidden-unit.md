---
id: E-106
title: "Garder la liste des unités ouverte quand le doigt se pose tout en bas de l’écran"
phase: E
lane: frontend
criticite: basse
effort: S
status: blocked
owner: mixed
depends_on: [E-108]
touches: [frontend/src/hooks/useClickOutside.ts, frontend/src/hooks/useClickOutside.test.tsx, frontend/src/components/ui/useDisclosure.ts, frontend/src/components/ui/useDisclosure.test.tsx, frontend/src/components/ui/UnitConverter.tsx, frontend/src/components/ui/UnitConverter.test.tsx]
sources: ["14-audit.md §S1", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Constat fait pendant [E-91](E-91-recipe-text-200-percent.md), sur un geste simulé de l’outil de mesure. E-91 ne modifie ni `UnitConverter.tsx` ni `useClickOutside.ts`. [E-97](E-97-unit-list-200-percent.md) traite la largeur de la même liste, pas ce cas.

**À confirmer avant toute correction** : aucun vrai téléphone n’a été essayé, et la base sans E-91 non plus.

## Problème constaté

La liste des unités est ouverte et dépasse le bas de l’écran. Un doigt posé tout en bas, juste au-dessus d’une unité encore cachée, peut fermer la liste au lieu de la faire défiler. La page défile quand même, et il faut rouvrir la liste. Aucun texte ni choix n’est perdu.

### Mesuré

Chromium 159 sans fenêtre sur Mac, toucher simulé, recette longue en français, 375 × 812 px, texte à 200 % sur `<html>`. Deux builds d’E-91, `1646cfcb` et `6d474114`, avec les mêmes résultats.

| Appui à 2 px du bas (810 px) | Reçu par |
|---|---|
| L’unité suivante commence 3,8 px sous l’écran | `html` : la liste se ferme |
| L’unité suivante commence 20,8 px sous l’écran | la liste |
| L’unité est visible sous le doigt | cette unité |

- Le même appui à 780 px reste dans la liste. Le rayon du doigt, de 1 à 30, ne change rien.
- Une page neutre, sans le code du site, donne le même résultat.
- Au moment de l’appui, ni la page ni la liste ne bougent.

### Hypothèse

Chromium viserait le bouton le plus proche du doigt. Ce bouton étant hors de l’écran, l’événement arriverait sur `html`. Cette lecture explique toutes les mesures, mais le code de Chromium n’a pas été lu.

## Cause lue dans le code

`useClickOutside` ferme la liste quand la cible de l’événement n’est pas dans son conteneur. Il ne regarde pas où se trouve le doigt.

## Ce qu’il faut faire

1. Vérifier le cas sur `develop`, puis sur un vrai téléphone Android avec Chrome et un iPhone avec Safari, à taille normale aussi.
2. Si le cas ne se produit sur aucun téléphone, l’écrire ici et proposer au coordinateur de clore sans code.
3. Sinon, tenir compte de la place du doigt par rapport au cadre de la liste avant de la fermer.

## Critères d’acceptation

- [ ] Le comportement sur `develop` et sur les téléphones essayés figure au Journal, avec les modèles et les versions.
- [ ] S’il est confirmé, un appui dans le cadre de la liste ne la ferme plus, même au bord de l’écran.
- [ ] Un appui hors de la liste la ferme toujours, à la souris et au toucher.
- [ ] Les quatre autres panneaux qui passent par `useDisclosure` ne changent pas.

## Tests à ajouter ou adapter

`useClickOutside.test.tsx` ou `UnitConverter.test.tsx` : un événement dont la cible est `html` mais dont la place est dans la liste, puis un vrai appui dehors. jsdom ne reproduit pas la visée de Chromium : l’essai sur téléphone reste nécessaire.

## Points d’attention

- Le premier chargement public n’a plus que 14 octets de marge (139 986 octets sur 140 000, mesurés sur l’arbre frontend `2d6124f1`). Remesurer avant tout ajout de JavaScript aux pages publiques.
- Ne rien corriger sur la seule foi du simulateur. L’essai sur de vrais téléphones demande une personne.
- [E-97](E-97-unit-list-200-percent.md) change le même composant : ne pas mener les deux en parallèle.
- `useDisclosure` est le seul à appeler `useClickOutside` directement. Cinq composants passent par lui : la liste des unités (`UnitConverter`), `LanguageSelector`, `MultiSelectDropdown`, `ExportMenu` et `AdminLayout`. Une correction dans l’un des deux crochets touche les cinq. Pour préserver les quatre autres, elle peut passer par `useDisclosure.ts`, d’où sa présence dans `touches`. Son test n’existe pas encore.

## Journal

- 2026-12-24 — Créée pendant E-91, comme suivi seul, à la demande du coordinateur. Aucun code. Identifiant libre, confirmé par le coordinateur.
- 2026-12-25 — La marge de 14 octets est une mesure historique. Attendre E-108 avant tout ajout au JavaScript public et remesurer le premier chargement sous le plafond de 140 000 octets. La fermeture se produit-elle sur Android ou iPhone réels ? Reprendre après E-108 et les essais humains sur ces deux appareils.
