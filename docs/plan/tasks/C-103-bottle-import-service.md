---
id: C-103
title: "Isoler la transaction de confirmation des bouteilles et fiabiliser les doublons"
phase: C
lane: backend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: []
touches: [backend/src/routes/bottles.ts, backend/src/services/bottleImport.ts, backend/src/utils/bottlesImport.ts, backend/src/routes/bottles.test.ts, backend/src/services/bottleImport.test.ts]
sources: ["14-audit.md §BE-06", "14-audit.md §BE-14", "14-audit.md §Mesures"]
branch:
pr:
---

## Contexte

La route de confirmation résout les catégories, applique les choix, compte les doublons, crée et synchronise les cartes en une seule transaction.

## Problème constaté

Cette logique est difficile à tester isolément. La comparaison par minuscules peut manquer deux graphies Unicode du même nom dans l’avertissement.

## Ce qu'il faut faire

Figer le comportement HTTP puis extraire la confirmation dans un service transactionnel comme pour les recettes. Séparer résolution, écriture et comptage sans fragmenter la transaction. Caractériser le doublon Unicode puis réutiliser `caseInsensitiveKey` pour la seule clé de doublon si le cas est confirmé.

## Critères d'acceptation

- [ ] Les réponses, décisions de résolution et synchronisations restent identiques hors avertissement vérifié. Une erreur tardive annule toutes les créations.
- [ ] Aperçu et confirmation s’accordent sur les doublons composés ou décomposés, sans fusionner les bouteilles.
- [ ] La PR compare la complexité avant et après et justifie les dépassements restants.

## Tests à ajouter ou adapter

Tester directement le service et conserver les cas HTTP JSON et ZIP, correspondances manuelles, lignes écartées, doublons en stock et dans le fichier, variantes de casse et retour arrière après création de catégorie.

## Points d'attention

C-93 reste en attente sur les collisions de catégories. Ne pas modifier les clés échangées avec l’assistant ni trancher ces questions. Conserver le délai transactionnel.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (BE-06, BE-14, Mesures).
