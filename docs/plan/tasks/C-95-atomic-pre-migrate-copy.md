---
id: C-95
title: "Écarter les copies interrompues de la rotation avant migration"
phase: C
lane: infra
criticite: haute
effort: M
status: done
owner: agent
depends_on: []
touches: [backend/docker-entrypoint.sh, scripts/upgrade-test/test/pre-migrate-copy.test.mjs, docs/operations.md, README.md]
sources: ["14-audit.md §Q1"]
branch: chore/C-95-atomic-pre-migrate-copy
pr: 419
---

## Contexte

Le démarrage conserve les dix dernières copies `pre-migrate` et réutilise la plus récente si la base et son journal WAL sont inchangés.

## Problème constaté

Le script copie directement sous le nom final. Avec un `cp` factice, douze échecs puis un succès ont évincé trois anciennes copies valides. La simulation ne montre ni disque réellement plein ni perte de la base active.

## Ce qu'il faut faire

Tester le vrai script avec des commandes doublées. Préparer la base et ses éventuels compagnons `-wal` et `-shm` sous des noms exclus de la rotation, sur le même volume. Publier le `.db` en dernier par renommage après succès de toutes les copies. Empêcher collisions et mélange de générations. Nettoyer uniquement les restes identifiés de cette opération, y compris après interruption.

## Critères d'acceptation

- [x] Un échec de copie ou de publication arrête le démarrage avant migration et purge. Aucun nouveau jeu incomplet ne peut être retenu ou conseillé au redémarrage.
- [x] Trois anciennes copies valides survivent à douze échecs puis un succès. Au-delà de dix réussites distinctes, les dix dernières restent avec leurs bons compagnons.
- [x] La détection de base inchangée, les refus de migration et le contenu de la base active sont préservés.

## Tests à ajouter ou adapter

Dans des dossiers isolés, injecter une écriture partielle puis un échec sur chaque fichier et sur le renommage, simuler un arrêt brutal puis relancer. Couvrir présence et absence de WAL, collision dans la même seconde, nouvelle tentative sans changement et cas de rotation nominale. Comparer les contenus.

## Points d'attention

Utiliser des commandes compatibles avec le shell de l’image. Documenter les limites pour les anciens fichiers tronqués sans les supprimer à l’aveugle. Ne jamais toucher aux copies `pre-restore` de C-99.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Q1).
- 2026-12-25 — Ajout de `README.md` à `touches`. La procédure anglaise que cite le refus P3009 demandait de restaurer le fichier nommé sans vérification. Une copie tronquée par une ancienne image peut déjà porter ce nom. Les deux guides demandent de vérifier un duplicata isolé avec son propre WAL avant de remplacer la base.
- 2026-12-25 — [PR #419](https://github.com/Lulu300/carta-cocktail/pull/419). Un répertoire privé réserve la seconde et accueille la copie sur le même volume. Le renommage du `.db` suit ceux des annexes. Une erreur ou un arrêt géré interrompt le démarrage et le nettoyage se limite aux fichiers identifiés de la tentative. Après un arrêt brutal ou un renommage incertain, les résidus restent hors rotation. Pas de suppression au redémarrage, ni de modification des copies `pre-restore`.
- 2026-12-25 — 28 tests du script passent sous sh macOS, dash et BusyBox Alpine. Essai sur un tmpfs isolé de 8 Mio sous Alpine, avec données synthétiques et commandes de migration doublées. Après douze échecs par manque de place et une réussite, le script d’origine conservait neuf fichiers incomplets et aucune des trois anciennes copies. Le correctif conserve les trois et publie le jeu complet. Essai SQLite distinct avec une ligne présente uniquement dans le WAL, retrouvée avec son propre journal, contrôle d’intégrité réussi. Ces essais ne couvrent ni la perte d’alimentation ni les écritures concurrentes.
- 2026-12-25 — Vérification ciblée réussie sur `78f73938` contre `55d4f3d7`. Les 2 571 tests backend, les deux passages Smoke, 30 parcours Chromium et 14 mobiles passent. Pics de 483 et 201 requêtes sur 600, sans 429. Les 39 tests d’outillage de publication nécessitant `yq` sont ignorés en local. La vérification complète du dernier commit, la CI et la relecture restent à consigner dans la PR.
- 2026-12-25 — Intégration de `develop` à `eca687d5` après la fusion de #418. Suite à la relecture intermédiaire, les deux guides précisent que la rotation compare les horodatages des noms, car `cp -p` conserve les dates de modification. Une interruption après le renommage final ou une erreur malgré sa réussite peut laisser plus de dix copies complètes. La publication normale suivante rétablit la limite, même si plusieurs redémarrages sans changement ont eu lieu entre-temps. Aucune modification du script ni de la politique de suppression. Les résultats sur cette nouvelle base sont consignés dans la PR.
