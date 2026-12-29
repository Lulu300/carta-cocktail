---
id: F-30
title: "Confirmer et annuler une consommation réelle de stock"
phase: F
lane: frontend
criticite: basse
effort: L
status: todo
owner: agent
depends_on: [F-29]
touches: [backend/prisma/schema.prisma, backend/prisma/migrations/, backend/src/app.ts, backend/src/middleware/maintenance.ts, backend/src/services/, backend/src/routes/, backend/src/validation/, backend/src/i18n/, backend/src/contracts/frontendTypes.ts, frontend/src/types/generated.ts, frontend/src/types/index.ts, frontend/src/services/api.ts, frontend/src/queries/, frontend/src/components/admin/cocktails/, frontend/src/pages/admin/CocktailsPage.tsx, frontend/src/i18n/locales/admin/, e2e/tests/servings.spec.ts, docs/agents/api.md, docs/operations.md]
sources: ["13-produit.md §7 · Enregistrer"]
branch:
pr:
---

## Contexte

Après intégration de [F-29](F-29-precise-stock-model.md), appliquer le [modèle v7 validé dans F-28](../stock-service.md). Seul l’administrateur connecté dans l’application peut enregistrer, annuler, consulter les mouvements et les purger manuellement. Aucune expiration automatique.

## Problème constaté

La simulation ne sait pas quelles bouteilles ont réellement servi. Une confirmation périmée, un double clic ou la perte du reçu peut fausser le stock. Restaurer un ancien niveau pour annuler un service effacerait les mouvements suivants.

## Ce qu'il faut faire

