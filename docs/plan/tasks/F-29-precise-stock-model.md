---
id: F-29
title: "Migrer les stocks vers la précision validée pour le service"
phase: F
lane: backend
criticite: basse
effort: M
status: todo
owner: agent
depends_on: [F-28]
touches: [backend/prisma/schema.prisma, backend/prisma/migrations/, backend/docker-entrypoint.sh, backend/src/bootstrap/, backend/src/scripts/, backend/src/app.ts, backend/src/middleware/maintenance.ts, backend/src/validation/, backend/src/routes/bottles.ts, backend/src/routes/categories.ts, backend/src/routes/public.ts, backend/src/routes/shortages.ts, backend/src/routes/availability.ts, backend/src/routes/backup.ts, backend/src/utils/bottlesImport.ts, backend/src/utils/bottlesExport.ts, backend/src/services/availabilityService.ts, backend/src/services/backupService.ts, backend/src/services/restoreCopySchemas.ts, backend/src/services/bottleImport.ts, backend/src/services/bottleExport.ts, backend/src/services/cocktail/cocktailImport.ts, backend/src/services/menuVisibility.ts, backend/src/contracts/frontendTypes.ts, backend/src/i18n/, backend/src/mcp/catalog.ts, backend/src/mcp/codeMode.ts, backend/src/mcp/__snapshots__/tools.json, frontend/src/types/generated.ts, frontend/src/types/index.ts, frontend/src/types/importWizard.ts, frontend/src/services/api.ts, frontend/src/queries/, frontend/src/components/admin/bottles/, frontend/src/components/admin/cocktails/, frontend/src/components/admin/menus/, frontend/src/components/admin/shortages/, frontend/src/components/import/, frontend/src/pages/admin/, frontend/src/pages/public/BottleGroupRow.tsx, frontend/src/pages/public/useMenuFilter.ts, frontend/src/utils/, frontend/src/i18n/locales/admin/, docs/operations.md, docs/agents/api.md, docs/agents/backend.md]
sources: ["13-produit.md §7 · Enregistrer"]
branch:
pr:
---

## Contexte

Après intégration de [F-28](F-28-stock-precision-study.md), appliquer le [modèle v7](../stock-service.md). Cette étape convertit le stock et permet les corrections d’inventaire. La simulation reste en lecture seule. La saisie des répartitions, les débits de service, la consultation et la purge de l’historique viennent en [F-30](F-30-record-servings.md).

## Problème constaté

Au pourcentage entier près, de petites consommations peuvent ne jamais réduire le stock ou l’épuiser trop tôt. Un ancien formulaire peut aussi écraser une mesure exacte en renvoyant son affichage arrondi.

## Ce qu'il faut faire

