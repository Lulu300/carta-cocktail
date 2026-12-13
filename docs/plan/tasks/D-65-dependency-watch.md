---
id: D-65
title: "Détecter les changements qui débloquent les trois veilles npm"
phase: D
lane: deps
criticite: basse
effort: S
status: done
owner: agent
depends_on: [D-54]
touches: [scripts/workflow/, .github/workflows/dependency-watch.yml, .github/workflows/ci.yml, docs/agents/dependencies.md, docs/plan/tasks/D-69-frontend-coverage-diagnosis.md, docs/plan/tasks/C-83-recipe-import-bottle-resolution.md]
sources: ["10-workflow.md §Sélection"]
branch: chore/D-65-dependency-watch
pr: 361
---

## Contexte

B-22, D-47 et F-07 surveillent des conditions de compatibilité complémentaires à Dependabot.

## Problème constaté

Un simple changement de version ou de balise npm ne suffit pas à autoriser une mise à niveau. Un statut bloqué sans signal de reprise risque d’être oublié.

## Ce qu'il faut faire

1. Lire les métadonnées publiques des paquets concernés à la demande et chaque semaine. Écarter les préversions et traiter séparément chaque condition documentée dans les trois fiches.
2. Comparer avec le dernier résultat valide et signaler uniquement un changement de compatibilité ou une vérification impossible. Indiquer les versions et le prochain contrôle manuel.
3. Conserver la décision de reprise au coordinateur, avec validation humaine pour toute tâche mixte.

## Critères d'acceptation

- [x] Une préversion de Prisma ou un pair TypeScript incompatible ne débloque rien. Une compatibilité nouvelle remonte avec le ticket concerné.
- [x] Aucun lockfile, statut, secret ou réglage GitHub ne change automatiquement. Une panne du registre ne vaut jamais confirmation.

## Tests à ajouter ou adapter

Tester les métadonnées enregistrées en exemples synthétiques, versions stables et préversions, dépendances transitives, plages incompatibles, indisponibilité, première lecture et répétition du même résultat. Exécuter ces tests hors ligne dans la CI.

## Points d'attention

La veille lit les métadonnées sans installer les paquets distants. La correction B-26 ne dépend pas du retrait des surcharges de B-22.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-13 · PR #361. Veille manuelle et hebdomadaire sur la branche par défaut, active dès son arrivée sur `main`. Les trois surcharges de B-22, le trio Prisma 8 avec une version de `better-sqlite3` acceptée par l’adaptateur et le compilateur TypeScript 7.1 ou ultérieur en 7.x avec API publique et pair compatible sont suivis séparément. Chaque échec de lecture est signalé sans écraser le dernier résultat valide de la condition. Le coordinateur décide des reprises, avec accord humain pour D-47. B-26 reste indépendante.
- 2026-12-13 · Deux lectures des métadonnées publiques, sans installation, ont confirmé les cinq blocages sans alerte. Huit tests hors ligne passent, ainsi que `actionlint` sur les deux workflows et la vérification ciblée. Le [guide de veille](../../agents/dependencies.md) détaille les contrôles manuels et la reprise de l’historique.
- 2026-12-13 · Après relecture, une version aux données incomplètes laisse la recherche continuer sur les autres versions stables. La plage déclarée par l’adaptateur détermine la version native commune, y compris si elle reste en 12.x. L’historique compare aussi les tentatives antérieures réussies d’une exécution relancée. Douze tests hors ligne, vérification ciblée et `actionlint` passent. La lecture publique confirme toujours les cinq blocages.
- 2026-12-13 · Ajout de la seule fiche [D-69](D-69-frontend-coverage-diagnosis.md) à `touches` pour isoler le diagnostic de la durée inhabituelle de la couverture frontend après fusion de la PR #358. Aucun changement de test ou de workflow pour cet incident.
- 2026-12-13 · Ajout de [C-83](C-83-recipe-import-bottle-resolution.md) à `touches` pour suivre séparément les deux fonctions d’import au score de complexité 35 relevées après C-71. La vérification complète du commit intégré `b80568c` s’est arrêtée sur le cas connu de [C-80](C-80-sandbox-time-test.md), avec 2 328 tests backend réussis sur 2 329. Le même cas a renvoyé `wallTime` en 1 504 ms seul puis dans son fichier entier sur macOS arm64 avec Node 26.13.1. La [CI du même commit](https://github.com/Lulu300/carta-cocktail/actions/runs/49160754754/job/151228827077) a réussi les 2 329 tests et ce cas en 356 ms. Aucun seuil ni test modifié.
