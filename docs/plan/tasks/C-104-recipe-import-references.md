---
id: C-104
title: "Séparer les règles de collecte des références d’une recette importée"
phase: C
lane: backend
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: []
touches: [backend/src/services/cocktail/importReferences.ts, backend/src/services/cocktail/importReferences.test.ts, backend/src/services/cocktail/cocktailImport.ts]
sources: ["14-audit.md §Mesures"]
branch:
pr:
---

## Contexte

La collecte des références suit trois types de source. Les préférences et variantes de noms doivent retrouver la bonne ligne après résolution.

## Problème constaté

`addSource` est passée de 13 à 16. Les tests repérés portent sur le parcours global, suffisamment loin du calcul pour compliquer le diagnostic.

## Ce qu'il faut faire

Caractériser directement la collecte puis isoler les branches dont les règles divergent. Garder les clés et l’ordre des mentions communs. Comparer les scores avant et après au regard du risque de mauvaise association.

## Critères d'acceptation

- [ ] Les références et leurs clés sont inchangées pour chaque source, y compris les préférences répétées.
- [ ] Les divergences de casse, de traduction ou de facteur restent signalées selon les règles actuelles, sans double traitement. Les dépassements conservés sont justifiés.

## Tests à ajouter ou adapter

Tester les trois sources, des positions non séquentielles, une bouteille identique à deux indices, deux graphies et une traduction absente. Comparer aperçu et confirmation sur le même fichier.

## Points d'attention

Respecter C-83 et C-88. Ne pas décider des collisions ou conversions encore en attente. Éviter une extraction qui ne ferait que déplacer les conditions.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Mesures).
