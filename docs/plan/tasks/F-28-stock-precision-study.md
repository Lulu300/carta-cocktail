---
id: F-28
title: "Valider la précision nécessaire avant de débiter les verres servis"
phase: F
lane: docs
criticite: basse
effort: M
status: blocked
owner: mixed
depends_on: [F-27]
touches: [docs/plan/README.md, docs/review/2026-12-13/13-produit.md]
sources: ["13-produit.md §7 · Enregistrer"]
branch:
pr:
---

## Contexte

Les niveaux actuels sont des pourcentages entiers. Un trait de 0,6 ml représente moins de 0,1 point sur 700 ml.

## Problème constaté

Une succession de petits débits arrondis perdrait la trace des quantités réellement utilisées.

## Ce qu'il faut faire

Mesurer l’intérêt d’un débit au service avec l’administrateur. Si retenu, décrire la représentation précise, la conversion des données historiques, la compatibilité des imports et les règles d’annulation. Requalifier F-29 et F-30 après validation.

## Critères d'acceptation

- [ ] Le choix de poursuivre ou de renoncer et ses motifs sont consignés.
- [ ] Si retenu, dix traits donnent 6 ml de débit sans dérive. Les scénarios de conflit et de retour arrière sont spécifiés avant toute écriture.

## Tests à ajouter ou adapter

Vérifier sur papier dix débits successifs, un double clic, une annulation après un autre débit, une correction manuelle et une restauration de sauvegarde.

## Points d'attention

Décision humaine sur la tenue d’un historique et la précision choisie. Cette étude ne modifie ni schéma ni données.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
