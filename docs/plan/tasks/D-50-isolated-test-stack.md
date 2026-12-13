---
id: D-50
title: "Isoler les piles Docker de test et garantir leur nettoyage"
phase: D
lane: infra
criticite: haute
effort: M
status: done
owner: agent
depends_on: []
touches: [AGENTS.md, scripts/upgrade-test/lib/docker.mjs, scripts/test-stack/, scripts/smoke/, e2e/playwright.config.ts, e2e/support/, e2e/tests/, .github/workflows/smoke.yml, .github/workflows/e2e.yml]
sources: ["10-workflow.md §Isolation"]
branch: chore/D-50-isolated-test-stack
pr: 345
---

## Contexte

Smoke, le contrôle du changement d’UID et la restauration Playwright modifient une instance. Les agents travaillent sur une machine partagée.

## Problème constaté

Le projet Compose et l’URL peuvent désigner deux piles différentes. Les ports hôte sont fixes et un échec peut laisser le backend en pause.

## Ce qu'il faut faire

1. Réutiliser les mécanismes adaptés du banc pour lancer une pile jetable par session. Générer ses secrets et son nom avec le préfixe `carta-`, isoler les volumes et demander des ports libres sur la boucle locale via une surcharge Compose.
2. Déduire `BASE_URL` du service réellement démarré et vérifier son appartenance avant toute écriture. Passer `-p` explicitement à chaque appel Compose, y compris dans les scripts enfants. Refuser les chemins d’exécution directs non identifiés, y compris pour Playwright.
3. Conserver la liste des ressources du lancement, reprendre le backend suspendu et nettoyer à la sortie, sur erreur et sur interruption contrôlée. Documenter la récupération après arrêt brutal.
4. Adapter les deux workflows et leurs commandes locales sans changer les noms des jobs requis ni le comportement de la pile habituelle.

## Critères d'acceptation

- [x] Un projet absent, occupé ou incohérent avec l’URL empêche tout changement de données, de propriétaire ou de conteneur.
- [x] Deux essais en parallèle utilisent des ports, bases et dossiers de photos distincts. Chacun termine sans affecter l’autre.
- [x] Les parcours Playwright et les deux passages de Smoke réussissent. Une erreur pendant la pause laisse les autres sessions intactes.

## Tests à ajouter ou adapter

Tester avec un double de Docker qui journalise les arguments et simule les sorties non nulles. Couvrir interruption, cible étrangère, double nettoyage et démarrage partiel. Rejouer ensuite sur deux piles dédiées.

## Points d'attention

Ne jamais adopter une pile existante, supprimer les caches partagés ou viser la fixture d’origine. Conserver les protections de nettoyage du guide racine et le projet dédié même dans la CI.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-13 · Ajout d’`AGENTS.md` au périmètre pour remplacer les deux commandes locales de Smoke et de Playwright, devenues incompatibles avec la vérification de la pile.
- 2026-12-13 · [PR #345](https://github.com/Lulu300/carta-cocktail/pull/345). Smoke et Playwright utilisent le même lanceur en local et en CI. Les 15 tests avec un double de Docker passent. Deux piles réelles ont partagé la machine avec des ports et quatre volumes distincts. Les deux passages de Smoke (UID 1000 puis 4321) et les 24 tests Playwright ont réussi.
- 2026-12-13 · Une erreur et un SIGINT injectés pendant la pause sur deux piles réelles ont chacun déclenché la reprise du backend puis le nettoyage de leur seule pile. Les 24 tests Playwright d’une troisième pile ont réussi en parallèle.
- 2026-12-13 · Après revue, ajout de `scripts/upgrade-test/lib/docker.mjs` au périmètre pour isoler du terminal les commandes de nettoyage, sans modifier le comportement par défaut du banc. Trois tests reproduisent un Ctrl+C envoyé à tout le groupe pendant l’inventaire, la reprise et la suppression.
- 2026-12-13 · Après revue, ajout de `e2e/tests/` au périmètre pour faire importer la vérification commune à chaque parcours. Trois tests Playwright couvrent la configuration alternative du login, le chargement direct de la restauration et une URL effective différente de celle vérifiée. Aucun des serveurs HTTP factices ne reçoit de requête.
