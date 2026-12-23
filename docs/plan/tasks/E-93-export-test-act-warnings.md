---
id: E-93
title: "Supprimer les avertissements act() des tests du bouton d'export"
phase: E
lane: frontend
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: []
touches: [frontend/src/components/ui/ExportCocktailButton.test.tsx]
sources: []
branch: feature/E-93-export-test-act-warnings
pr: https://github.com/Lulu300/carta-cocktail/pull/402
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
- 2026-12-23 · Diagnostic sur `bce340d9`, Node 26.15.0. Le fichier seul sous macOS et le job Frontend 158284800857 (CI 51243327827, même SHA, 2 215 tests) donnent chacun 11 blocs `stderr` et 43 lignes « not wrapped in act », avec la répartition par composant de la fiche, sans avertissement Vue.
- 2026-12-23 · **Cause établie.** Une sonde locale, non versionnée, a noté la phase de chaque message : les 43 sont émis pendant `await i18n.changeLanguage('en')` dans le `afterEach` du fichier. Ce hook passe avant le démontage de Testing Library. i18next annonce le changement même quand la langue est déjà l'anglais, et chaque abonné `useTranslation` encore monté se met alors à jour hors de `act()`. `clearToasts` n'en produit aucun.

  | Composant | Lignes | Tests concernés |
  |---|---|---|
  | `ExportCocktailButton` | 18 | Les 9 qui finissent avec le bouton monté, deux abonnements chacun (le bouton et `useExportFailure`) |
  | `ConfirmDialog`, `Modal` | 11 chacun | Les 11 |
  | `ToastItem` | 2 | Les 2 échecs signalés par un toast |
  | `MissingSourcesList` | 1 | Le test en français, dont la boîte reste ouverte |

- 2026-12-23 · Correction. Le `afterEach` du fichier ne change plus la langue : `src/test/setup.ts` revient déjà à l'anglais après le démontage. Aucune assertion, aide partagée ni ligne de produit ne change.
- 2026-12-23 · Témoins du fichier après correction : seul, test français seul et huit ordres mélangés (graines 1 à 8, test français en position 1, 3, 4 ou 8), tous réussis sans avertissement. Un `console.error` injecté localement dans un test reste affiché, puis a été retiré.
- 2026-12-23 · Restent à faire : intégrer la dernière base, compter dans la suite entière, exécuter `verify.mjs E-93 --full --json` et cocher les critères.
