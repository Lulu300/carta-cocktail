---
id: D-66
title: "Diagnostiquer l’échec au démarrage de Labeler sur les PR"
phase: D
lane: ci
criticite: basse
effort: S
status: done
owner: agent
depends_on: [D-54]
touches: [.github/workflows/labeler.yml, .github/labeler.yml, scripts/workflow/labeler.test.mjs, scripts/workflow/workflow.test.mjs]
sources: []
branch: chore/D-66-labeler-startup
pr: 387
---

## Contexte

Le workflow facultatif Labeler classe les PR pour les notes de version à partir du nom de branche et des chemins modifiés. Les auteurs ajoutent les étiquettes à la main en attendant sa remise en service.

## Problème constaté

À l’ouverture des PR #339 à #343, GitHub signale `startup_failure` avant le lancement du premier job. Voir [une exécution en échec](https://github.com/Lulu300/carta-cocktail/actions/runs/49107966592).

## Ce qu'il faut faire

1. Identifier la cause dans les annotations et la configuration du workflow de la branche de base.
2. Corriger le dépôt si possible. Si une intervention du propriétaire est indispensable, consigner le diagnostic et bloquer la fiche.

## Critères d'acceptation

- [x] Le diagnostic est étayé et le workflow démarre à l’ouverture ou à la réouverture d’une PR.
- [x] Le classement ajoute les étiquettes prévues et conserve une étiquette posée à la main.
- [x] Le workflow reste facultatif, avec les droits minimaux, sans extraire ni exécuter le contenu de la PR.

## Tests à ajouter ou adapter

Vérifier sur des exemples de branches et de chemins le classement automatique et la conservation d’une étiquette manuelle. Contrôler le résultat lors d’une ouverture de PR après intégration à la branche de base.

## Points d'attention

Ne modifier aucun réglage GitHub. Avec `pull_request_target`, seules la configuration de la branche de base et les métadonnées de la PR sont nécessaires.

## Journal

