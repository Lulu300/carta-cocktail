---
id: E-93
title: "Supprimer les avertissements act() des tests du bouton d'export"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: []
touches: [frontend/src/components/ui/ExportCocktailButton.test.tsx]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [E-79](E-79-api-viewer-test-warnings.md) (PR #399), à la relecture de la sortie de la CI. E-79 ne traite que le lecteur de documentation API et ne change pas ces tests.

## Problème constaté

Les tests de `ExportCocktailButton.test.tsx` réussissent, mais React y signale des mises à jour faites hors de `act()`. Ces messages encombrent la sortie de la suite, où un nouvel avertissement se remarque mal.

### Mesuré

Job Frontend 158230457970 (CI 51226907999, commit `897a42e6`), une fois les codes couleur retirés :

- 11 blocs `stderr`, tous dans ce fichier, un pour chacun de ses 11 tests ;
- 43 lignes « not wrapped in act », un bloc pouvant en contenir plusieurs ;
- aucun avertissement Vue.

| Composant nommé par React | Lignes |
|---|---|
| `ExportCocktailButton` | 18 |
| `ConfirmDialog` | 11 |
| `Modal` | 11 |
| `ToastItem` | 2 |
| `MissingSourcesList` | 1 |

Le fichier joué seul sous macOS, avec Node 26.15.0 et le même code, donne les mêmes nombres.

### Cause

Non établie. Piste à vérifier : `afterEach` change la langue d’i18next sans `act()`, alors que les composants du test sont peut-être encore montés.

## Ce qu'il faut faire

1. Établir quelle mise à jour déclenche chaque avertissement.
2. Corriger les tests pour que React traite ces mises à jour dans `act()`, ou qu’elles n’aient plus lieu sur des composants montés.

## Critères d'acceptation

- [ ] La cause des avertissements est établie et consignée au Journal.
- [ ] Le fichier n’émet plus aucun avertissement `act()`, seul comme dans la suite entière.
- [ ] Toutes les assertions actuelles sont conservées, et une nouvelle erreur de console reste visible.

## Tests à ajouter ou adapter

`ExportCocktailButton.test.tsx`, seul puis dans la suite. Compter les blocs et les lignes avant et après.

## Points d'attention

- Ne masquer aucun message, ni dans ce fichier ni globalement.
- Ne pas modifier le bouton d’export ni son comportement.
- Si la cause se trouve dans une aide de test partagée, ajouter son chemin à `touches` avec la raison au Journal et vérifier les autres tests qui l’utilisent.

## Journal

- 2026-12-23 — Créée pendant E-79 (PR #399), identifiant réservé par le coordinateur.
