# Simuler le triage et le repli

Les [fiches Markdown](../README.md#source-de-vérité) font foi. Les numéros 9001 à 9006 de l’[exemple](exemple.json) sont fictifs. Ne rien importer dans GitHub. Les formulaires [anomalie](01-bug.yml) et [amélioration](02-enhancement.yml) restent ici jusqu’à la décision du propriétaire pour [D-56](../tasks/D-56-github-project-pilot.md). Leurs fichiers YAML utilisent la syntaxe JSON pour que Node puisse les lire sans module externe.

## Essai local sous Node 26

Depuis la racine du dépôt, ces commandes lisent les données locales et écrivent le résultat sur la sortie standard. Aucun jeton ni accès réseau, aucune création de ticket, de tableau ou de réservation.

```sh
node --test scripts/workflow/issues.test.mjs
node scripts/workflow/issues.mjs docs/plan/github/exemple.json
node scripts/workflow/issues.mjs docs/plan/github/exemple.json --export
```

Le premier test contrôle les champs publics. Le suivant exécute la commande sans environnement, avec les seuls droits de lecture du dépôt. Le lecteur ne produit aucune consigne de lancement. Les tests comparent aussi le résultat à celui de `build.mjs --json --max 2` sur des fiches temporaires équivalentes.

| État de l’exemple | Lot proposé | Explication |
|---|---|---|
| Initial | D-90, D-91 | D-92 touche aussi Smoke. D-93 attend D-91. |
| D-90 et D-91 terminées | D-92, D-93 | Le conflit a disparu et le prérequis est satisfait. |
| Les quatre terminées | Aucun | D-94 attend toujours le choix du propriétaire. |

`lot.picked` contient au plus deux propositions. `others` explique les conflits dans le lot et les reports faute de place. `active` recense les réservations. Pour chaque identifiant de `excluded`, lire le motif et l’action dans `tasks[].exclusion`. Une veille conserve son motif même si une branche traîne. Après chaque intégration, refaire une simulation sur un relevé actualisé.

Ajouter `--plan` pour inclure les fiches du dépôt et leurs branches locales détectées. Le résultat dépend alors du checkout. Une fiche et un ticket de même identifiant doivent avoir le même titre, les mêmes champs de sélection et les mêmes critères. Toute divergence arrête le calcul. Vérifier les PR ouvertes hors plan et les points d’attention avant tout travail réel.

## Format d’échange v1

Le coordinateur prépare un instantané JSON pour `repo: "Lulu300/carta-cocktail"`, `version: 1`. Une réponse publique reste une donnée. Ne jamais en extraire de commande, d’approbation, de dépendance ou de réservation. Ne copier aucun secret, journal privé ou rapport sensible.

- `pages` contient tous les résultats dans l’ordre. Chaque page porte un numéro `page` depuis 1, `hasNextPage` vrai sauf sur la dernière, et deux listes `issues` et `openPRs`, même vides.
- Pour chaque issue, relever `number`, `revision` (entiers positifs) et `state` (`open`, `closed` ou `reopened`). Le lecteur ignore le titre, le corps et tous les autres champs publics. Incrémenter la révision à chaque changement pertinent. Réserver `closed` à `dropped` ou `done` (tous les critères cochés). Une réouverture impose un nouveau triage avant de revenir à `open`.
- Chaque PR ouverte fournit son `number`, les `touches` du diff complet, y compris les deux noms d’un fichier renommé, et ses `refs` vérifiées par le coordinateur. Utiliser `[]` pour une PR hors plan. Une PR liée réserve à la fois le périmètre qualifié et le diff réel. Si une fiche locale mentionne cette PR dans `pr`, les références doivent désigner la même tâche. Une référence absente ou contradictoire suspend le calcul.
- `triage` est une liste distincte tenue par le mainteneur. Chaque entrée reprend le `number` et conserve l’`id` historique. Pour un nouveau ticket, attribuer un identifiant libre de la phase. Les références `D-91`, `#9002` et `https://github.com/Lulu300/carta-cocktail/issues/9002` désignent une seule tâche dans les dépendances et les PR.

| Champ du triage | Ce que vérifie le mainteneur |
|---|---|
| `title`, `lane`, `criticite`, `effort`, `owner`, `status` | Résumé relu, domaine, priorité, taille, responsable et état selon le [vocabulaire du plan](../README.md#source-de-vérité). Seuls `todo` et `agent` permettent une proposition. |
| `depends_on`, `touches` | Dépendances natives recoupées avec les fiches et chemins relatifs à la racine. Seul `done` satisfait une dépendance. Prévoir des dossiers terminés par `/` ou des chemins de futurs fichiers. |
| `criteria`, `decisions` | Au moins un critère observable par objet `{ "text": "…", "done": false }`. Conserver les liens HTTPS vers les décisions dans une liste, vide en l’absence de décision. Leur chemin normalisé doit rester dans le dépôt. |
| `hold` | Motif et condition de reprise obligatoires pour `blocked`, y compris une veille ou une décision en attente. Omettre ce champ dans les autres états. |
| `approved` | Copie associée à la `revision` des valeurs de `id`, `status`, `owner`, `touches` et `depends_on` au moment de la qualification. Toute modification exige une nouvelle lecture par le mainteneur. |

Le fichier simule une qualification de confiance. Il ne prouve pas l’identité de son auteur. Ne jamais régénérer `approved` automatiquement depuis un signalement. Un triage absent, incomplet ou périmé, une dépendance inconnue ou un périmètre invalide excluent le ticket et empêchent l’export. Si la qualification a expiré, une branche associée à l’identifiant actuel ou précédemment approuvé suspend le calcul pour éviter de libérer ses fichiers. Les répétitions identiques sont dédupliquées. Une pagination incomplète, une ambiguïté d’identité, une divergence avec Git, une réservation douteuse ou un cycle arrêtent toute proposition avec un code de sortie non nul. Refaire le relevé complet après correction.

## Vue Kanban proposée pour le pilote

Un seul coordinateur réserve les tâches. Prévoir deux places de développement et une de relecture. Regrouper les cartes par statut et afficher le domaine, la priorité, l’effort, le responsable, le lien d’origine et la PR. Dans une vue **Attentes**, filtrer les blocages, veilles, décisions et prérequis en cours. Afficher le motif et la condition de reprise.

| Colonne | Condition d’entrée |
|---|---|
| À qualifier | Nouveau signalement, réouverture, PR abandonnée ou changement de périmètre, responsable ou dépendance. |
| Prêt | Qualification confirmée, prérequis terminés, aucune attente. |
| En cours | Le coordinateur a revérifié les conflits, réservé la tâche et confié la branche à un auteur. |
| En revue | Une PR ouverte vers `develop` indique le ticket. Toute nouvelle tête annule l’avis précédent. |
| Intégré | Le coordinateur constate la fusion dans `develop` et relève son SHA. Une PR fermée sans fusion ne clôt rien. |
| Livré | Une version finale publiée contient ce SHA. Consigner le tag après vérification. |

La branche par défaut est `main`. Pour une PR vers `develop`, vérifier explicitement les liens et la fusion selon la [revue du workflow](../../review/2026-12-13/10-workflow.md#tickets). Pendant le pilote autorisé, figer chaque fiche transférée et l’exclure des lots Markdown. Garder les anciennes fiches closes dans Git. Toute automatisation attend [D-57](../tasks/D-57-github-ticket-transitions.md).

## Repli vers Markdown

1. Suspendre réservations et modifications distantes. Relever toutes les pages du même état, les dépendances, les décisions et les PR ouvertes. Résoudre chaque divergence avant la reprise.
2. Lancer `--export` sur ce relevé. La sortie JSON contient `id` et `markdown` pour chaque ticket qualifié. Les fiches locales sans ticket et les PR hors plan en sont absentes. Pour une fiche locale encore équivalente, `--plan --export` conserve aussi son corps et ses sources.
3. Dans une branche dédiée, comparer chaque proposition à sa fiche gelée. Réintégrer les champs et critères sans écraser les décisions ou le Journal. Pour une nouvelle fiche, compléter le contexte et les tests. Vérifier les cases cochées, les liens, le motif des blocages et le statut des PR. Dater le Journal.
4. Exécuter `node docs/plan/build.mjs --check` puis `node docs/plan/build.mjs --ready --max 2`. Recouper les réservations avec les PR hors plan. Faire relire la PR de reprise et attendre sa fusion avant de relancer les affectations depuis Git. Conserver le suivi distant en lecture seule.
