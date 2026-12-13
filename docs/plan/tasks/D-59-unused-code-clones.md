---
id: D-59
title: "Signaler le code inutilisé et les duplications nouvelles"
phase: D
lane: ci
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [D-54]
touches: [scripts/quality/, .github/workflows/quality.yml, docs/agents/quality.md]
sources: ["10-workflow.md §Maintenabilité"]
branch: chore/D-59-unused-code-clones
pr: 351
---

## Contexte

La revue a mesuré un seul clone applicatif exact et plusieurs points d’entrée dynamiques signalés à tort comme inutilisés.

## Problème constaté

Un seuil global de duplication peut masquer un nouveau bloc copié. Une suppression automatique casserait des entrées Docker, MCP ou PWA.

## Ce qu'il faut faire

1. Configurer un contrôle reproductible des fichiers, exports et dépendances inutilisés ainsi que des clones. Isoler l’outillage et verrouiller ses versions. Utiliser les essais Knip et jscpd comme référence.
2. Déclarer scripts, workers, imports dynamiques et points d’entrée de test. Séparer tests, production et code généré. Évaluer les nouveaux écarts contre la base du diff et faire apparaître les fonctions modifiées difficiles à maintenir.
3. Publier un bilan informatif avec chemins, motifs, coût et exclusions justifiées.

## Critères d'acceptation

- [x] Le worker MCP et le script du service worker ne figurent pas dans les suppressions proposées.
- [x] Un export inutilisé et un bloc copié dans un exemple apparaissent avec leurs emplacements. Un élément simplement utilisé en interne reste distinct d’un fichier mort.
- [x] La CI existante reste inchangée pour la fusion, sans suppression ni modification automatiques.

## Tests à ajouter ou adapter

Tester avec exemples TypeScript et TSX comportant génération, import dynamique, code de test et duplication nouvelle. Comparer la référence à un diff vide et à un renommage.

## Points d'attention

Mesurer les faux positifs avant d’envisager un blocage. Une similitude textuelle seule ne justifie pas d’extraire un composant.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-13 · [PR #351](https://github.com/Lulu300/carta-cocktail/pull/351). Contrôle informatif séparé, sans correction automatique ni modification des jobs requis. Knip 6.55.0, jscpd 5.4.3 et TypeScript 6.0.3 sont verrouillés dans `scripts/quality/`. Les archives Git de la tête et de la base commune sont comparées en tenant compte des renommages.
- 2026-12-13 · Sur `1fbbbbf`, le diff vide prend 3,8 s et ne signale aucun écart nouveau. Le bloc de production déjà connu mesure 21 lignes et 98 jetons, les tests comptent 15 clones. Les huit usages indirects de dépendances relevés sur les trois manifestes sont [documentés](../../agents/quality.md). Le worker MCP et le script Workbox restent des points d’entrée.
- 2026-12-13 · Les quatre tests isolés, `actionlint` et les 200 tests Node du mode ciblé passent. Les exemples TS et TSX couvrent notamment un export utilisé seulement en interne, un import supprimé, deux copies d’un bloc, une fonction complexe modifiée à score constant, la génération, un renommage et une branche cible avancée. Le bilan complet sur la base actualisée et la relecture indépendante seront consignés dans la PR.
- 2026-12-13 · Après relecture de `a67006f`, le calcul regroupe les occurrences par contenu et compte les copies par chemin après renommage. Le cinquième test isolé vérifie qu’ajouter une troisième copie en tête de tri produit un seul écart et que la renommer en fin de tri n’en produit aucun. Sur une archive du frontend, renommer `CategoriesPage.test.tsx` en `zCategoriesPage.test.tsx` ne signale plus à tort les 88 jetons communs à `IngredientsPage.test.tsx` et `UnitsPage.test.tsx`.
