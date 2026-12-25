---
id: C-95
title: "Écarter les copies interrompues de la rotation avant migration"
phase: C
lane: infra
criticite: haute
effort: M
status: todo
owner: agent
depends_on: []
touches: [backend/docker-entrypoint.sh, scripts/upgrade-test/test/pre-migrate-copy.test.mjs, docs/operations.md, README.md]
sources: ["14-audit.md §Q1"]
branch:
pr:
---

## Contexte

Le démarrage conserve les dix dernières copies `pre-migrate` et réutilise la plus récente si la base et son journal WAL sont inchangés.

## Problème constaté

Le script copie directement sous le nom final. Avec un `cp` factice, douze échecs puis un succès ont évincé trois anciennes copies valides. La simulation ne montre ni disque réellement plein ni perte de la base active.

## Ce qu'il faut faire

Tester le vrai script avec des commandes doublées. Préparer la base et ses éventuels compagnons `-wal` et `-shm` sous des noms exclus de la rotation, sur le même volume. Publier le `.db` en dernier par renommage après succès de toutes les copies. Empêcher collisions et mélange de générations. Nettoyer uniquement les restes identifiés de cette opération, y compris après interruption.

## Critères d'acceptation

- [ ] Un échec de copie ou de publication arrête le démarrage avant migration et purge. Aucun nouveau jeu incomplet ne peut être retenu ou conseillé au redémarrage.
- [ ] Trois anciennes copies valides survivent à douze échecs puis un succès. Au-delà de dix réussites distinctes, les dix dernières restent avec leurs bons compagnons.
- [ ] La détection de base inchangée, les refus de migration et le contenu de la base active sont préservés.

## Tests à ajouter ou adapter

Dans des dossiers isolés, injecter une écriture partielle puis un échec sur chaque fichier et sur le renommage, simuler un arrêt brutal puis relancer. Couvrir présence et absence de WAL, collision dans la même seconde, nouvelle tentative sans changement et cas de rotation nominale. Comparer les contenus.

## Points d'attention

Utiliser des commandes compatibles avec le shell de l’image. Documenter les limites pour les anciens fichiers tronqués sans les supprimer à l’aveugle. Ne jamais toucher aux copies `pre-restore` de C-99.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q1).
- 2026-12-25 — Ajout de `README.md` à `touches`. La procédure anglaise que cite le refus P3009 demandait de restaurer le fichier nommé sans vérification. Une copie tronquée par une ancienne image peut déjà porter ce nom. Les deux guides demandent de vérifier un duplicata isolé avec son propre WAL avant de remplacer la base.
