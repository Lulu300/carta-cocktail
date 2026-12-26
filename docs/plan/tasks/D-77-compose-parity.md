---
id: D-77
title: "Détecter les écarts involontaires entre les deux fichiers Compose"
phase: D
lane: ci
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: []
touches: [.github/scripts/compose-parity.test.mjs, scripts/upgrade-test/README.md, scripts/upgrade-test/run.mjs, scripts/workflow/README.md]
sources: ["14-audit.md §Q4", "14-audit.md §Q2"]
branch: chore/D-77-compose-parity
pr: 426
---

## Contexte

Le Smoke utilise le fichier de développement et le banc reproduit plusieurs dispositions historiques. Le Compose de production courant possède ses propres contrôles de santé et paramètres.

## Problème constaté

Aucun de ces essais ne détecte systématiquement une variable ou un montage oublié dans un seul fichier. Le banc décrit à tort les images publiées comme limitées à amd64.

## Ce qu'il faut faire

Comparer les configurations résolues dans un environnement isolé avec valeurs fictives, sans démarrer de service. Limiter les écarts admis aux différences nécessaires de construction, de référence d’image et d’exposition des ports. Corriger les deux mentions du banc en gardant sa cible actuelle.

## Critères d'acceptation

- [x] Le test intégré à la suite Node détecte les changements unilatéraux de variables, volumes, utilisateur, santé et dépendances.
- [x] Les différences justifiées sont explicites, la plateforme du banc est distinguée de celles des images publiées.

## Tests à ajouter ou adapter

Comparer les fichiers actuels et des copies où manquent une variable, un montage et `service_healthy`. Vérifier un changement de port inattendu, une différence volontaire et la disponibilité du parseur en CI.

## Points d'attention

Ne pas recopier une troisième configuration. N’utiliser aucune valeur du `.env` local. Le démarrage réel sur ARM64 relève de D-78.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q4, Q2).
- 2026-12-25 — La suite Node du job Backend lance `docker compose config` sur les deux fichiers avec les valeurs par défaut puis des surcharges fictives, sans charger le `.env` local. Un parseur absent ou incompatible fait échouer le job. Seuls les deux contextes de construction et leurs images GHCR respectives, ainsi que le passage de `127.0.0.1:3001:3001` à `expose: 3001`, sont admis. Le port du frontend reste comparé.
- 2026-12-25 — Les tests sur copies résolues et les essais sur copies YAML détectent les écarts unilatéraux. Le contrôle de parité ne valide pas les modifications identiques des réglages communs ni le démarrage des images (D-78). Le banc conserve la cible amd64 pour les versions publiées, disponibles aujourd’hui en amd64 et arm64.
- 2026-12-25 — Ajout de `scripts/workflow/README.md` au périmètre pour documenter le prérequis Compose des deux modes de vérification et du job Backend, ainsi que les limites du contrôle.
- 2026-12-25 — PR #426. Vérification ciblée réussie sur la base `ac171bc1` avec 470 tests, dont 15 pour la parité et ses 13 cas négatifs. Huit altérations de copies YAML ont également été détectées, dont une surcharge d’UID déconnectée qui conservait la valeur par défaut.
- 2026-12-25 — Après intégration de #425 (`c73488fc`), la vérification ciblée sur `25407581` a réussi avec 484 tests sans exclusion individuelle. Le guide précise le besoin d’un hôte POSIX avec `/dev/null`, les variables transmises au parseur et la dépendance au format JSON de Compose. L’avis intermédiaire sur `45b362cd` est caduc pour cette nouvelle base.
