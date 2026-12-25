---
id: D-79
title: "Rendre le parcours ARM64 fiable obligatoire avant une version stable"
phase: D
lane: ci
criticite: moyenne
effort: S
status: blocked
owner: mixed
depends_on: [D-78]
touches: [.github/workflows/release.yml, .github/workflows/arm64-smoke.yml, .github/scripts/arm64-smoke.test.mjs, README.md, docs/plan/README.md]
sources: ["14-audit.md §Q2", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

La décision prévoit deux étapes. La seconde impose le parcours natif avant la publication stable une fois la fiabilité établie.

## Problème constaté

La disponibilité du serveur d’exécution et la stabilité des essais ne sont pas encore mesurées. Aucun nombre minimal de passages n’a été décidé.

## Ce qu'il faut faire

Présenter le bilan des exécutions informatives et les causes des échecs. Après confirmation de fiabilité, rendre la preuve du parcours natif indispensable pour les deux images candidates de la stable avant leur diffusion et la promotion des alias. Documenter la reprise.

## Critères d'acceptation

- [ ] Une preuve manquante, périmée ou négative empêche la diffusion stable. Les empreintes validées sont celles effectivement promues.
- [ ] Les essais informatifs et la procédure de préversion restent identifiables. Aucune protection de branche ne change.

## Tests à ajouter ou adapter

Simuler les chemins stable et préversion, succès sur une autre révision, changement d’empreinte, indisponibilité, annulation et échec d’un seul service. Vérifier l’ordre des jobs sans publier.

## Points d'attention

Le feu vert de fiabilité ne vaut pas autorisation de tag. Tenir compte de la règle de non-réécriture des versions publiées.

## Journal

- 2026-12-25 — Le propriétaire a validé le principe en deux temps. Les résultats de D-78 établissent-ils une fiabilité suffisante pour rendre le contrôle obligatoire ? Reprendre après D-78 et confirmation humaine documentée sur son bilan.
