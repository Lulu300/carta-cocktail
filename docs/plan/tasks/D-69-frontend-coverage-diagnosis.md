---
id: D-69
title: "Diagnostiquer la durée inhabituelle des tests frontend après la fusion de la PR #358"
phase: D
lane: ci
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: []
touches: [docs/plan/tasks/D-69-frontend-coverage-diagnosis.md]
sources: []
branch: chore/D-69-frontend-coverage-diagnosis
pr: 381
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

- [x] Le résultat final et les durées de l’étape sont documentés et comparés aux deux exécutions témoins.
- [x] Chaque hypothèse est confrontée aux traces disponibles. Le diagnostic indique ce qui reste à établir et la prochaine vérification utile.

## Tests à ajouter ou adapter

Aucun changement de test pour ce diagnostic. Vérifier les durées à partir des horodatages de l’étape et les identifiants des arbres Git. Comparer les dernières lignes horodatées des journaux, y compris les éventuels messages de fin de Vitest.

## Points d'attention

Ne pas annuler ou relancer un job, changer le workflow, les seuils ou les délais, ni attribuer l’incident à une PR sur le seul critère de sa date. Ne pas recopier de données sensibles dans le Journal.

## Journal

- 2026-12-13 · Incident relevé à 20 h 19 UTC pendant les validations du lot de D-65, puis vérifié à 20 h 20 UTC. Les trois durées se rapportent à l’étape de couverture. Le diagnostic est indépendant de la veille npm.

- 2026-12-22 · Relevé des traces par l’API GitHub, sans relance ni modification d’un job.

  **Faits : résultat et durées**

  | | PR #358 | Fusion sur `develop` | PR #360 |
  | --- | --- | --- | --- |
  | Résultat du job `Frontend` | réussi | **échoué** | réussi |
  | Début et fin du job (UTC, 13 décembre) | 19:49:13 à 19:52:25 (192 s) | 19:57:18 à 20:44:19 (2 821 s) | 20:10:26 à 20:12:58 (152 s) |
  | `Tests with coverage` | 19:50:28 à 19:52:22 (114 s) | début 19:58:41 (fiche du 13), fin non conservée | 20:11:29 à 20:12:54 (85 s) |
  | Durée annoncée par Vitest | 112,88 s | inconnue | 84,71 s |
  | Fichiers et tests réussis | 152 et 1 977 | inconnus | 152 et 1 977 |

  - Seule annotation du job en échec : « The hosted runner lost communication with the server. Anything in your workflow that terminates the runner process, starves it for CPU/Memory, or blocks its network access can cause this error. » La tentative est la première, sans relance.
  - Source du début de l’étape, 19:58:41 UTC : la présente fiche telle qu’écrite le 13 décembre (commit `04adc381`). L’API renvoie désormais une liste d’étapes vide pour ce job.
  - 20:44:19 UTC est la fin du job enregistrée par GitHub. L’instant de la perte de contact et la durée réelle de Vitest sont inconnus.
  - Le job a duré 2 821 s. L’étape, elle, a duré au plus 45 min 38 s (2 738 s, de son début relevé à la fin du job).
  - Le journal du job répond HTTP 404 (`BlobNotFound`). L’archive des journaux de l’exécution contient les quatre autres jobs, pas `Frontend`. Aucun artefact `frontend-coverage`. La dernière activité connue reste donc le début de l’étape.
  - Arbres Git : le sous-arbre `frontend/` (`ddbca4886b9c89809bb78e2a411859915ca0013a`) et `ci.yml` (`68bb13195893240bb53018d0b546babbfe3373a6`) sont identiques sur les trois commits. La référence de fusion testée par la PR #358 (`e5e9a520`) et la fusion `cf51dcae` ont l’arbre `f6e0317c`.
  - Les deux témoins utilisent Node v26.13.1, le runner 2.338.2, l’image `ubuntu-26.04` 20261129.15.1, le même cache npm et la commande `vitest run --coverage` (Vitest 5.1.2). Les quatre autres jobs de la fusion ont la même image et la même version du runner. Ceux du job `Frontend` ne sont pas connus. Le journal de `Backend`, dans la même exécution, signale Node v26.13.1 ; cela ne renseigne pas sur la version utilisée par `Frontend`.
  - Chez les témoins, le bilan Vitest est suivi du rapport de couverture puis de la fin de l’étape en moins d’une seconde. Aucun message de processus resté ouvert. Les fichiers les plus longs sont `CategoriesPage`, `BottlesPage` et `SettingsPage` (6 à 9 s chacun).
  - Sur les 142 jobs `Frontend` des exécutions de la CI, du 6 décembre au run `51072253054` créé le 22 décembre à 13:41:23 UTC : 115 réussis, avec une étape de 67 à 124 s (médiane 86 s), 25 annulés et 2 échoués. L’autre échec (21 décembre) s’est terminé en 170 s. Aucun autre job n’a dépassé 400 s.
  - `ci.yml` ne fixe aucun `timeout-minutes`.
  - La page d’état GitHub signale le 13 décembre une dégradation des webhooks. L’impact déclaré va de 17:25 à 19:23 UTC, avant le job, mais l’incident n’est clos qu’à 21:00:32 UTC. Rien ne permet de lui attribuer la panne. L’API ne liste aucun autre incident créé du 12 au 14 décembre.

  **Hypothèses**

  | Hypothèse | Appréciation |
  | --- | --- |
  | Interruption ou perte du runner | Établie comme forme de l’échec par l’annotation. Son origine reste indécidable : panne de la machine ou du réseau côté hébergeur, ou saturation du CPU ou de la mémoire par le job. |
  | Saturation par les tests (boucle, fuite mémoire) | Possible, non démontrée. Le même code a réussi deux fois, ce qui n’exclut pas un défaut intermittent. |
  | Test bloqué | Ni confirmé ni exclu. `testTimeout` vaut 10 s, mais une boucle synchrone peut empêcher ce délai d’agir. |
  | Ressource restée ouverte après les tests | Aucun indice. Faute de journal, on ignore si le bilan Vitest a été atteint. Elle n’expliquerait pas à elle seule la perte de communication. |
  | Changement de code ou de workflow apporté par la fusion | Écarté comme différence déterministe : arbres identiques. |
  | Version de Node ou image différente | Peu probable, non vérifiable pour ce job. `.nvmrc` désigne seulement la version majeure 26. |

  **Conclusion et limites.** La cause reste indéterminée. Une seule occurrence de ce type figure dans les jobs relevés. Les faits ne justifient pas de fiche corrective ; aucune n’est ouverte.

  **Prochaine vérification utile**, à la prochaine attente anormale (étape au-delà de 5 min) : pendant que le job tourne, noter les dernières lignes horodatées du journal affiché dans l’interface GitHub et l’état de la page GitHub Status. Dès sa fin, enregistrer le journal, l’archive de l’exécution, les annotations, le nom du runner et l’image. Le dernier fichier de test affiché et la présence du bilan `Test Files` départageront un blocage pendant les tests d’une attente après eux. Si le cas se répète, ouvrir une fiche pour mesurer mémoire et CPU pendant l’étape et borner la durée du job.
- 2026-12-22 · Intégration de `develop` (`0a61068a`) sans conflit sur la fiche ; le diff de la branche reste limité à celle-ci. Les deux critères sont satisfaits : résultat et durées comparés, hypothèses confrontées aux traces, inconnues et prochaine vérification notées. La cause reste indéterminée. Aucun job relancé, aucun workflow ni seuil modifié. La validation complète du commit final est reportée dans la PR.
