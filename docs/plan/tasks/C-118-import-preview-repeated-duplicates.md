---
id: C-118
title: "Mesurer le coût des doublons répétés dans l’aperçu d’import de bouteilles"
phase: C
lane: backend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [C-111]
touches: [backend/src/routes/bottles.ts, backend/src/routes/bottles.test.ts]
sources: []
branch:
pr:
---

## Contexte

L’aperçu d’un import signale, pour chaque ligne, les bouteilles du stock qui ont le même nom, la même capacité et la même catégorie (`potentialDuplicates`). L’assistant n’en affiche que le nombre.

## Problème constaté

Lu dans le code le 2026-12-26, pendant la relecture de [C-111](C-111-import-row-quantity-cap.md). Rien n’a été mesuré.

Deux lignes identiques reçoivent chacune la liste complète. C’était déjà le cas pour des lignes séparées et pour les fichiers du `POST` d’export. Depuis C-111, c’est aussi le cas des lignes issues d’une même ligne de plus de 50 bouteilles. La taille de la réponse dépend donc du stock autant que du fichier. La limite de poids ajoutée par C-111 ne porte que sur les lignes du fichier.

## Ce qu'il faut faire

Commencer par un diagnostic.

1. Mesurer la taille de la réponse et la durée de l’aperçu pour des stocks et des fichiers ordinaires, données synthétiques.
2. Relever qui lit `potentialDuplicates` : écran, types générés, documentation de l’API, MCP.
3. Conclure. Si le coût reste négligeable, consigner les mesures et classer la fiche (`dropped`). Sinon, comparer les corrections possibles et proposer la plus simple.

## Critères d'acceptation

- [ ] Les mesures sont consignées, avec le stock et le fichier utilisés.
- [ ] Les consommateurs de la liste sont identifiés.
- [ ] La conclusion est motivée. Une correction qui change la réponse de l’API est soumise au propriétaire avant tout code.

## Tests à ajouter ou adapter

Aucun pour le diagnostic. En cas de correction, comparer pour chaque ligne le nombre de doublons annoncé avant et après, y compris pour des lignes voisines identiques.

## Points d'attention

- La réponse est un contrat de l’API. Ne pas retirer ni tronquer la liste sans accord.
- Garder des volumes ordinaires. Pas d’essai de surcharge, et aucune description d’un tel essai dans la fiche, la PR ou les notes de version.
- [C-112](C-112-import-confirm-bounded-diagnostics.md) modifie aussi `routes/bottles.ts`. Ne pas les traiter en parallèle.

## Journal

- 2026-12-26 — Fiche issue de la relecture intermédiaire de [C-111](C-111-import-row-quantity-cap.md). Aucune mesure ni choix d’API à ce stade.
