---
id: D-60
title: "Étendre les parcours critiques au français et à plusieurs moteurs"
phase: D
lane: ci
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [D-54]
touches: [.github/workflows/e2e.yml, e2e/playwright.config.ts, e2e/tests/, e2e/support/, e2e/package.json, e2e/package-lock.json]
sources: ["10-workflow.md §Parcours"]
branch:
pr:
---

## Contexte

La suite Chromium couvre déjà les parcours principaux sur ordinateur et une partie sur mobile. Les cibles incluent Safari et Firefox.

## Problème constaté

Tous les parcours actuels s’appuient sur les libellés anglais. La vérification CSS ne couvre ni l’exécution dans WebKit ni la navigation au clavier.

## Ce qu'il faut faire

1. Étendre le déclenchement de la suite Chromium aux PR visant `main` et maintenir son nom actuel.
2. Ajouter sur lancement manuel et périodique une sélection de parcours en français à 375 px et sur WebKit et Firefox. Isoler les piles, états de session et données par exécution. Réutiliser les parcours et les fabriques existants.
3. Vérifier navigation clavier, contraste clair et sombre en navigateur et stabilité des éléments accessibles. Relever les temps avec des données synthétiques fixes et la cause des échecs.

## Critères d'acceptation

- [ ] Les PR de chaque branche protégée reçoivent un résultat Chromium. Les autres moteurs produisent un rapport distinct et informatif.
- [ ] Publication et lecture invitée, recherche et retour ainsi que connexion sont testés dans la matrice retenue. Les messages en français et la largeur réelle sont contrôlés.
- [ ] Aucune relance automatique ne masque un échec. Les traces utiles sont disponibles sans données d’une instance réelle.

## Tests à ajouter ou adapter

Provoquer localement un débordement et un libellé inaccessible, vérifier la détection puis restaurer les exemples. Rejouer la matrice et contrôler qu’une restauration ne perturbe aucune autre session.

## Points d'attention

WebKit ne remplace pas un essai Safari 16. Les règles de fusion restent inchangées ici. Coordonner le lockfile avec Dependabot.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
