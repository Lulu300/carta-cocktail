---
id: E-112
title: "Reprendre un import de bouteilles sans risquer un double envoi"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: []
touches: [frontend/src/components/import/ImportBottlesWizard.tsx, frontend/src/components/import/ImportBottlesWizard.test.tsx, frontend/src/components/import/importBottlesReducer.ts, frontend/src/components/import/BottleImportConfirmStep.tsx, frontend/src/components/import/bottleImportResolutions.ts, frontend/src/pages/admin/BottlesPage.tsx, frontend/src/i18n/locales/admin/, e2e/tests/bottle-import.spec.ts]
sources: ["14-audit.md §V5", "14-audit.md §Mesures", "14-audit.md §S7"]
branch:
pr:
---

## Contexte

La confirmation peut être refusée avant écriture ou réussir sans que la réponse atteigne le navigateur. Les doublons sont signalés mais peuvent être créés.

## Problème constaté

Le seul bouton après échec ferme l’assistant et perd les choix. Renvoyer directement la demande après une coupure pourrait doubler le stock.

## Ce qu'il faut faire

Isoler les transitions de l’assistant avec des états explicites. Après refus certain, permettre de corriger les choix conservés. En cas de résultat incertain, relire le stock, prévenir l’administrateur et imposer une nouvelle prévisualisation avant toute confirmation.

## Critères d'acceptation

- [ ] Après un refus de validation, le retour conserve le fichier, les lignes et les catégories choisies.
- [ ] Aucun renvoi automatique ou direct après perte de réponse. Les nouveaux doublons sont visibles avant la décision suivante.
- [ ] Après succès, la liste et ses dépendances sont actualisées. Le focus et les messages français et anglais suivent chaque étape.

## Tests à ajouter ou adapter

Tester les transitions isolées, un 400, une perte de réponse après écriture, un double clic et un nouvel aperçu. Rejouer au navigateur, contrôler le nombre de confirmations et les quantités finales. Comparer la complexité avant et après.

## Points d'attention

Coordonner E-87 et E-101 sur les mêmes fichiers. Ne pas modifier le sens des clés de C-93. Une erreur serveur ambiguë ne garantit pas l’absence d’écriture.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V5, Mesures, S7).
