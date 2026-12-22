---
id: D-66
title: "Diagnostiquer l’échec au démarrage de Labeler sur les PR"
phase: D
lane: ci
criticite: basse
effort: S
status: in-progress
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

- [ ] Le diagnostic est étayé et le workflow démarre à l’ouverture ou à la réouverture d’une PR.
- [ ] Le classement ajoute les étiquettes prévues et conserve une étiquette posée à la main.
- [ ] Le workflow reste facultatif, avec les droits minimaux, sans extraire ni exécuter le contenu de la PR.

## Tests à ajouter ou adapter

Vérifier sur des exemples de branches et de chemins le classement automatique et la conservation d’une étiquette manuelle. Contrôler le résultat lors d’une ouverture de PR après intégration à la branche de base.

## Points d'attention

Ne modifier aucun réglage GitHub. Avec `pull_request_target`, seules la configuration de la branche de base et les métadonnées de la PR sont nécessaires.

## Journal

- 2026-12-13 · Échec relevé pendant le lot D-50, D-51 et D-52.
- 2026-12-22 · **Faits.** L’annotation publique de l’exécution citée et de six autres échecs, du 6 au 22 décembre, est la même : « GitHub restricts `pull_request_target` on public repositories by default ». GitHub [annonce ce blocage pour le 2 décembre](https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2) et [le documente](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target#default-policy-for-pull_request_target). Dernier succès le 1er décembre, premier échec le 6, aucun succès depuis. Le workflow et ses règles n’ont pas changé depuis le 26 novembre et sont identiques sur `main` et `develop`. Les réglages Actions, seulement lus, autorisent toutes les actions. Le défaut persistait le 22 décembre.
- 2026-12-22 · **Correction.** Passage à `pull_request`, sans réglage du propriétaire : les 386 PR antérieures viennent toutes de branches du dépôt, où ce déclencheur reçoit les droits déclarés. Droits inchangés. Une PR de fork, dont le jeton est en lecture seule, est ignorée et s’étiquette à la main. Autre solution écartée : une politique Actions autorisant `pull_request_target`, réservée au propriétaire.
- 2026-12-22 · **Preuves.** À l’ouverture de la PR #387, sans étiquette, [l’exécution `pull_request`](https://github.com/Lulu300/carta-cocktail/actions/runs/51164620958) réussit et `github-actions[bot]` ajoute `ci`, alors que [l’ancien déclencheur](https://github.com/Lulu300/carta-cocktail/actions/runs/51164620923) échoue au même moment. L’action épinglée, lancée localement face à une fausse API GitHub, passe dix cas de classement, dont une étiquette manuelle posée avant ou pendant l’exécution.
- 2026-12-22 · **Limites.** La définition du workflow et les règles viennent désormais du commit de fusion de la PR, comme pour la CI, et non plus de la branche par défaut. Seul un auteur ayant déjà l’accès en écriture obtient un jeton d’écriture. Le workflow ne démarre pas si la PR est en conflit avec sa base. Tant que `main` garde l’ancien fichier, chaque ouverture ajoute aussi une exécution `pull_request_target` en échec, sans effet sur la fusion. La réouverture et l’étiquette manuelle n’ont pas été éprouvées sur GitHub, faute de pouvoir rouvrir une PR. À contrôler sur une PR `fix/` ou `feature/` ouverte après intégration à `develop`.
- 2026-12-22 · Extension de `touches` : `scripts/workflow/labeler.test.mjs` contient les tests demandés. `scripts/workflow/workflow.test.mjs` l’importe pour que la CI et `verify` l’exécutent sans modifier `ci.yml`, exclu du périmètre.
- 2026-12-22 · Phase légère terminée. Restent l’intégration de la dernière base, `verify --full`, les critères à cocher et le passage à `done`.
