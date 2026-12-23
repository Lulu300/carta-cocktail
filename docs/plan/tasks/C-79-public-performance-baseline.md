---
id: C-79
title: "Mesurer le coût d’une carte selon la taille de la cave et de la recette"
phase: C
lane: backend
criticite: basse
effort: M
status: done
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

- [x] La réponse métier est identique à stock utile constant.
- [x] Le rapport distingue nombre de recettes, volume du stock étranger et poids des images. Chaque mesure indique sa méthode.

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
- 2026-12-23 — Avis intermédiaire sur `f9da4c6e`, changements demandés. Textes trop semblables, donc gzip flatteur, et processus de test qui pouvaient survivre à un échec. Le coordinateur demande aussi de garder les bases de test dans le worktree, comme l’exige `AGENTS.md`.
- 2026-12-23 — Bases temporaires, état initial. Jusqu’à `f9da4c6e`, l’outil créait base, photos et cache dans un dossier `carta.XXXXXX` du dossier temporaire du système, donc hors du worktree. Le test backend lui donnait un `TMPDIR` lui aussi hors du worktree. Toutes ces bases étaient neuves et synthétiques, aucune base existante n’a été ouverte. La règle du dépôt n’était pas respectée pour autant.
- 2026-12-23 — Bases temporaires, nouvel état. L’outil crée un dossier neuf `build/performance/carta.XXXXXX` dans le worktree, ignoré par Git, quels que soient le dossier de départ et `TMPDIR`. Il refuse un `build` ou `build/performance` qui mène ailleurs, avant d’y écrire. Il ne supprime que ce dossier, une fois tout le groupe de processus terminé, et le garde en le signalant si un processus résiste. Les rapports restent hors du worktree. Le dossier parent vide reste en place.
- 2026-12-23 — Descriptions et étapes tirées de listes de phrases inventées, selon le seul rang de la recette. Les 120 descriptions sont distinctes, les textes d’une recette sont les mêmes dans toutes les tailles. Pour 10 recettes, le corps gzip passe de 2,1 à 4,1 ko pour un corps de 30,9 puis 31,7 ko. Les phrases reviennent et les noms sont numérotés, le gzip reste donc une estimation basse. Le rapport et le guide le disent, ainsi que les quatre photos copiées, leur poids qui croît par construction et la copie `-og.jpg` réservée aux aperçus de liens. L’outil vérifie aussi que la première réponse contient toutes les recettes.
- 2026-12-23 — Tests. Chaque test arrête ses propres processus et attend leur fin, avec une limite, avant de supprimer son dossier, même après un échec. Vérifié avec six échecs provoqués, trois par suite, avant le signal, sur une attente expirée et sur l’expiration du test. Tous les processus lancés ont disparu et leurs dossiers aussi. Ces essais portent sur `bcb7ca63` modifié pour l’occasion, le correctif est gardé avec les journaux.
- 2026-12-23 — SIGKILL. Le journal de la première phase ne montrait que le dossier, pas l’arrêt du processus de mesure. Nouvel essai sur `bcb7ca63` propre, le processus écrit qu’il s’arrête et son groupe est vide au deuxième contrôle, dont l’instant n’est pas enregistré. Un test backend le vérifie désormais. Le contre-essai avec des bouteilles ajoutées à une catégorie utile a été refait et journalisé, l’outil s’arrête sur « the response changed ». Une recette masquée l’arrête aussi.
- 2026-12-23 — Preuves. Celles de la première phase datent d’un arbre modifié sur `cf3b8b46`, avant tout commit, et restent comme témoins. Celles de la seconde sont sur `bcb7ca63`, arbre propre, Node 26.15.0. Réussis, 116 tests des deux fichiers backend, 25 tests de l’outil, 53 tests du workflow, des guides et du plan, types, lint et format backend. Sur la petite carte de 10 recettes, 310 lignes SQL lues dont 46 de `Bottle`, puis 315 dont 51 avec 5 bouteilles hors carte. Aucune mesure à grande échelle n’a encore eu lieu.
- 2026-12-23 — Deuxième avis intermédiaire sur `abcc8d98`, changements demandés, traités dans `e812fdf1`. Après SIGKILL, le test attend au plus 5 s que le processus de mesure disparaisse (`ESRCH`) au lieu de le contrôler une seule fois. C’était un risque vu à la lecture, sans échec observé. Les deux tests du dossier dans le worktree ont la même limite de temps que les autres.
- 2026-12-23 — Nettoyage de secours des tests. Juste avant de supprimer, il vérifie que le dossier lu dans la sortie est un enfant direct de `build/performance` de ce worktree, nommé `carta.XXXXXX`. Il refuse aussi quand l’outil signale avoir gardé le dossier. Vérifié dans les deux suites par quatre échecs provoqués, avec un faux chemin puis avec ce signalement. Aucun dossier n’a été supprimé par les tests, ceux de l’essai l’ont été ensuite par leur chemin exact.
- 2026-12-23 — Lecture des temps corrigée dans le rapport et le guide. Un temps au-dessus des deux mesures de référence peut encore être du bruit. Il faut retrouver la même tendance à 0, 2 000, 10 000 puis au retour, sur plusieurs exécutions, sans seuil de temps.
- 2026-12-23 — CI Linux de `abcc8d98` réussie, dont Backend (job 158211871444) avec la suite de l’outil et le lancement réel. Sur `e812fdf1` propre, Node 26.15.0, passent 116 tests backend ciblés, 25 tests de l’outil, types, lint et format. Aucune mesure à grande échelle.
- 2026-12-23 — Troisième avis intermédiaire sur `ff6f8b4b`, un point demandé. Quand le nettoyage d’un test backend échoue, son propre dossier temporaire reste en place, mais rien n’en donnait le chemin. L’erreur d’origine le cite désormais. Un test normal n’affiche aucun chemin.
- 2026-12-23 — Limite de l’essai précédent. Après les refus provoqués, deux dossiers temporaires vides ont été supprimés sans preuve qu’ils venaient de ces tests, et le résultat de la commande n’a pas été relevé. Les essais suivants utilisent un dossier temporaire privé dans le worktree, dont la création est journalisée avant le lancement. Seuls les chemins inscrits dans ce journal sont supprimés, une fois les processus terminés.
- 2026-12-23 — CI de `ff6f8b4b`. Le job E2E a échoué pendant la construction de l’image backend, avant tout parcours. Le binaire de `better-sqlite3` n’a pas pu être téléchargé à temps, puis sa compilation demandait Python. Cette fiche ne touche ni à l’image ni aux dépendances. Le job n’a pas été relancé.
- 2026-12-23 — Avis sur `2b6163a0`, accord pour mesurer. Base `0b31d889` intégrée par fusion sans conflit, tête mesurée `2b45a0d8`, arbre propre. Cinq exécutions complètes avec les réglages par défaut (10 requêtes de chauffe, 50 mesurées), puis deux avec 100 requêtes de chauffe. Node 26.15.0, SQLite 3.53.2 en WAL, macOS arm64, Apple M5 Pro, aucune autre validation en cours. La machine restait partagée, avec une charge de 1,6 à 3,7 au départ des exécutions et quelques processus système actifs.
- 2026-12-23 — Résultats, volumes. Lignes créées, lectures SQL, octets, photos et empreintes sont identiques dans les sept exécutions. Pour 10, 60 et 120 recettes sans stock étranger, une requête reçoit 310, 1 211 et 2 291 lignes SQL en 21 lectures. Avec 2 000 ou 10 000 bouteilles hors carte, elle en reçoit exactement 2 000 ou 10 000 de plus, toutes de `Bottle`, soit environ 118 ou 590 ko estimés, et le nombre de lectures ne change pas. Ce sont les lignes rendues au pilote, celles que SQLite parcourt ne sont pas mesurées.
- 2026-12-23 — Résultats, réponse et photos. Corps de 31,7, 188,6 et 377,2 ko pour 10, 60 et 120 recettes, avec la même empreinte pour toutes les quantités de bouteilles. Les lignes de recette en font environ 70 % et les étapes 17 %. Gzip de 4,1, 10,3 et 17,4 ko, estimation basse à cause des textes synthétiques. Photos `.webp` de 3,4, 20,2 et 40,5 Mo au total, jamais dans le JSON. Ce poids croît par construction et ne dit rien de vraies photos.
- 2026-12-23 — Résultats, temps. Médiane des cinq médianes à 0, 2 000, 10 000 puis retour à 0. Pour 10 recettes 1,4, 2,2, 6,5 puis 1,2 ms. Pour 60 recettes 3,6, 4,4, 8,8 puis 3,4 ms. Pour 120 recettes 6,4, 7,2, 11,6 puis 6,1 ms. La hausse puis le retour sous la valeur de 2 000 se retrouvent dans les 21 séries (sept exécutions, trois tailles). Par rapport à la moyenne des deux mesures sans stock étranger, 10 000 bouteilles ajoutent de 4,8 à 5,7 ms et 2 000 de 0,7 à 1,5 ms, sans lien visible avec la taille de la carte.
- 2026-12-23 — Lecture des écarts. Le retour à 0 est plus rapide que le départ dans les 15 séries, de 0,1 à 1,4 ms, ce qui est compatible avec la chauffe du processus et le bruit. Avec 100 requêtes de chauffe, l’écart ne dépasse plus 0,2 ms et la tendance reste la même. Pour 120 recettes, la médiane de départ va de 6,3 à 7,6 ms selon l’exécution, une différence de cet ordre n’est donc pas attribuable au stock. Ces temps ne se comparent pas aux 4,0 et 22,6 ms du contexte, obtenus avec une autre méthode.
- 2026-12-23 — Transaction Prisma. L’ajout de 10 000 bouteilles en une seule transaction a pris de 405 à 444 ms, loin de la limite de 5 s de Prisma, sans aucun échec. Chaque exécution s’est terminée en 10 à 16 s et n’a rien laissé dans `build/performance`.
- 2026-12-23 — Pour la suite. Un chargement ciblé du stock agirait sur les lignes de `Bottle` lues et sur ces quelques millisecondes, pas sur la réponse. Une projection légère agirait sur le corps, surtout sur les lignes de recette. Le choix reste à faire dans une autre fiche.
- 2026-12-23 — `verify.mjs C-79 --targeted` sur `2b45a0d8`. Un premier passage a échoué sur huit tests de `check-integrity` et `migration-state`. Le dossier temporaire privé, trop profond dans le worktree, donnait à `tsx` un chemin de socket de 113 caractères, macOS en accepte 103 (`listen EINVAL`). Avec un dossier au nom plus court, ces huit tests passent, sans changement de code. Le second passage complet réussit, avec 2 428 tests backend, 384 tests Node de scripts et de support, sans aucun ignoré, le smoke et 43 parcours Playwright, sans réponse 429.
- 2026-12-23 — Critères cochés, fiche terminée. Le bilan de `--full` sur ce commit est consigné dans la PR.
