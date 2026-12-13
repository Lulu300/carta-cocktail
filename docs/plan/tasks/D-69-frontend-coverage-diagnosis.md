---
id: D-69
title: "Diagnostiquer la durée inhabituelle des tests frontend après la fusion de la PR #358"
phase: D
lane: ci
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: []
touches: [docs/plan/tasks/D-69-frontend-coverage-diagnosis.md]
sources: []
branch:
pr:
---

## Contexte

La CI lance `npm run test:coverage` dans le job `Frontend` des PR et des poussées sur `develop`. Le 13 décembre 2026, trois exécutions ont utilisé le même sous-arbre `frontend/` (`ddbca4886b9c89809bb78e2a411859915ca0013a`). La PR #358 et sa fusion ont aussi le même arbre Git complet (`f6e0317c674177d4251c4b0ea6d3abcc2c4f679b`).

## Problème constaté

| Exécution | Commit | Étape `Tests with coverage` |
| --- | --- | --- |
| [PR #358](https://github.com/Lulu300/carta-cocktail/actions/runs/49155589908/job/151212291481) | `cf8c9371418e367e3dbda6378c2681d09a875a80` | Réussie en 114 s |
| [Après fusion sur develop](https://github.com/Lulu300/carta-cocktail/actions/runs/49156441686/job/151215007588) | `cf51dcae4095766263d30c7bc25e5c458df45788` | Démarrée à 19 h 58 min 41 s UTC, toujours en cours à 20 h 20 UTC |
| [PR #360, D-62](https://github.com/Lulu300/carta-cocktail/actions/runs/49157853638/job/151219484892) | `6c250efc5609c23f160ab3f8c2a139ec669e1286` | Réussie en 85 s |

Les quatre autres jobs de la CI après fusion avaient réussi. Aucune annotation ni aucun artefact `frontend-coverage` à cette heure. La demande de journaux du job renvoyait HTTP 404. La cause reste indéterminée.

## Ce qu'il faut faire

1. Relever le résultat final du job et les heures de début et de fin de l’étape. Consulter les journaux, annotations et artefacts dès qu’ils sont disponibles. Identifier la dernière activité observée avant l’attente.
2. Comparer les trois exécutions à périmètre égal. Vérifier la version de Node, l’image du runner, les commandes, les durées des tests et la fin des processus Vitest. Distinguer une interruption du runner, un test bloqué et une ressource restée ouverte après les tests.
3. Consigner au Journal les observations datées et le degré de certitude. Si les traces ne suffisent pas, préciser les données à recueillir lors de la prochaine occurrence. Ouvrir une fiche corrective distincte si les faits le justifient.

## Critères d'acceptation

- [ ] Le résultat final et les durées de l’étape sont documentés et comparés aux deux exécutions témoins.
- [ ] Chaque hypothèse est confrontée aux traces disponibles. Le diagnostic indique ce qui reste à établir et la prochaine vérification utile.

## Tests à ajouter ou adapter

Aucun changement de test pour ce diagnostic. Vérifier les durées à partir des horodatages de l’étape et les identifiants des arbres Git. Comparer les dernières lignes horodatées des journaux, y compris les éventuels messages de fin de Vitest.

## Points d'attention

Ne pas annuler ou relancer un job, changer le workflow, les seuils ou les délais, ni attribuer l’incident à une PR sur le seul critère de sa date. Ne pas recopier de données sensibles dans le Journal.

## Journal

- 2026-12-13 · Incident relevé à 20 h 19 UTC pendant les validations du lot de D-65, puis vérifié à 20 h 20 UTC. Les trois durées se rapportent à l’étape de couverture. Le diagnostic est indépendant de la veille npm.
