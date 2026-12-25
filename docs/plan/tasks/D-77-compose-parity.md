---
id: D-77
title: "Détecter les écarts involontaires entre les deux fichiers Compose"
phase: D
lane: ci
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: []
touches: [.github/scripts/compose-parity.test.mjs, scripts/upgrade-test/README.md, scripts/upgrade-test/run.mjs]
sources: ["14-audit.md §Q4", "14-audit.md §Q2"]
branch:
pr:
---

## Contexte

Le Smoke utilise le fichier de développement et le banc reproduit plusieurs dispositions historiques. Le Compose de production courant possède ses propres contrôles de santé et paramètres.

## Problème constaté

Aucun de ces essais ne détecte systématiquement une variable ou un montage oublié dans un seul fichier. Le banc décrit à tort les images publiées comme limitées à amd64.

## Ce qu'il faut faire

Comparer les configurations résolues dans un environnement isolé avec valeurs fictives, sans démarrer de service. Limiter les écarts admis aux différences nécessaires de construction, de référence d’image et d’exposition des ports. Corriger les deux mentions du banc en gardant sa cible actuelle.

## Critères d'acceptation

- [ ] Le test intégré à la suite Node détecte les changements unilatéraux de variables, volumes, utilisateur, santé et dépendances.
- [ ] Les différences justifiées sont explicites, la plateforme du banc est distinguée de celles des images publiées.

## Tests à ajouter ou adapter

Comparer les fichiers actuels et des copies où manquent une variable, un montage et `service_healthy`. Vérifier un changement de port inattendu, une différence volontaire et la disponibilité du parseur en CI.

## Points d'attention

Ne pas recopier une troisième configuration. N’utiliser aucune valeur du `.env` local. Le démarrage réel sur ARM64 relève de D-78.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q4, Q2).
