---
id: D-54
title: "Raccourcir les guides et relier la relecture aux preuves du dernier commit"
phase: D
lane: docs
criticite: haute
effort: M
status: done
owner: agent
depends_on: [D-53]
touches: [AGENTS.md, backend/AGENTS.md, frontend/AGENTS.md, docs/plan/README.md, docs/plan/build.mjs, docs/agents/, .github/pull_request_template.md, scripts/workflow/, .github/workflows/ci.yml]
sources: ["10-workflow.md §Contexte"]
branch: docs/D-54-short-agent-guides
pr: 347
---

## Contexte

Ce jalon termine le socle de modernisation. Les commandes de D-53 et le lanceur de D-50 permettent de réduire les consignes sans perdre les contrôles.

## Problème constaté

Les 952 lignes des trois guides répètent la CI et les inventaires du code. Les rôles ne s’arrêtent pas tous au même point et les cases du modèle de PR ne prouvent pas le comportement.

## Ce qu'il faut faire

1. Conserver à la racine les limites d’autorité, les décisions humaines, l’isolation, les langues, les rôles et les commandes réelles. Garder les contraintes de domaine indispensables dans chaque paquet.
2. Déplacer les procédures détaillées dans les documents spécialisés existants ou dans `docs/agents/`. Relier précisément migrations, API, MCP, accessibilité, banc, nettoyage et releases. Retirer les prompts copiés.
3. Remplacer les cases techniques du modèle de PR par le résultat de `verify`, le risque, un exemple avant et après, les tests pertinents et les motifs d’exception. Conserver le ticket, la catégorie de publication et la section `Required actions` si applicable.
4. Documenter l’auteur, le relecteur indépendant et le coordinateur. Consigner le verdict du relecteur et le SHA associé. Invalider cet avis après tout nouveau commit et revérifier la base avant fusion.

## Critères d'acceptation

- [x] Viser 40 à 60 lignes à la racine et 15 à 30 par paquet. Un contrôle signale les liens cassés et avertit au-delà de 12 Kio cumulés racine et paquet.
- [x] Chaque tâche courante se lance avec un contexte ciblé sans devoir lire le guide historique entier. Les procédures particulières restent accessibles.
- [x] La PR est le point d’arrêt de l’auteur. Le coordinateur vérifie l’avis indépendant sur le dernier commit et la CI avant le merge. Les droits humains sur les tags et les protections restent explicites.

## Tests à ajouter ou adapter

Tester le contrôle de taille et les liens internes. En session vierge, simuler une route, une correction visuelle et un smoke local. Vérifier une PR corrigée après avis et une PR avec action de mise à niveau.

## Points d'attention

Ne supprimer aucune protection de la machine partagée. Un avis d’agent sous le même compte ne constitue pas un second compte GitHub. Garder l’interdiction du contournement administrateur.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-13 · Ajout de `docs/plan/build.mjs` au périmètre pour cibler la section « Auteur » dans le prompt commun au tableau et à `task`, et réutiliser le lecteur Markdown pour contrôler les liens.
- 2026-12-13 · [PR #347](https://github.com/Lulu300/carta-cocktail/pull/347). Les guides passent de 952 à 84 lignes (44, 21, 19). La racine avec le backend pèse 6 699 octets, avec le frontend 6 479. Les deux modes de `verify` et le job Backend vérifient les liens et avertissent au-delà de 12 Kio. Sur une copie, 14 679 octets déclenchent un avertissement sans échec, un fichier absent et une ancre absente font échouer le contrôle.
- 2026-12-13 · En session vierge, les consignes suffisent pour simuler une route, une correction visuelle à 375 px et un smoke isolé avec récupération. La PR #344 illustre la nouvelle relecture après correction (refus à `5429338`, approbation à `9faa044`). Pour la PR #108, les actions avant et après mise à niveau, le caractère cassant et l’épinglage se retrouvent dans le modèle et la règle du Journal.
- 2026-12-13 · Les 200 tests Node passent en mode ciblé. Le bilan complet et l’avis indépendant sur le dernier commit sont à consigner dans la PR pour éviter de les invalider par un nouveau commit.