1. Contrôler les capacités, les bornes et chaque couple capacité et pourcentage avant migration et avant installation d’un ZIP. Convertir une seule fois selon [la règle des anciens niveaux](../stock-service.md#anciens-niveaux). Si une mesure manque, lister les bouteilles et interrompre avant remplacement. Prévoir la résolution sur copie de travail et la reprise sans double conversion.
2. Adapter ensemble les lectures, créations et écritures, l’import de stock et de recettes, les exports, les groupes, filtres, tris, doublons, pénuries, achats, cartes et disponibilités. Mutualiser côté serveur le calcul par bouteille pour les affectations certaines de F-27 et le futur aperçu. Conserver le calcul théorique public et celui de `maxServings`.
3. Séparer [les corrections explicites](../stock-service.md#compatibilité-des-écritures-api-et-mcp) des métadonnées. Prévoir une version par bouteille, une génération invalidant les demandes anciennes, un journal minimal des corrections et la dernière séquence bloquante par bouteille, durable après purge. En transaction, vérifier droits, version et valeurs, tracer auteur, motif et état avant et après. Retourner l’état et sa nouvelle version sans exposer l’historique.
4. Mettre à jour schémas stricts, OpenAPI, contrats générés, outils et exemples MCP, clients et messages en français et anglais. Documenter [la restauration et le retour arrière](../stock-service.md#imports-sauvegardes-et-retour-arrière), y compris le renouvellement de génération à froid.

## Critères d'acceptation

- [ ] Un entier en dixièmes de ml compris entre 0 et dix fois la capacité en ml fait foi. 705 ml à 33 % donnent 232,7 ml. Les faux extrêmes exigent une mesure. Aucune conversion ne crée de service.
- [ ] Dix retraits de 0,6 ml dans le calcul partagé laissent 694,0 ml sur 700 ml. L’administration affiche le volume exact. Pour 0,1 et 699,9 ml sur 700 ml, les anciens lecteurs reçoivent 1 et 99 %. Seuls les vrais extrêmes donnent 0 et 100 %.
- [ ] Un renommage avec pourcentage absent ou identique préserve le volume. Une capacité inchangée est ignorée. Un changement implicite de niveau ou de capacité fait refuser toute la demande. Le formulaire ne renvoie que les champs modifiés.
- [ ] La correction conserve le volume qui tient sauf nouvelle mesure explicite. Passer de 750 à 700 ml avec 720,0 ml exige une mesure valide. Avec 680,0 ml, version et motif, une seule correction modifie les deux valeurs. L’application impose l’aperçu conjoint. Les clients API et MCP autorisés en écriture peuvent corriger directement ou demander un aperçu sans effet sur la version ni le stock. Sur 409, conserver la saisie et montrer l’état courant pour reprise manuelle.
- [ ] Les anciens JSON, CSV et ZIP restent lisibles. Un format versionné à un seul niveau exact conserve ordre, sélection et volumes au réimport. 699,9 et 693,0 ml restent distincts malgré les 99 % communs. Les imports créent sans remplacer. Un export ancien avec perte éventuelle prévient avant confirmation.
- [ ] À 209,9 ml sur 700 ml, la pénurie à 30 % reste visible et l’écart exact accompagne `Shortage.totalPercent` entier. Deux demi-bouteilles de 700 et 1 000 ml valent une bouteille au seuil et 850 ml pour les recettes.
- [ ] Avec 0,4 ml restants et une affectation certaine, 0,44 ml donnent un débit prévu de 0,4 ml et 0,45 ml un manque de 0,1 ml. Si la répartition peut changer le résultat, renvoyer `feasible: false` et « Répartition à préciser », distinct d’une pénurie. Aucune simulation ne réserve ni ne débite.
- [ ] Après restauration, volumes, totaux, corrections et exports concordent avec la sauvegarde. La génération est neuve avant reprise des écritures. Les anciennes demandes sont refusées. Le retour à la version précédente est vérifié sur une copie compatible.

## Tests à ajouter ou adapter

- Reprendre [les exemples v7](../stock-service.md#cas-à-vérifier-exclusivement-sur-copie-isolée) dans le calcul, les routes et l’interface. Tester bornes et débordements, 4 ml à 1 %, 5 ml à 1 et 99 %, 1 ml à 95 %, seuils, tri et visibilité publique. Couvrir les créations par les deux assistants, mesures absentes, champs contradictoires, doublons et sélection d’export périmée.
- Croiser deux onglets, API et MCP, correction directe ou après aperçu. Refuser toute correction sans droit, motif ou version, hors capacité ou périmée. Vérifier l’atomicité, le cache et la reprise manuelle. Contrôler les types générés et le catalogue MCP.
- Préparer une correction par API puis répéter le cas par MCP. Restaurer une sauvegarde où la bouteille a le même niveau et la même version locale. Avec des droits d’écriture à nouveau valides, vérifier que l’ancienne demande est refusée sans écriture. Relire la bouteille et vérifier qu’une nouvelle correction motivée avec la version courante réussit.
- Sur copies isolées uniquement, vérifier démarrage et ZIP ancien ou récent, refus avant bascule, interruption et reprise, retour à froid et rotation de C-99. Rejouer le SQL livré sous `node:sqlite` à vide et sur copies historiques, contrôler `restoreCopySchemas.ts` et `PRAGMA foreign_key_check`. Documenter les contrôles du banc avant la version finale.

## Points d'attention

Attendre la fusion de F-28. Sérialiser avec [C-102](C-102-recipe-write-conflicts.md) et toute migration Prisma. Revoir la base et régénérer la migration si nécessaire. Respecter [C-99](C-99-pre-restore-retention.md) et le [séquencement technique proposé](../stock-service.md#séquencement-technique-proposé). Essais exclusivement sur copies isolées, aucun accès au stock réel. La rupture des écritures historiques exige `breaking: true`, « Required actions », épinglage recommandé et « Notes de version » pour l’adaptation des clients avant mise à niveau.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
- 2026-12-29 — Le propriétaire valide le périmètre v7 et autorise le développement après les prérequis, avec essais sur copie uniquement. Requalification par F-28 en `todo`, `owner: agent`. Extension des chemins prévus aux contrôles de démarrage et de restauration, aux consommateurs du stock, à la simulation, aux contrats API et MCP et aux consignes de reprise pour traiter la précision de bout en bout. Aucun développement commencé.
