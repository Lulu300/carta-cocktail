---
id: C-76
title: "Détecter une modification périmée de la composition d’une carte"
phase: C
lane: backend
criticite: haute
effort: L
status: todo
owner: agent
depends_on: [C-70, C-71]
touches: [backend/src/routes/menus.ts, backend/src/validation/menus.ts, frontend/src/components/admin/menus/, frontend/src/queries/menus.ts, frontend/src/services/api.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, backend/src/i18n/, frontend/src/i18n/locales/admin/, backend/prisma/schema.prisma, backend/prisma/migrations/, backend/src/routes/menuSections.ts, backend/src/routes/menuBottles.ts, backend/src/services/menuSyncService.ts, e2e/tests/menu-conflict.spec.ts]
sources: ["11-fiabilite.md §Q7"]
branch:
pr:
---

## Contexte

Le même administrateur peut ouvrir deux onglets ou utiliser l’éditeur en parallèle d’un script.

## Problème constaté

Après deux lectures de X, A ajoute Y et B masque X. Les deux écritures réussissent et Y disparaît de la carte.

## Décision du propriétaire du 23 décembre 2026

- Remplacer la composition d’une carte exige la version lue par le client. Cette règle vaut aussi pour les anciens clients API et MCP, qui devront être adaptés.
- Une écriture périmée est refusée en entier. Elle n’écrase aucune modification enregistrée.
- L’interface présente le dernier état et propose de rejouer le geste.
- La mise en œuvre prévoit la documentation de la rupture de contrat et les actions de mise à jour.

La décision ne fixe ni le mécanisme technique, ni un en-tête, ni un code HTTP. L’auteur les choisit d’après les conventions du dépôt et consigne ce choix au Journal.

## Ce qu'il faut faire

1. Donner au client une version de la composition avec chaque lecture qui sert à la modifier.
2. Exiger cette version pour remplacer la liste des cocktails ou des bouteilles. La vérifier et enregistrer la nouvelle composition de façon atomique.
3. Refuser sans rien écrire une version absente ou périmée, avec un message traduit qui distingue les deux cas.
4. Changer la version à chaque modification de la composition, quelle que soit la route. Couvrir les sections, l’ordre, la visibilité, les ajouts, les retraits et la synchronisation des cartes système.
5. En cas de conflit, présenter le dernier état et proposer de rejouer le seul geste concerné. Ne pas le rejouer sans l’accord de l’administrateur.
6. Documenter le nouveau contrat dans l’API et les outils MCP, avec l’adaptation attendue des clients.

## Critères d'acceptation

- [ ] Dans le scénario du problème constaté, la seconde écriture est refusée et Y reste sur la carte.
- [ ] Un remplacement de composition sans version est refusé sans écriture, par l’API comme par MCP.
- [ ] Aucune ligne masquée ne redevient visible par écrasement. Une mise à jour de section invalide aussi la lecture périmée.
- [ ] Deux remplacements simultanés fondés sur la même version ne réussissent pas tous les deux.
- [ ] Après un conflit, l’éditeur montre le dernier état et propose de rejouer le geste. Le geste rejoué conserve les modifications enregistrées entre-temps.
- [ ] La PR décrit la rupture de contrat et les actions avant et après la mise à jour. Le Journal contient la ligne « Notes de version » correspondante.

## Tests à ajouter ou adapter

Deux clients API et deux onglets Playwright, avec ordre inversé. Ajouter un client API et un client MCP sans version, puis avec une version périmée. Vérifier la file de sauvegarde rapide, le tri, la suppression d’une section et le résultat public. Vérifier la migration si nécessaire.

## Points d'attention

- `Menu.updatedAt` seul ne couvre pas les sections.
- La version est exigée pour remplacer la composition. La décision ne l’exige ni pour modifier seulement les informations de la carte, ni pour les opérations ciblées sur une section ou une bouteille.
- Recenser toutes les écritures qui changent une composition, y compris les suppressions en cascade d’un cocktail, d’une bouteille ou d’une section.
- Un onglet ouvert avant la mise à jour est aussi un ancien client. Son refus doit rester compréhensible.
- Appliquer les règles des changements cassants du [guide du plan](../README.md#auteur), avec `breaking: true`, la section « Required actions » de la PR et l’épinglage recommandé. Ne modifier ni `docs/releases/`, ni `UPGRADING.md`, réservés aux tâches de release.
- L’instantané des outils MCP et la documentation des clients ne figurent pas dans `touches`. Les y ajouter avec la raison au Journal s’ils changent.
- Découper la migration et l’interface si la solution dépasse deux jours. Aucune étape fusionnée ne doit exiger la version avant que l’éditeur sache l’envoyer.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
- 2026-12-23 — Le propriétaire a tranché le comportement des anciens clients. Le remplacement d’une composition exige une version, y compris de la part des anciens clients API et MCP, qui devront être adaptés. Une écriture périmée est refusée sans écraser les modifications enregistrées. Le dernier état est présenté et le geste peut être rejoué. La documentation de la rupture et les actions de mise à jour accompagneront la mise en œuvre. Aucun mécanisme, en-tête ou code HTTP n’est imposé. L’attente est levée et les prérequis C-70 et C-71 sont terminés. La fiche passe à `todo` et `agent`. Aucun code n’est modifié.
