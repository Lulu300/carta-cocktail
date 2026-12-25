---
id: D-78
title: "Exercer les deux images complètes sur ARM64 natif avec le Compose de production"
phase: D
lane: ci
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [D-77, D-76]
touches: [.github/workflows/release.yml, .github/workflows/arm64-smoke.yml, .github/scripts/arm64-smoke.test.mjs, scripts/smoke/arm64.mjs, scripts/test-stack/README.md, README.md, docs/plan/README.md]
sources: ["14-audit.md §Q2", "14-audit.md §Q4", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

La CI vérifie les dépendances backend sous émulation. Le propriétaire demande un premier contrôle informatif des deux images finales sur ARM64 natif.

## Problème constaté

Aucun essai relevé ne démarre le couple complet sur cette architecture avec `docker-compose.prod.yml`. Cela ne démontre aucune panne ARM.

## Ce qu'il faut faire

Utiliser un exécuteur ARM64 natif accessible dans les droits existants. Utiliser le fichier de production courant avec une surcharge de test limitée aux deux empreintes candidates et aux ports isolés. Fournir des données fictives. Contrôler architecture réelle, démarrage, migrations, santé, proxy, page publique et persistance après redémarrage. Publier un bilan informatif avec durée, versions et diagnostic.

## Critères d'acceptation

- [ ] Les deux images exécutées correspondent aux empreintes attendues sur un hôte ARM64 sans émulation. Aucun `latest` implicite.
- [ ] Échec applicatif, hôte indisponible et essai ignoré sont distingués. Le résultat est visible et non bloquant à ce stade.
- [ ] Le projet isolé est nettoyé même en échec. La procédure documente les preuves nécessaires au passage à D-79.

## Tests à ajouter ou adapter

Tester à blanc mauvaise architecture, image absente, santé en retard, refus de démarrage et nettoyage. Exercer le parcours natif avec des images déjà autorisées. Vérifier que les tests amd64 existants restent actifs.

## Points d'attention

Ne pas déployer sur une installation réelle. Aucun tag d’essai, nouvel exécuteur privé, droit ou dépense sans accord. Si aucun hôte autorisé ne convient, consigner l’accès nécessaire et suspendre. D-73 concerne QEMU uniquement.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q2, Q4, Accords).
