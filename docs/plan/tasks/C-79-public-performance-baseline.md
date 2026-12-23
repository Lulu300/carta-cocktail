---
id: C-79
title: "Mesurer le coût d’une carte selon la taille de la cave et de la recette"
phase: C
lane: backend
criticite: basse
effort: M
status: in-progress
owner: agent
depends_on: [C-70, C-71]
touches: [scripts/performance/, backend/src/services/availabilityService.test.ts, backend/src/routes/public.test.ts, scripts/workflow/checks.mjs, scripts/workflow/workflow.test.mjs, .github/workflows/ci.yml, docs/agents/backend.md]
sources: ["11-fiabilite.md §Q8"]
branch: feature/C-79-public-performance-baseline
pr: 398
---

## Contexte

La même petite carte a demandé localement 4,0 ms sans stock étranger et 22,6 ms avec 10 000 bouteilles supplémentaires.

## Problème constaté

Les lectures groupées chargent tout le stock. La liste publique transporte déjà le détail et les étapes des recettes.

## Ce qu'il faut faire

Préparer des jeux synthétiques stables, comparer le volume lu et transmis, le nombre de requêtes et les temps. Documenter le coût avant de choisir une projection légère ou un chargement de stock ciblé.

## Critères d'acceptation

- [ ] La réponse métier est identique à stock utile constant.
- [ ] Le rapport distingue nombre de recettes, volume du stock étranger et poids des images. Chaque mesure indique sa méthode.

## Tests à ajouter ou adapter

Essayer 10, 60 et 120 recettes puis 0, 2 000 et 10 000 bouteilles hors carte. Répéter après chauffe et retour au jeu initial. Vérifier le nettoyage après arrêt.

## Points d'attention

Pas de seuil temporel bloquant sur une machine partagée. Aucune modification du cache ou du contrat public dans ce ticket.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-23 — Départ de `cf3b8b46`, état propre, C-70 et C-71 terminées. Points d’attention lus, aucune décision humaine nécessaire. Aucune PR ouverte ne modifie les fichiers de cette fiche. C-78 a déjà modifié `availabilityService.test.ts` et se trouve dans la base, donc sans conflit.
- 2026-12-23 — Nouvel outil `scripts/performance/run.mjs`. Chaque taille de carte a son processus, sa base créée par les vraies migrations et ses photos, dans un seul dossier temporaire. Elle passe par toutes les quantités de bouteilles hors carte, puis revient à la première. Le stock utile est le même pour toutes les tailles. Le rapport sépare lignes créées, lectures SQL, réponse, photos et temps, avec la méthode au-dessus de chaque tableau. Aucun seuil de temps, aucun changement du produit, du cache ou du contrat.
- 2026-12-23 — Invariance vérifiée à chaque requête par l’empreinte SHA-256 du corps. Contre-essai en plaçant les bouteilles ajoutées dans une catégorie utile, l’outil s’arrête bien sur une réponse différente. Deux tests backend vérifient aussi la parité, par la route publique et par le service.
- 2026-12-23 — Nettoyage vérifié avec le vrai outil sur sortie normale, sur échec et après SIGINT, SIGTERM et SIGHUP envoyés entre 0,1 et 2,5 s. Dossier supprimé à chaque fois. Après SIGKILL, le processus de mesure s’arrête seul mais le dossier reste, à supprimer par son chemin affiché au départ.
- 2026-12-23 — Ajouts à `touches`. `checks.mjs`, `workflow.test.mjs` et `ci.yml` lancent la suite de l’outil, qui sinon ne tournerait nulle part. `docs/agents/backend.md` renvoie vers l’outil depuis les règles de disponibilité.
- 2026-12-23 — Limites. Le nombre de lignes est celui que SQLite rend au pilote, pas celui qu’il parcourt. Leur volume est estimé. Le client et le serveur partagent un processus, sans nginx ni réseau. La mémoire, les invités simultanés et le nombre de lignes par recette ne sont pas mesurés. Le poids des photos synthétiques ne vaut que pour sa progression.
- 2026-12-23 — Phase légère, Node 26.15.0, sur des cartes de 1 et 10 recettes avec 0 et 5 bouteilles hors carte. Réussis, 115 tests des deux fichiers backend, 17 tests de l’outil, 53 tests du workflow, des guides et du plan, types et lint backend. Restent à faire la mesure à 10, 60 et 120 recettes pour 0, 2 000 et 10 000 bouteilles, puis `verify.mjs --full`.
