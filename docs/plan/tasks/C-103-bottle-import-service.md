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
branch: feature/C-103-bottle-import-service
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
- 2026-12-25 — Avant extraction, sur `44351d42`, 172 tests HTTP passent et les deux nouveaux cas Unicode échouent. Pour « Crème » en stock et deux exemplaires de « CRE\u0300ME » dans le fichier, puis avec les formes inversées, l’aperçu ne trouve rien et la confirmation compte zéro doublon. Avec `caseInsensitiveKey` sur le nom de bouteille dans la clé de doublon, l’aperçu retrouve la bouteille et la confirmation compte deux copies. Les graphies importées restent intactes, « Creme » reste distinct et les clés de l’assistant restent inchangées (C-93).
- 2026-12-25 — La confirmation conserve une seule transaction avec un délai maximal de 30 secondes et des lots de 500 bouteilles. Un déclencheur SQLite refuse l’inscription sur la seconde carte après celle sur la première. Le test vérifie l’annulation des inscriptions, de la bouteille, de la catégorie et du type.
- 2026-12-25 — Mesures locales avec `wc -l` et les règles ESLint `complexity` et `max-lines-per-function`. La route passe de 554 à 380 lignes et le gestionnaire de confirmation de 139 à 5. La fonction de transaction passe de 125 lignes et un score de 19 à 16 lignes et un score de 1. Le service atteint 193 lignes et un maximum de 7. Il garde ensemble les choix de catégories, le comptage sur le stock initial et les écritures atomiques. Sur la route et le service réunis, le nombre de décisions comptées par ESLint (somme des scores moins un par fonction) passe de 53 à 52. La route dépasse encore les 200 lignes de référence de C-33 car elle garde l’aperçu, l’export, les autres opérations et la documentation HTTP. Leur déplacement sortirait de cette tâche.
