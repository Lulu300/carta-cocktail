# Agents, automatisation et tickets

Audit du 13 décembre 2026 sur `develop` au commit `b6f210c`. La modernisation du workflow passe en premier. Les mesures décrivent la situation avant ajout des nouvelles fiches.

## Isolation

`scripts/smoke/smoke.sh` utilise `BASE_URL` et le projet Compose séparément. Il modifie les paramètres, recrée le backend et le suspend aux lignes 215 et 274–297. Si la vérification échoue pendant la pause, le nettoyage ne reprend pas le conteneur. `custom-uid.sh` change les propriétaires des volumes. Le parcours de restauration Playwright réécrit la base. Deux projets distincts peuvent en outre demander les mêmes ports 80 et 3001.

D-50 doit garantir que seuls les services et volumes créés pour l’essai sont visés, même lors d’un échec ou d’une interruption. La pile habituelle, les autres sessions, les images de base et le jeu privé du banc restent intacts.

## Outillage

Les contrôles suivants passent sous Node 26.13.1. Seule la première suite est exécutée par le job `Backend` à la date de l’audit.

| Contrôle | Résultat |
|---|---|
| `node --test '.github/scripts/*.test.mjs'` | 80 réussites |
| `node --test docs/plan/build.test.mjs` | 7 réussites |
| `node --test 'scripts/upgrade-test/test/*.test.mjs'` | 69 réussites |
| `node docs/plan/build.mjs --check` | 221 fiches valides |

D-51 exécute les contrôles manquants dès la PR. Les tests unitaires du banc ne demandent ni Docker ni la copie privée utilisée pour tester une mise à niveau. D-64 anticipe aussi la validation des notes actuellement effectuée sur le tag.

## Sélection

Le décompte de 218 fiches closes regroupe 215 réalisations et 3 abandons. Les trois fiches encore ouvertes B-22, D-47 et F-07 attendent des versions compatibles. Les sortir du lot automatique en les passant en veille bloquée conserve leur historique. D-65 vérifie les conditions amont.

Dans `docs/plan/build.mjs`, la sélection peut proposer une tâche mixte, assimile un prérequis abandonné à une réalisation et transforme un blocage en travail en cours si une branche traîne. Une fiche sans propriétaire devient implicitement exécutable. D-52 corrige ces choix sans perdre le calcul des conflits de fichiers.

## Contexte

Les guides `AGENTS.md` totalisent 952 lignes et 93 535 octets. La racine seule pèse 21 590 octets, le guide backend 41 212 et le frontend 30 733. Le guide du plan en ajoute 20 963. Le volume effectivement chargé dépend du client et du répertoire.

D-53 réunit l’entrée dans une tâche et les contrôles. D-54 raccourcit les guides une fois les protections exécutables et clarifie la responsabilité de chaque rôle. L’auteur ouvre la PR, le relecteur indépendant donne son avis sur le dernier commit et le coordinateur fusionne après approbation et contrôles verts. Les décisions produit, les protections GitHub et chaque tag restent humains.

## Tickets

Le dépôt public autorise les issues et Projects. Aucune issue ni aucun tableau lié n’était visible le 13 décembre. Les décisions et l’historique des fiches closes restent dans Git. D-55 prépare les formulaires et la simulation, D-56 encadre un pilote réversible avec le propriétaire, D-57 automatise les transitions retenues.

La branche par défaut est `main`. [Les mots-clés de fermeture](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue) n’associent pas automatiquement une issue à une PR vers `develop`. Distinguer « Intégré » après fusion et « Livré » après publication finale. Utiliser les [dépendances natives](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-issue-dependencies) et les [automatisations de Projects](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-built-in-automations). Le [jeton du dépôt](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/automating-projects-using-actions) ne permet pas à lui seul d’écrire dans Projects. Le pilote peut fonctionner avec un coordinateur et sans secret supplémentaire.

## Maintenabilité

Un essai des règles typées `no-floating-promises` et `no-misused-promises` au backend remonte deux signaux en `src/i18n/index.ts:32` et `src/index.ts:43`. D-58 vérifie leur traitement. Knip 6.55.0 signale des points d’entrée indirects tels que le worker MCP et le script du service worker. jscpd 5.4.3, seuils de 10 lignes et 80 jetons sur les sources applicatives TypeScript hors génération et tests, trouve un bloc de 21 lignes dans les listes de cocktails et d’ingrédients et aucun clone exact côté serveur. D-59 mesure les nouveaux écarts et exige une relecture avant suppression.

## Parcours

Playwright comporte 18 scénarios distincts en anglais sur Chromium, dont cinq rejoués sur Pixel 7 émulé. Parmi 90 exécutions sur PR du 27 novembre au 7 décembre, 62 ont réussi, 26 ont été annulées et deux ont échoué, une au démarrage et une pendant les parcours. Durée médiane des réussites de 142 s et 95e percentile de 315 s. Plusieurs exécutions peuvent concerner une même PR. D-60 élargit la couverture et D-63 réserve la décision d’exiger ces contrôles au propriétaire.

## Pertinence

Les seuils globaux de 60 % et le contrôle de 80 % des lignes modifiées par paquet ne mesurent pas la valeur des assertions. Sur une copie de `frontend/src/utils/servings.ts`, remplacer `<= 3` par `< 3` fait échouer trois tests. Remplacer `>= 999` par `=== 999` laisse les onze tests verts. Le comportement pour plus de 999 doses réelles mérite une preuve métier. D-61 évalue cette méthode sur un périmètre réduit.

## Sécurité

Les règles actives exigent les jobs Backend, Frontend, les deux images amd64 et Smoke sur les deux branches protégées. Elles n’exigent aucun avis GitHub. Le dépôt impose tout de même la relecture indépendante par agent. CodeQL est exigé sur `main`. Les audits npm complets ont signalé le même avis de faible sévérité sur deux lockfiles, dont celui du backend en production. D-62 complète la surveillance, D-63 traite les éventuelles protections supplémentaires. Les constats de sécurité sensibles restent dans un canal privé.