- 2026-12-13 · Échec relevé pendant le lot D-50, D-51 et D-52.
- 2026-12-22 · **Faits.** L’annotation publique de l’exécution citée et de six autres échecs, du 6 au 22 décembre, est la même : « GitHub restricts `pull_request_target` on public repositories by default ». GitHub [annonce ce blocage pour le 2 décembre](https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2) et [le documente](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target#default-policy-for-pull_request_target). Dernier succès le 1er décembre, premier échec le 6, aucun succès depuis. Le workflow et ses règles n’ont pas changé depuis le 26 novembre et sont identiques sur `main` et `develop`. Les réglages Actions, seulement lus, autorisent toutes les actions. Le défaut persistait le 22 décembre.
- 2026-12-22 · **Correction.** Passage à `pull_request`, sans réglage du propriétaire : les 386 PR antérieures viennent toutes de branches du dépôt, où ce déclencheur reçoit les droits déclarés. Droits inchangés. Une PR de fork, dont le jeton est en lecture seule, est ignorée et s’étiquette à la main. Autre solution écartée : une politique Actions autorisant `pull_request_target`, réservée au propriétaire.
- 2026-12-22 · **Preuves.** À l’ouverture de la PR #387, sans étiquette, [l’exécution `pull_request`](https://github.com/Lulu300/carta-cocktail/actions/runs/51164620958) réussit et `github-actions[bot]` ajoute `ci`, alors que [l’ancien déclencheur](https://github.com/Lulu300/carta-cocktail/actions/runs/51164620923) échoue au même moment. L’action épinglée, lancée localement face à une fausse API GitHub, passe dix cas de classement, dont une étiquette manuelle posée avant ou pendant l’exécution.
- 2026-12-22 · **Limites.** La définition du workflow et les règles viennent désormais du commit de fusion de la PR, comme pour la CI, et non plus de la branche par défaut. Le job ne s’exécute que pour une branche de ce dépôt, si l’auteur de la PR n’est pas Dependabot. Cette condition ne prouve pas que l’auteur a l’accès en écriture. Le workflow ne démarre pas si la PR est en conflit avec sa base. Tant que `main` garde l’ancien fichier, chaque ouverture ajoute aussi une exécution `pull_request_target` en échec, sans effet sur la fusion. Les essais non faits sur GitHub et le contrôle ultérieur sont détaillés plus bas.
- 2026-12-22 · Extension de `touches` : `scripts/workflow/labeler.test.mjs` contient les tests demandés. `scripts/workflow/workflow.test.mjs` l’importe pour que la CI et `verify` l’exécutent sans modifier `ci.yml`, exclu du périmètre.
- 2026-12-22 · **Correction après relecture.** La première version affirmait à tort que seul un auteur ayant l’accès en écriture obtenait un jeton d’écriture. La condition porte sur la branche et l’auteur, pas sur ses droits. Le jeton d’une PR Dependabot est en lecture seule par défaut, mais [la clé `permissions` l’élève](https://docs.github.com/en/code-security/reference/supply-chain-security/troubleshoot-dependabot/dependabot-on-actions#changing-github_token-permissions). Une mise à jour d’`actions/labeler` aurait donc pu s’exécuter avec `pull-requests: write` avant relecture. Le coordinateur retient l’exclusion des PR dont l’auteur est `dependabot[bot]`, en plus des forks. Elles arrivent déjà étiquetées. La condition porte sur l’auteur de la PR, car `github.actor` devient la personne qui la rouvre.
- 2026-12-22 · **Portée des tests.** Les tests versionnés simulent la condition et les règles, sans lancer l’action. Ils comparent la condition entière, les événements et les droits, et rejettent une condition permissive, sans contrôle de l’auteur ou du dépôt, ou fondée sur `github.actor`. Les fichiers cachés sont couverts : l’action les inclut, contrairement à `path.matchesGlob`, remplacé par une comparaison du dossier. Hors dépôt, l’action épinglée passe 13 cas locaux, dont deux avec des fichiers cachés. Elle n’évalue pas la condition du job, contrôlée à part avec les bibliothèques officielles `@actions/expressions` et `@actions/workflow-parser` : l’ancienne condition laisse passer Dependabot, la nouvelle l’exclut. Ces bancs ne sont pas versionnés et ne prouvent que cette version.
- 2026-12-22 · **Étiquette manuelle.** L’action relit les étiquettes juste avant d’écrire, puis remplace toute la liste. Une étiquette posée entre cette relecture et l’écriture serait perdue. Cette fenêtre très courte existait déjà.
- 2026-12-22 · **Seul essai sur GitHub.** Ouverture de la PR #387 le 2026-12-22 à 20:41:09 UTC, tête `a4b0324b48731aba5ce409e88ea2cbd0e56042fc`. Il prouve le démarrage à l’ouverture et la règle de fichiers `ci`, avant l’ajout de l’exclusion de Dependabot. Labeler ne repart pas sur un push : aucun commit suivant n’a son propre essai. Restent non éprouvés sur GitHub la nouvelle condition, la réouverture, les règles de branche, l’étiquette manuelle, les forks et Dependabot.
- 2026-12-22 · **Contrôle après fusion.** Le coordinateur vérifie, sur la prochaine PR naturelle ouverte vers `develop` depuis une branche `fix/`, `feature/` ou `docs/`, que l’exécution `pull_request` réussit et pose l’étiquette prévue. Sur la prochaine PR Dependabot, le job doit être ignoré. Ne créer ni rouvrir aucune PR pour cela.
- 2026-12-22 · **Clôture.** Fusion de `develop` (`52fe5725`) sans conflit. `--targeted` réussi sur cette base, 332 tests de scripts sans cas ignoré, avec yq 4.55.1, actionlint 1.7.12 et ShellCheck 0.12.0. Le lint facultatif de D-64, rejoué en local, ne trouve aucune erreur ni remarque nouvelle. Critères cochés sur la base de l’essai à l’ouverture de #387, des tests versionnés et des bancs locaux. La conservation d’une étiquette manuelle est donc établie en local seulement, et le contrôle après fusion reste à faire. Le bilan de `--full` sur ce commit et le résultat du lint sur GitHub sont consignés dans la PR #387.
