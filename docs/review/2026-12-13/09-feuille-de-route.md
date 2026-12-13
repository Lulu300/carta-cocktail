# Feuille de route du 13 décembre 2026

**Décision du 13 décembre** · Commencer par la modernisation du workflow. Le plan ci-dessous organise les 45 nouvelles fiches de l’audit de la version 1.23.0. Les 218 fiches déjà closes restent dans Git, dont trois abandonnées. Les trois veilles antérieures restent ouvertes et bloquées, chacune avec sa condition de reprise.

## Premier lot

Depuis un checkout à jour de `develop`, exécuter `node docs/plan/build.mjs --check` puis `node docs/plan/build.mjs --ready`. La première sélection sur une base sans travail en cours est la suivante.

| Tâche | Branche depuis origin/develop | Preuve attendue |
|---|---|---|
| [D-50](https://github.com/Lulu300/carta-cocktail/blob/develop/docs/plan/tasks/D-50-isolated-test-stack.md) | `chore/D-50-isolated-test-stack` | Deux piles simultanées sont isolées. Une erreur pendant la pause ne laisse aucune ressource active. |
| [D-51](https://github.com/Lulu300/carta-cocktail/blob/develop/docs/plan/tasks/D-51-ci-plan-and-bench.md) | `chore/D-51-ci-plan-and-bench` | La CI valide les fiches et exécute les trois suites Node. Une fiche invalide fait échouer le contrôle. |
| [D-52](https://github.com/Lulu300/carta-cocktail/blob/develop/docs/plan/tasks/D-52-plan-ready-eligibility.md) | `docs/D-52-plan-ready-eligibility` | La CLI, le JSON et le tableau excluent les tâches non exécutables et en donnent le motif. |

Trois périmètres indépendants. Attribuer une fiche à chaque auteur dans son worktree. Si les places sont limitées, démarrer D-50 et D-51, puis D-52 en gardant une place pour la relecture. Le passage de D-51 sur la version de D-52 doit être vérifié avant de clore le lot. Une PR par tâche, relecture indépendante du dernier commit, contrôles verts, fusion par le coordinateur puis nouveau calcul du lot.

D-53 réunit ensuite les commandes de démarrage et de vérification. D-54 utilise ces commandes pour raccourcir les guides et relier la revue au dernier commit. Ces deux fiches se suivent. Le lanceur, les commandes et les guides courts restent à réaliser. Conserver les consignes actuelles jusque-là.

## Après le socle

Les dépendances des fiches font foi. Les groupes ci-dessous indiquent les résultats recherchés, pas des lots à exécuter intégralement en parallèle.

| Priorité | Fiches | Résultat et condition de passage |
|---|---|---|
| Sauvegardes et recettes | C-69 → C-70, C-71 → C-72 → C-73, C-74 | Vérifier les plafonds, l’intégrité des photos, les homonymes et la compatibilité des fichiers anciens. Sérialiser les modifications des contrats et traductions communs. |
| Carte et administration | E-73 à E-79 | Traiter d’abord le 404 après retrait et le texte des pénuries. Puis vérifier retour de recherche, petites doses, requêtes d’unités, titres longs et avertissements du lecteur API. |
| Stock et conflits | C-75 à C-79 | Vérifier les préférences et les portions finies. Soumettre séparément les conflits d’édition et la révision de C-08. Mesurer le coût de lecture avant d’optimiser. |
| Qualité continue | B-26, B-27, D-58 à D-65 | Traiter la dépendance signalée et le test de dossier temporaire. Observer lint, duplication, code inutilisé, mutations, navigateurs, sécurité, notes de version et veilles. Le propriétaire tranche les nouveaux contrôles obligatoires. |
| Pilote GitHub | D-55 → D-56 → D-57 | Préparer localement les formulaires et la simulation. Après C-70 et C-71 et accord du propriétaire, essayer cinq tickets. Automatiser seulement les transitions retenues au bilan. |
| Évolutions | F-22 à F-30 | Commencer par le filtre de disponibilité, les tournées et les courses. QR imprimable et duplication viennent ensuite. La simulation et le débit réel ont leurs propres décisions. |

**Précaution immédiate** · Avant de compter sur un ZIP pour une restauration ou une migration, conserver une [copie à froid des deux volumes](https://github.com/Lulu300/carta-cocktail/blob/develop/docs/operations.md#sauvegarde-à-froid-des-volumes) et tester la restauration sur une instance jetable. La préparation du plan ne corrige pas les défauts de l’application.

## Décisions réservées au propriétaire

- C-76 et C-77 couvrent le comportement des clients concurrents et le cumul bouteille/catégorie. La règle C-08 reste en vigueur tant qu’elle n’est pas revue.
- D-56, D-57 et D-63 concernent la visibilité du pilote, les droits d’automatisation et les protections du dépôt. Le tableau proposé va de « À qualifier » à « Prêt », « En cours », « En revue », « Intégré » puis « Livré ». Une PR vers `develop` ne suffit pas à garantir une publication sur `main`.
- F-27 à F-30 dépendent du besoin réel de simulation et de suivi de service. Commencer sans écriture de stock. La précision, l’historique et l’annulation se décident avant toute migration.

La fin des prérequis ne lève pas une décision humaine. Le coordinateur consigne l’accord, le report ou le refus dans le journal de la fiche. Pour une tâche mixte, réserver la partie humaine au propriétaire et requalifier le travail autonome restant. Avant tout démarrage, vérifier aussi les points d’attention et les PR ouvertes hors plan.

## Suivi et sources

Générer le tableau local avec `node docs/plan/build.mjs`, puis ouvrir `docs/plan/index.html#/pretes`. Le tableau est une photographie du checkout, à régénérer après les fusions. Les fichiers Markdown restent la référence jusqu’au transfert explicite d’une fiche lors du pilote.

- [Workflow et automatisation](https://github.com/Lulu300/carta-cocktail/blob/develop/docs/review/2026-12-13/10-workflow.md)
- [Fiabilité et données](https://github.com/Lulu300/carta-cocktail/blob/develop/docs/review/2026-12-13/11-fiabilite.md)
- [Mesures et contrôles](https://github.com/Lulu300/carta-cocktail/blob/develop/docs/review/2026-12-13/12-mesures.md)
- [Ergonomie et produit](https://github.com/Lulu300/carta-cocktail/blob/develop/docs/review/2026-12-13/13-produit.md)
