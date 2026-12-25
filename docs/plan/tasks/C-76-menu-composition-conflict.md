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
touches: [backend/src/routes/menus.ts, backend/src/validation/menus.ts, frontend/src/components/admin/menus/, frontend/src/queries/menus.ts, frontend/src/services/api.ts, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, backend/src/i18n/, frontend/src/i18n/locales/admin/, backend/prisma/schema.prisma, backend/prisma/migrations/, backend/src/routes/menuSections.ts, backend/src/routes/menuBottles.ts, backend/src/services/menuSyncService.ts, e2e/tests/menu-conflict.spec.ts, backend/src/services/menuComposition.ts, backend/src/routes/public.ts, backend/src/test/gate.ts]
sources: ["11-fiabilite.md §Q7", "14-audit.md §BE-06", "14-audit.md §BE-10", "14-audit.md §BE-13", "14-audit.md §S5"]
branch:
pr:
---

## Contexte

Le même administrateur peut ouvrir deux onglets ou utiliser l’éditeur en parallèle d’un script.

## Problème constaté

Après deux lectures de X, A ajoute Y et B masque X. Les deux écritures réussissent et Y disparaît de la carte.

## Décision du propriétaire du 23 décembre 2026

- Remplacer la composition d’une carte exige la version lue par le client. Cette règle vaut aussi pour les anciens clients API et MCP, qui devront être adaptés.
- Le tri complet des bouteilles (`reorderMenuBottles`) et celui des sections (`reorderMenuSections`) exigent aussi cette version. Les anciens clients qui trient devront la transmettre.
- Une écriture périmée est refusée en entier. Elle n’écrase aucune modification enregistrée.
- L’interface présente le dernier état et propose de rejouer le geste.
- La mise en œuvre prévoit la documentation de la rupture de contrat et les actions de mise à jour.

Le tri complet a fait l’objet d’une seconde réponse, le même jour. « Oui, protéger aussi le tri complet. Les anciens clients qui trient devront transmettre la version. »

La décision ne fixe ni le mécanisme technique, ni un en-tête, ni un code HTTP. L’auteur les choisit d’après les conventions du dépôt et consigne ce choix au Journal.

## Ce qu'il faut faire

1. Donner au client une version de la composition avec chaque lecture qui sert à la modifier.
2. Exiger cette version pour remplacer la liste des cocktails ou des bouteilles, et pour les deux tris complets, celui des bouteilles et celui des sections. La vérifier et enregistrer la nouvelle composition ou le nouvel ordre de façon atomique.
3. Refuser sans rien écrire une version absente ou périmée, avec un message traduit qui distingue les deux cas. Ce refus vaut même si le tri envoie exactement les identifiants enregistrés, que les contrôles actuels acceptent.
4. Changer la version à chaque modification de la composition, quelle que soit la route. Un tri réussi la change donc aussi. Couvrir les sections, l’ordre, la visibilité, les ajouts, les retraits et la synchronisation des cartes système.
5. En cas de conflit, présenter le dernier état et proposer de rejouer le seul geste concerné. Ne pas le rejouer sans l’accord de l’administrateur.
6. Documenter le nouveau contrat dans l’API et les outils MCP, avec l’adaptation attendue des clients qui remplacent une composition et de ceux qui trient.

Regrouper les écritures concernées dans un service de composition réutilisable par F-26. Pour les positions égales déjà possibles, départager de manière stable et identique les lectures publiques et administratives. Vérifier les contrats d’erreur sans dupliquer de règle côté client.

## Critères d'acceptation

- [ ] Dans le scénario du problème constaté, la seconde écriture est refusée et Y reste sur la carte.
- [ ] Un remplacement de composition sans version est refusé sans écriture, par l’API comme par MCP.
- [ ] Un tri complet des bouteilles ou des sections sans version, ou avec une version périmée, est refusé sans écriture, même avec les mêmes identifiants. La règle vaut pour l’API, et pour MCP là où ces tris sont accessibles.
- [ ] De deux tris concurrents fondés sur la même version, un seul réussit et son ordre reste enregistré.
- [ ] Un tri réussi change la version. Un remplacement de composition fondé sur la version précédente est alors refusé, et un tri périmé l’est aussi après un remplacement.
- [ ] Aucune ligne masquée ne redevient visible par écrasement. Une mise à jour de section invalide aussi la lecture périmée.
- [ ] Deux remplacements simultanés fondés sur la même version ne réussissent pas tous les deux.
- [ ] Après un conflit, l’éditeur montre le dernier état et propose de rejouer le geste, y compris un tri. Avec l’accord de l’administrateur, le geste rejoué part de ce dernier état. Il conserve les modifications enregistrées entre-temps.
- [ ] La PR décrit la rupture de contrat et les actions avant et après la mise à jour. Le Journal contient la ligne « Notes de version » correspondante.
- [ ] À positions égales, éditeur et carte publique gardent le même ordre relatif des éléments visibles, y compris après relecture.

