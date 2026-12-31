---
id: E-124
title: "Ne plus appeler « bouteilles » les lignes comptées par l’assistant d’import"
phase: E
lane: frontend
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: [C-111]
touches: [frontend/src/components/import/ImportBottlesWizard.tsx, frontend/src/components/import/ImportBottlesWizard.test.tsx, frontend/src/components/import/BottleImportConfirmStep.tsx, frontend/src/components/import/bottleImportResolutions.ts, frontend/src/i18n/locales/admin/]
sources: []
branch: fix/E-124-bottle-import-row-labels
pr:
---

## Contexte

Une ligne de l’aperçu peut représenter jusqu’à 50 bouteilles identiques. Depuis [C-111](C-111-import-row-quantity-cap.md), une ligne plus grande du fichier en donne plusieurs.

## Problème constaté

Lu dans le code le 2026-12-26, pendant la relecture de C-111. Pas encore regardé à l’écran. Le défaut est plus ancien que C-111, qui le rend plus visible.

Deux textes nomment « bouteilles » un nombre de lignes, en français comme en anglais.

| Texte | Étape | Pour une ligne de 60 bouteilles |
|---|---|---|
| `summaryBottles` | Choix | « 2 bouteilles à importer » (« 1 » avant C-111) |
| `unresolvedWarning` | Résumé, cas particulier ci-dessous | « 2 bouteilles sans catégorie » |

Le résumé annonce pourtant « Bouteilles à créer : 60 ». Ce nombre est juste.

`unresolvedWarning` ne s’affiche pas dans le parcours ordinaire : « Suivant » reste bloqué tant qu’une ligne n’a pas de catégorie. L’alerte n’apparaîtrait que si l’aperçu ou les choix changeaient une fois le résumé ouvert, ce qu’aucune action de l’écran ne fait aujourd’hui. La vérifier directement sur `BottleImportConfirmStep`.

## Ce qu'il faut faire

Donner à chaque nombre son vrai nom. Pour l’étape des choix, compter les bouteilles avec `countBottlesToCreate`, comme le résumé. Pour l’alerte, parler de lignes, puisque le choix se fait ligne par ligne.

## Critères d'acceptation

- [ ] Pour une ligne de 60 bouteilles, l’étape des choix et le résumé annoncent 60 bouteilles.
- [ ] L’alerte sans catégorie compte des lignes et le dit, au singulier et au pluriel, en français et en anglais.
- [ ] Les autres compteurs et les blocages de l’assistant ne changent pas.

## Tests à ajouter ou adapter

Dans `ImportBottlesWizard.test.tsx`, un aperçu dont les lignes ont des quantités supérieures à 1 : nombre affiché à chaque étape, puis après avoir ignoré une ligne, dans les deux langues.

## Points d'attention

- [E-112](E-112-bottle-import-recovery.md) modifie les mêmes composants et les mêmes textes. Ne pas les traiter en parallèle. Si E-112 passe avant, repartir de son découpage.
- Décider si le nombre de l’étape des choix suit les lignes ignorées, et le dire dans la PR.
- Vérifier qu’aucun parcours Playwright ne lit ces textes.

## Journal

- 2026-12-26 — Fiche issue de la relecture intermédiaire de [C-111](C-111-import-row-quantity-cap.md). Aucun code frontend n’est modifié dans C-111.
- 2026-12-31 — Départ de `6825c61f`, C-111 et E-112 terminées. Le propriétaire a autorisé ce jour l’essai 2/3 pour ce changement à faible risque, limité à un compteur affiché et à une alerte. Des contrôles précis y remplacent seulement le passage réel de `verify --targeted`. Les deux simulations, le complet sur la tête finale, la CI, les seuils et la relecture indépendante restent obligatoires. Retour aux deux passages si la correction touche au calcul, aux blocages, à l’import ou à un contrat.
- 2026-12-31 — Contrôles précis retenus avant de modifier le code : tests de l’assistant, de l’abandon, des calculs, du réducteur, de la page Bouteilles et des traductions, avec un seul worker, puis types, lint, format, plan, liens, diff et les deux simulations. Aucun parcours Playwright ne lit les deux textes, vérifié par recherche dans `e2e/`. Le nombre de l’étape des choix suivra les lignes ignorées et réactivées, comme le résumé.
