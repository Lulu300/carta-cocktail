---
id: D-74
title: "Mesurer les contrôles sur vingt PR pour éclairer D-63"
phase: D
lane: docs
criticite: moyenne
effort: S
status: todo
owner: agent
depends_on: [D-60, D-62]
touches: [docs/review/2026-12-24/15-observation.md]
sources: ["14-audit.md §Observation", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Le propriétaire demande vingt observations avant des décisions séparées. La collecte est autonome et en lecture seule.

## Problème constaté

Les historiques de runs mêlent plusieurs révisions d’une même PR et des déclencheurs différents. Ils ne constituent pas les vingt PR demandées.

## Ce qu'il faut faire

Prendre pour borne la fusion de la PR qui introduit cette fiche sur `develop`. Consigner sa date et son SHA au Journal. Relever les vingt PR ouvertes ensuite dans l’ordre de création, sans choisir selon le résultat. Relever pour chacune cible, numéro, dernier SHA, noms et déclencheurs, durées et conclusions de Chromium, dépendances arm64 et CodeQL. Remplacer les observations périmées et conserver les absences explicites.

## Critères d'acceptation

- [ ] Le relevé couvre vingt PR distinctes au dernier SHA, avec liens publics vérifiables, bornes, effectifs et méthode. Les relances ne gonflent pas l’échantillon.
- [ ] Le bilan sépare absence, annulation, infrastructure, défaut avéré, intermittence et cause indéterminée. Il précise médiane et 95e centile par contrôle avec dénominateurs.
- [ ] Trois conclusions indépendantes décrivent la disponibilité par branche et les limites pour D-63, sans modifier aucune règle.

## Tests à ajouter ou adapter

Recouper les SHA et résultats visibles sur les PR avec les runs. Vérifier le calcul sur un petit exemple avec relance, annulation, contrôle absent et nouvelle tête après avis.

## Points d'attention

Commencer par le protocole. Si moins de vingt PR sont disponibles, consigner le décompte et la condition de reprise sans conclure ni attendre en boucle. Ne publier aucun journal brut. Ne pas confondre dépendances sous émulation et images natives de D-78.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Observation, Accords).