## Tests à ajouter ou adapter

Réutiliser la barrière de concurrence des tests de sauvegarde, en l’extrayant si nécessaire. Introduire des positions identiques pour deux éléments et comparer leurs identifiants dans les deux lectures.

Deux clients API et deux onglets Playwright, avec ordre inversé. Ajouter un client API et un client MCP sans version, puis avec une version périmée. Pour chacun des deux tris complets, reprendre les cas sans version et avec une version périmée, avec des identifiants inchangés, puis relire l’ordre enregistré. Lancer deux tris concurrents sur les mêmes identifiants avec des ordres inversés. Vérifier que la version change après un succès et reste la même après un refus. Croiser les écritures avec un tri puis un remplacement périmé, et un remplacement puis un tri périmé. Rejouer un tri refusé sur le dernier état.

Vérifier la file de sauvegarde rapide, le tri, la suppression d’une section et le résultat public. Vérifier la migration si nécessaire.

## Points d'attention

- `Menu.updatedAt` seul ne couvre pas les sections.
- La version est exigée pour remplacer la composition et pour les deux tris complets, qui ne sont pas des opérations ciblées. La décision ne l’exige ni pour modifier seulement les informations de la carte, ni pour les opérations ciblées sur une section ou une bouteille. Ne pas l’étendre à d’autres opérations.
- Les clients MCP doivent pouvoir transmettre la version. Aujourd’hui, un outil MCP et Code Mode n’envoient que des paramètres de chemin, des paramètres de requête et un corps. Ils ne rendent aucun en-tête de réponse. Les deux tris n’ont pas d’outil MCP dédié, mais Code Mode peut les appeler. Vérifier ce transport avant de retenir un mécanisme et le documenter.
- Les actions de mise à jour doivent citer les anciens clients qui trient les bouteilles ou les sections, avec la lecture qui leur donne la version.
- Recenser toutes les écritures qui changent une composition, y compris les suppressions en cascade d’un cocktail, d’une bouteille ou d’une section.
- Un onglet ouvert avant la mise à jour est aussi un ancien client. Son refus doit rester compréhensible.
- Appliquer les règles des changements cassants du [guide du plan](../README.md#auteur), avec `breaking: true`, la section « Required actions » de la PR et l’épinglage recommandé. Ne modifier ni `docs/releases/`, ni `UPGRADING.md`, réservés aux tâches de release.
- L’instantané des outils MCP et la documentation des clients ne figurent pas dans `touches`. Les y ajouter avec la raison au Journal s’ils changent.
- Découper la migration et l’interface si la solution dépasse deux jours. Aucune étape fusionnée ne doit exiger la version avant que l’éditeur sache l’envoyer.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
- 2026-12-23 — Le propriétaire a tranché le comportement des anciens clients. Le remplacement d’une composition exige une version, y compris de la part des anciens clients API et MCP, qui devront être adaptés. Une écriture périmée est refusée sans écraser les modifications enregistrées. Le dernier état est présenté et le geste peut être rejoué. La documentation de la rupture et les actions de mise à jour accompagneront la mise en œuvre. Aucun mécanisme, en-tête ou code HTTP n’est imposé. L’attente est levée et les prérequis C-70 et C-71 sont terminés. La fiche passe à `todo` et `agent`. Aucun code n’est modifié.
- 2026-12-23 — Complément du propriétaire sur le tri complet des bouteilles et des sections. « Oui, protéger aussi le tri complet. Les anciens clients qui trient devront transmettre la version. » `reorderMenuBottles` et `reorderMenuSections` suivent donc la même règle que le remplacement de la composition. Un tri sans version ou périmé est refusé sans écriture, même avec les mêmes identifiants, et le premier ordre enregistré est conservé. Le geste peut être rejoué sur le dernier état après accord. Les opérations ciblées restent hors de cette exigence. Aucun mécanisme ni code HTTP n’est imposé. La fiche reste en `todo` et `agent`. Aucun code n’est modifié.
- 2026-12-25 — Audit du 24 décembre. Le service de composition, la lecture publique et la barrière de test entrent dans `touches` pour centraliser la version, départager les positions et tester les écritures simultanées. La protection des recettes relève de C-102.
