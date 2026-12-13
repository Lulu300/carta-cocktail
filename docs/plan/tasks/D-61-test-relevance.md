---
id: D-61
title: "Mesurer ce que les assertions détectent sur les règles métier"
phase: D
lane: ci
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [D-59]
touches: [scripts/quality/, .github/workflows/quality.yml, .github/scripts/delta-coverage-lib.mjs, .github/scripts/delta-coverage.test.mjs, .github/scripts/delta-coverage.mjs, docs/agents/quality.md, docs/plan/tasks/D-67-playwright-local-install.md, docs/plan/tasks/C-82-server-test-sigterm.md, docs/plan/tasks/C-81-code-mode-recursion-test.md, docs/plan/tasks/D-68-playwright-api-rate-limit.md]
sources: ["10-workflow.md §Pertinence"]
branch: chore/D-61-test-relevance
pr: 355
---

## Contexte

Le taux de couverture des lignes dépasse 99 % dans les deux paquets. Une ligne exécutée peut néanmoins produire le mauvais résultat.

## Problème constaté

Une faible couverture locale peut disparaître dans la moyenne du paquet. Une mutation du seuil de 999 doses survit à la suite ciblée.

## Ce qu'il faut faire

1. Afficher la couverture des lignes modifiées par fichier et les exclusions en complément du seuil agrégé. Signaler les divergences entre exclusions Vitest et CI.
2. Piloter sur lancement manuel ou périodique des mutations ciblées de calculs de portions dans une copie jetable. Classer chaque mutation survivante en comportement équivalent, règle à préciser ou lacune de test.
3. Signaler aussi les tests focalisés, les nouvelles désactivations sans justification et les assertions asynchrones oubliées.

## Critères d'acceptation

- [x] Les seuils globaux et delta restent inchangés. Un fichier ajouté sans test apparaît même si le paquet dépasse 80 %.
- [x] Un rapport indique les changements détectés et survivants avec les tests exécutés et la durée. La copie de travail de l’auteur ne change pas.
- [x] La décision sur la règle des doses reste à la tâche métier. Les essais de mutation ne bloquent pas les PR.
- [x] Les incidents de validation de C-70 sont consignés dans leurs fiches de suivi D-67, C-81 et C-82. D-61 ne change ni l’application ni ses tests.

## Tests à ajouter ou adapter

Tester le calcul par fichier avec un fichier non couvert et un autre très couvert. Comparer les deux mutations de la revue sur une copie de la révision de référence puis sur la version courante. Vérifier le nettoyage après arrêt contrôlé.

## Points d'attention

Commencer sur un module court et limiter le temps de calcul. Garder les modifications des tests métier dans leurs propres PR.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-13 · Ajout à `touches` de la fiche D-67 pour suivre le retrait automatique de Chromium 1254 lors de C-70. La correction des consignes d’installation reste hors de D-61.
- 2026-12-13 · [PR #355](https://github.com/Lulu300/carta-cocktail/pull/355). Le rapport indique les exclusions par fichier et les écarts entre Vitest et la CI. Seule la génération Prisma absente de Git explique une différence actuelle. Le cas à 83,3 % affiche le nouveau fichier à 0 %. Les seuils restent à 60 % et 80 %.
- 2026-12-13 · Pilote manuel sur les archives de `b6f210c` et `09f78cb` (8,87 s et 7,16 s avec installation). Onze tests témoins réussis pour chaque révision. Passer de `<= 3` à `< 3` provoque trois échecs. Passer de `>= 999` à `=== 999` laisse les onze tests verts, règle à préciser dans C-78. Aucun changement de règle ni de test métier.
- 2026-12-13 · Contrôles ciblés, 40 tests delta, 13 tests des outils et Actionlint réussis. Vérification des tests focalisés, désactivés sans motif et assertions asynchrones ignorées. L’essai SIGINT supprime la copie temporaire et conserve les modifications locales. Le contrôle complet et la relecture portent sur le dernier commit après actualisation de la base.
- 2026-12-13 · Après relecture, reproduction avec la version verrouillée de Vitest sur une archive jetable. Les options littérales et les tableaux `.each` écrits avec un gabarit sont désormais signalés. Le pilote lit les types d’erreur et refuse les messages trompeurs, les erreurs mixtes et les erreurs des suites imbriquées. Ajout de trois tests de régression.
- 2026-12-13 · Ajout à `touches` de la fiche C-82 pour suivre la sortie 143 après `SIGTERM` observée pendant la validation de C-70. L’hypothèse du relais par `tsx` reste à vérifier. Aucun changement du serveur ni de ses tests dans D-61.
- 2026-12-13 · Ajout à `touches` de la fiche C-81 pour consigner séparément les arrêts CPU du troisième et du quatrième essai complet de C-70. Les deux tests construisent 100 000 objets imbriqués. Le mécanisme commun reste à confirmer dans C-81. Le cas des promesses de C-80 conserve son propre suivi.
- 2026-12-13 · Après intégration de `develop` à `f2dc974`, ajout à `touches` de la fiche D-68. Elle suit les réponses HTTP 429 observées pendant les essais Playwright supplémentaires de E-75. Les limites et les parcours restent inchangés dans D-61.