1. Partir de [CocktailsPage](../../../frontend/src/pages/admin/CocktailsPage.tsx). Compléter la simulation F-27 avec le choix des bouteilles et le recalcul après chaque changement de parts. Séparer cette lecture de [l’aperçu du service réel](../stock-service.md#comment-enregistrer-un-service). Indiquer emplacement, identifiants des homonymes, volumes avant et après, parts, débits, totaux et écart signé.
2. Respecter les lignes nommées, répartir les lignes génériques dans leur catégorie et garder les préférences indicatives. Traiter les six contrôles de F-27, vérifier les sommes décimales puis appliquer le calcul par bouteille de F-29. Ne jamais additionner les totaux de contrôle de C-77.
3. Réserver les routes de service, d’historique et de purge à la session via `SESSION_ONLY_ROUTES`, y compris les aperçus et les reçus. Vérifier les droits côté serveur à chaque étape. Conserver séparément les corrections d’inventaire de F-29. Adapter contrats générés, OpenAPI et messages en français et anglais.
4. Mettre en œuvre [la confirmation et l’annulation](../stock-service.md#historique-droits-et-annulation) en transactions et [la purge manuelle](../stock-service.md#purge-manuelle). Conserver les instantanés des mouvements avec auteur, date, motif, recettes, verres, bouteilles, capacités et niveaux. Détacher les références courantes supprimées sans modifier les faits historiques.

## Critères d'acceptation

- [ ] Une ligne par recette et 1 à 999 verres. Recette vide, source inconnue non résolue, mesure requise absente ou stock insuffisant bloquent l’ensemble. Un ingrédient indisponible exige confirmation sans changer de disponibilité. Les ingrédients libres ne débitent aucune bouteille.
- [ ] Pour 1,5 ml, deux parts saisies de 0,8 ml sont refusées. Deux parts de 0,75 ml donnent 1,6 ml après arrondi, avec confirmation explicite de +0,1 ml et au moins 0,8 ml sur chaque bouteille. Un écart négatif exige aussi confirmation. Un cumul positif arrondi à zéro exige une mesure.
- [ ] Après contrôle de session et de génération, rechercher la confirmation avant de vérifier les versions. Un renvoi identique rend le reçu initial. Un contenu différent sous la même clé est refusé. Deux clés distinctes pour le même aperçu ne produisent pas deux débits. Le reçu et les débits sont indissociables.
- [ ] Pour toute nouvelle demande, recalculer et revalider répartition, confirmations, versions, stock, catégories, recettes, unités et facteurs. Un changement utile impose un nouvel aperçu et une nouvelle confirmation sans débit partiel. Après perte de réponse, rechercher le reçu avant tout nouvel envoi.
- [ ] Une seule écriture inverse rend les quantités d’origine. 350 − 40 − 25 + 40 laisse 325 ml, même après un second clic ou la suppression de la recette. Disparition de bouteille, inventaire, correction bloquante, changement même temporaire de capacité ou débordement sur une bouteille concernée bloquent toute l’annulation. Proposer une correction motivée.
- [ ] L’aperçu de purge affiche la date limite exclusive, le fuseau, les bornes, les décomptes, les éléments conservés et le sort des sauvegardes. Une sélection vide laisse la génération intacte. Si la sélection change, demander une nouvelle confirmation. La purge garde les paires service et annulation ensemble, renouvelle la génération dans la transaction et préserve les séquences bloquantes. Aucune modification du stock, aucune rotation de copies, aucun rejeu possible des anciennes confirmations.
- [ ] Invités, jetons API et MCP, Code Mode compris, n’obtiennent ni accès ni détails. Une perte ou un remplacement de session ferme les aperçus et masque les données privées. Une réponse tardive ou un retour arrière ne les réaffiche pas.

## Tests à ajouter ou adapter

- Reprendre [les scénarios v7](../stock-service.md#cas-à-vérifier-exclusivement-sur-copie-isolée) côté serveur et dans l’application. Couvrir les deux partages de 0,45 ml, les dix traits, les homonymes, les demandes directes et génériques, les anciennes lignes à zéro et les mesures manuelles.
- Vérifier qu’une source inconnue bloque tout le service. Rétablir un ingrédient libre indisponible et exiger confirmation sans débit pour cette ligne ni changement de disponibilité. Rétablir une bouteille dans un autre cas et vérifier son stock avant débit.
- Reprendre le test de correction API et MCP de F-29 après une purge non vide qui laisse le niveau et la version locale de la bouteille identiques. Avec des droits d’écriture valides, refuser sans écriture la demande préparée avant purge. Après une nouvelle lecture, accepter une nouvelle correction motivée avec la version courante.
- Croiser deux aperçus sur 60 ml, double clic, perte du reçu, recette supprimée, unité ou catégorie modifiée, échec en transaction et renvoi après purge ou restauration. Vérifier l’annulation après autre débit, inventaire sur une autre bouteille, retour de capacité à sa valeur initiale et suppression de bouteille. Tester purge vide, refusée, devenue périmée ou interrompue, paire à cheval sur la limite et horloge reculée.
- Tester les droits par les routes et les refus via MCP. Dans le navigateur, couvrir le parcours complet en français et anglais, deux onglets et le retour après démontage comme dans [E-135](E-135-settings-history-after-signout.md). Vérifier la session avant relecture, la suppression des données sensibles à la fermeture et l’absence de renvoi automatique. Actualiser stocks, menus, disponibilités et pénuries après service ou annulation, seulement l’historique après purge. Un refus ne modifie aucun niveau en cache.
- Sur copies isolées uniquement, rejouer les migrations sous `node:sqlite` à vide et sur copies historiques. Contrôler `PRAGMA foreign_key_check`, les références après suppression, la rotation de [C-99](C-99-pre-restore-retention.md) avant et après les deux migrations, la restauration conjointe stock et historique et le retour à une version compatible.

## Points d'attention

Attendre la fusion de F-29. Sérialiser avec [C-102](C-102-recipe-write-conflicts.md) et tout changement de schéma Prisma. Relire le contrat de recette intégré et régénérer la migration si nécessaire. Respecter les contrôles de `restoreCopySchemas.ts`. Limiter les protections de session à cette fonctionnalité. Essais exclusivement sur copies isolées, aucun accès au stock réel. Si le travail dépasse trois jours, prévoir des fiches liées selon le plan, sans exposer de service incomplet.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
- 2026-12-29 — Le propriétaire valide la v7, dont les droits et la conservation jusqu’à purge manuelle, et autorise le développement après les prérequis, avec essais sur copie uniquement. Requalification par F-28 en `todo`, `owner: agent`. L’entrée prévue suit la liste de F-27 dans `CocktailsPage.tsx`. Les chemins incluent les gardes de session et de maintenance ainsi que la documentation des accès et de la reprise. Aucun développement commencé.
