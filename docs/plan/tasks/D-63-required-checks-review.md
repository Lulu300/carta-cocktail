---
id: D-63
title: "Suivre la protection arm64 de develop et l’observation de Chromium et CodeQL"
phase: D
lane: docs
criticite: basse
effort: S
status: blocked
owner: mixed
depends_on: [D-60, D-62, D-74]
touches: [docs/agents/quality.md, docs/plan/README.md]
sources: ["10-workflow.md §Parcours", "14-audit.md §Observation", "14-audit.md §Accords", "15-observation.md §Chromium", "15-observation.md §Dépendances arm64", "15-observation.md §CodeQL"]
branch:
pr:
---

## Contexte

Le propriétaire gère les règles GitHub. Les nouveaux contrôles doivent avoir été observés avant de devenir obligatoires.

## Problème constaté

Un contrôle absent sur une branche ou trop instable peut bloquer toutes les fusions. Les comptes des agents ne constituent pas forcément des identités indépendantes.

## Bilan de D-74

Le [relevé final](../../review/2026-12-24/15-observation.md) couvre les vingt têtes fusionnées de #418 à #437 vers `develop` sur environ un jour, sans échantillon sur `main`.

| Contrôle | Résultat sur les vingt têtes | Médiane | 95e centile |
| --- | --- | --- | --- |
| `Docker build (backend arm64 dependencies)` | 20 succès | 23 s | 30 s |
| `E2E (Playwright)` sur Chromium | 20 succès | 230,5 s | 333 s |
| CodeQL | 20 absences | non calculable | non calculable |

L’échec Chromium d’une ancienne tête de #436 reste hors échantillon. [E-120](E-120-reconnect-fallback.md) a reproduit et corrigé le défaut. La suite est passée de 43 à 76 parcours pendant la mesure.

## Décisions du propriétaire du 27 décembre 2026

- **Dépendances arm64.** Rendre le contrôle obligatoire sur `develop` uniquement. Seul le propriétaire applique la protection. Le job [CI](../../../.github/workflows/ci.yml) construit l’étage backend `prod-deps` sous QEMU. Le contrôle natif des deux images avant une version stable relève de [D-79](D-79-stable-arm64-check.md), toujours en attente.
- **Chromium.** Laisser [E2E (Playwright)](../../../.github/workflows/e2e.yml) en observation quelques semaines supplémentaires, vu la brièveté du relevé. La coordination propose un réexamen le **17 janvier 2027**. Cette date reste à confirmer par le propriétaire et ne déclenche aucune obligation.
- **CodeQL.** Préparer l’observation sur `develop`, sans en faire une condition de fusion. Vérifier d’abord la compatibilité avec la configuration existante. Conserver les exigences de `main`.

## Ce qu'il faut faire

1. **Protection à appliquer par le propriétaire.** Relever les règles effectives des deux branches avant intervention. Laisser intacte la règle commune `Require PR and CI on main and develop`. Le propriétaire ajoute une règle distincte ciblant seulement `develop`, avec le contrôle exact `Docker build (backend arm64 dependencies)` de source `GitHub Actions`. Vérifier les deux branches après application. En cas de problème, le propriétaire peut retirer uniquement la règle ajoutée, puis comparer à l’état initial.
2. **Suivi de Chromium.** Continuer le relevé au dernier SHA par PR selon D-74. Distinguer annulations, défauts, problèmes d’infrastructure et intermittences. Présenter les durées et l’évolution des parcours au propriétaire avant toute nouvelle décision.
3. **Diagnostic CodeQL avant activation.** D-74 a observé la configuration par défaut active sans workflow CodeQL versionné. La cause des absences reste inconnue. Vérifier en lecture seule le mode actif, les branches couvertes, la branche par défaut, les protections effectives, les événements de PR et les langages analysés. Comparer les résultats et les déclencheurs sur les deux cibles, y compris après application de la règle arm64. Distinguer résultat absent, neutre et analyse exécutée. Hors série sur `main`, #415 montrait `CodeQL` avec `Analyze (actions)` et `Analyze (javascript-typescript)`, #416 un résultat neutre sans job d’analyse.
4. **Suite du diagnostic.** Établir si le mode actuel permet l’observation sur `develop` sans perturber `main`. Si une autre configuration paraît nécessaire, vérifier sa compatibilité avec le mode par défaut, les risques de doublons ou de perte de couverture, les droits requis et le retour arrière. Soumettre le diagnostic et la méthode au propriétaire avant toute activation distincte. Cette fiche ne modifie aucun workflow, droit ni réglage.
5. Consigner dans les guides les contrôles réellement appliqués et les observations, en distinguant les décisions des changements vérifiés.

## Critères d'acceptation

- [ ] Les cinq contrôles communs restent exigés sur les deux branches, à savoir `Backend`, `Frontend`, `Docker build (backend)`, `Docker build (frontend)` et [`Smoke (docker compose)`](../../../.github/workflows/smoke.yml). Après intervention du propriétaire, seul `develop` exige en plus `Docker build (backend arm64 dependencies)` de source GitHub Actions.
- [ ] La règle commune et les exigences de `main` sont inchangées, y compris les résultats CodeQL sans nouvelle alerte de sécurité haute ou supérieure ni erreur nouvelle. La relecture indépendante demeure requise.
- [ ] Chromium reste informatif. Le prochain bilan distingue les résultats sur les dernières têtes des échecs sur des révisions remplacées.
- [ ] Le diagnostic CodeQL documente les déclencheurs, les limites et une méthode compatible ou les obstacles à lever. L’observation sur `develop` reste non bloquante et son activation ne peut être annoncée sans preuve sur une PR.

## Tests à ajouter ou adapter

Comparer les règles et les contrôles exigés avant et après intervention humaine avec les noms, sources et résultats visibles sur les PR des deux branches. Vérifier la cible du sixième contrôle et le retour aux cinq contrôles communs en simulant le retrait de la seule règle ajoutée. Simuler un contrôle manquant, une annulation et une nouvelle révision après avis. Pour CodeQL, comparer absence, résultat neutre et analyse effective sans confondre les noms des jobs et le résultat de sécurité.

## Points d'attention

Les workflows CI, Smoke et E2E déclarent les PR vers les deux branches. Leur présence ne prouve aucune obligation. Aucun changement de droits ou de protections par les agents, aucun contournement administrateur. Ne pas exiger une seconde identité indisponible.

## Journal

- 2026-12-13 · Bloquée jusqu’au bilan du pilote de contrôles et à la décision du propriétaire.
- 2026-12-25 — Le propriétaire demande vingt PR avant tout arbitrage. Collecte confiée à D-74. Faut-il exiger Chromium, exiger les dépendances arm64 et avancer CodeQL sur `develop` ? Reprendre après D-74 et trois décisions humaines distinctes, y compris les reports éventuels. Aucune protection modifiée.
- 2026-12-27 — D-74 terminée. Le propriétaire retient la règle supplémentaire arm64 sur `develop` seul, l’observation prolongée de Chromium et l’observation non bloquante de CodeQL après diagnostic. Aucune règle appliquée par cette mise à jour. Maintenir `blocked` et `mixed`. Quand le propriétaire pourra-t-il appliquer la règle distincte ? Reprendre avec lui dès qu’il prévoit l’intervention pour relever l’état initial, puis vérifier les deux branches après sa confirmation. Soumettre le diagnostic CodeQL avant toute activation et revoir Chromium après quelques semaines (17 janvier 2027 proposé par la coordination).
