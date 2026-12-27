---
id: D-56
title: "Tester Issues et Projects sur cinq tickets avec un retour arrière"
phase: D
lane: docs
criticite: moyenne
effort: M
status: blocked
owner: mixed
depends_on: [D-55, C-70, C-71]
touches: [.github/ISSUE_TEMPLATE/, docs/plan/github/, docs/plan/README.md, scripts/workflow/]
sources: ["10-workflow.md §Tickets", "14-audit.md §Q11", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Le propriétaire a donné le 25 décembre 2026 un accord de principe pour un pilote réversible de cinq tickets. Les fiches Git restent la source active tant que les conditions de lancement ne sont pas remplies.

## Problème constaté

Les formulaires et la simulation ne garantissent pas à eux seuls que les responsabilités, les réservations et les clôtures soient claires en situation réelle.

## Décision du propriétaire du 27 décembre 2026

Reporter le pilote à la fin du lot en cours. Jusque-là, continuer à travailler dans les fiches Git. L’accord de principe reste limité à cinq tickets et au retour arrière. Il ne couvre ni le lancement ni [D-57](D-57-github-ticket-transitions.md).

## Ce qu'il faut faire

1. Après la fin du lot, faire confirmer par le propriétaire la visibilité des issues et du tableau, les cinq tickets, les champs et contenus publiables, les accès et les réglages permis. Attendre son feu vert explicite avant toute activation ou publication. Ajouter les cinq fiches retenues à `touches` avant tout transfert.
2. Utiliser les colonnes À qualifier, Prêt, En cours, En revue, Intégré, Livré et une vue pour les attentes. Limiter le pilote aux cinq tickets acceptés. Aucun transfert supplémentaire des veilles. Réserver au départ deux développements simultanés et une place pour la relecture.
3. Pour chaque transfert, conserver le lien et l’identifiant d’origine, figer la fiche locale et l’exclure des lots Markdown. Traiter l’issue qualifiée comme seule source active de ce ticket. Garder les anciennes fiches closes dans Git.
4. Suivre cinq PR avec un coordinateur unique, puis soumettre le bilan au propriétaire pour une décision distincte de généralisation ou de repli. En cas de retour, geler les modifications distantes avant de réimporter les fiches actives.

## Critères d'acceptation

- [ ] Le lot est terminé et le propriétaire a confirmé les cinq tickets, la visibilité, les contenus, les accès, les réglages et le lancement. Les fiches Git sont conservées et les tickets hors pilote restent gérés dans Git.
- [ ] Aucune double affectation, aucun double statut éditable et aucun ticket fermé par une PR abandonnée.
- [ ] Les cinq PR ont une issue, une revue au dernier SHA et un état d’intégration vérifiable. La livraison reste à confirmer tant que la version finale manque.
- [ ] Le repli restitue les dépendances, critères et blocages. La décision et les éventuelles exceptions sont consignées.

## Tests à ajouter ou adapter

Vérifier dans la simulation que sans accord de lancement les fiches restent actives dans Git. Vérifier sur les exemples de D-55 une réservation concurrente, un échec de synchronisation et un repli. Sur le pilote, vérifier au moins une dépendance et une clôture après fusion dans `develop`.

## Points d'attention

Accord humain préalable à toute publication ou configuration. Ne jamais copier d’information sensible dans le dépôt public. L’effort couvre la configuration et le bilan, la période d’observation dépend des cinq PR.

## Journal

- 2026-12-13 · Bloquée jusqu’à la validation du pilote par le propriétaire et la fin des prérequis. Aucune migration engagée.
- 2026-12-25 — Accord de principe pour cinq tickets seulement. Quelle visibilité, quels tickets et contenus exacts, quels accès et réglages le propriétaire autorise-t-il ? Reprendre après ses réponses et son accord de lancement. Les trois veilles sortent de `touches` tant que les cinq tickets ne sont pas choisis. Ajouter les fiches retenues au périmètre avant tout transfert. Aucun tableau, formulaire ou automatisme activé. D-57 reste sans accord.
- 2026-12-27 — Le propriétaire reporte le pilote à la fin du lot en cours. Maintenir `blocked` et `mixed`. Après le lot, quels cinq tickets, quelle visibilité, quels contenus, accès et réglages autorise-t-il ? Reprendre le pilote uniquement après confirmation de ces points et accord explicite de lancement. Les fiches restent dans Git, sans transfert ni activation. D-57 reste sans accord.
