---
id: E-143
title: "Empêcher un double clic sur Suivant de confirmer l’import d’une recette"
phase: E
lane: frontend
criticite: haute
effort: S
status: todo
owner: agent
depends_on: [E-87]
touches: [frontend/src/components/import/ImportStepConfirm.tsx, frontend/src/components/import/ImportCocktailWizard.test.tsx, e2e/tests/recipe-import.spec.ts]
sources: []
branch:
pr:
---

## Contexte

Dans l’assistant d’import d’une recette sans dépendances, le centre du bouton « Suivant » de l’étape des ingrédients reste dans le rectangle de « Confirmer l’import » une fois le résumé affiché.

## Problème constaté

Sur les builds locaux de `37e0b4c0`, `4c53dfd1` et `72298d4b`, Playwright simule un double clic de souris dans Chromium 1255 sans interface. Le pointeur reste aux mêmes coordonnées, (302, 424) à 375 × 667 et (999, 541) à 1 440 × 900. Le premier clic atteint « Suivant » avec `detail === 1`. Le second atteint « Confirmer l’import » avec `detail === 2`.

Dans chacun des six essais, l’API simulée intercepte un POST vers `/api/cocktails/import/confirm` sans décision distincte sur le résumé. Dans les six témoins, un clic simple sur « Suivant » laisse le résumé affiché avec zéro POST de confirmation. Un clic volontaire sur « Confirmer l’import » avec `detail === 1` envoie alors exactement un POST.

Les essais utilisent une recette synthétique. Ils ne démontrent ni écriture réelle, ni comportement sur écran tactile ou dans un lot.

## Ce qu'il faut faire

Empêcher le second clic du même geste de valider la recette. Conserver la confirmation volontaire à la souris et au clavier, y compris dans un lot.

## Critères d'acceptation

- [ ] Le double clic sur « Suivant » laisse le résumé actif sans POST de confirmation.
- [ ] Une action volontaire sur « Confirmer l’import » envoie une seule fois les choix affichés, à la souris comme au clavier.
- [ ] Ces garanties restent valables pour une recette simple et pour chaque recette d’un lot.

## Tests à ajouter ou adapter

Comparer le double clic aux mêmes coordonnées à un clic simple suivi d’une confirmation distincte, sur ordinateur et à 375 px. Pour une recette seule puis dans un lot, compter les POST de confirmation de la recette courante. Vérifier zéro avant et après le double clic, puis un seul avec les bons choix après confirmation volontaire. Couvrir aussi la navigation et la confirmation au clavier, y compris une touche Entrée répétée sur « Suivant ».

## Points d'attention

- [E-87](E-87-wizard-step-focus.md) traite le focus et la répétition clavier. Le second clic arrive même quand la section du résumé garde le focus. Attendre la fusion d’E-87 avant de modifier les mêmes tests.
- Comparer avec [E-112](E-112-bottle-import-recovery.md). Pour les bouteilles, le double clic sur « Suivant » laisse le focus au résumé sans envoi et le double clic sur l’action de confirmation volontaire ne déclenche qu’un seul envoi. Préserver la reprise après une réponse perdue.

## Journal

- 2026-12-29 — Défaut reproduit pendant E-87, présent dès la base observée `37e0b4c0`. La coordination réserve une fiche séparée pour le double clic. La dépendance à E-87 évite deux modifications simultanées des tests.
