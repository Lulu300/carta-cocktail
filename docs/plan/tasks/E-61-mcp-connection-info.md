---
id: E-61
title: "Paramètres : afficher comment se connecter au serveur MCP"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: [F-15, F-16]
touches: [frontend/src/components/admin/McpConnectionSettings.tsx, frontend/src/components/admin/ClaudeCodeCommand.tsx, frontend/src/components/admin/ApiTokenSettings.tsx, frontend/src/pages/admin/SettingsPage.tsx, frontend/src/utils/mcpConnection.ts, frontend/src/i18n/locales/admin/, docs/operations.md]
sources: []
branch: feature/E-61-mcp-connection-info
pr: 319
---

## Contexte

Le serveur MCP (`/api/mcp`, F-15) et les jetons d'API (F-16) se gèrent dans Paramètres, mais rien n'y dit à quelle adresse le serveur répond ni comment brancher un client.

## Problème constaté

L'humain s'est demandé s'il fallait exposer un port dans le fichier compose ou changer la configuration de son reverse proxy. La réponse est non : le MCP passe par le même nginx que le site, à `https://<domaine>/api/mcp`, sur le même port. Mais l'interface ne le dit pas.

## Ce qu'il faut faire

1. Une section « Serveur MCP : connexion » dans Paramètres : adresse du serveur (`window.location.origin` + `/api/mcp`, copiable), une phrase sur l'absence de port à exposer et sur ce qu'un reverse proxy doit transmettre (`/api/`, `Authorization`), la commande Claude Code à copier avec un jeton à remplacer, un lien vers le guide (`docs/operations.md`) pour Claude Desktop et les autres clients.
2. Dans la fenêtre d'un jeton tout juste créé, la même commande avec le jeton déjà rempli.
3. Textes en i18n (en, fr) ; les commandes ne sont pas traduites.
4. `docs/operations.md`, section « Serveur MCP » : ce que Paramètres affiche, et la phrase sur le reverse proxy.

## Critères d'acceptation

- [x] La section affiche l'adresse calculée depuis la page, avec un bouton de copie.
- [x] La phrase sur le port et le reverse proxy est présente (en et fr).
- [x] La commande Claude Code est copiable, avec `<token>` à remplacer.
- [x] Un lien mène au guide pour les autres clients.
- [x] La fenêtre de création d'un jeton propose la commande avec le jeton rempli.
- [x] `docs/operations.md` est à jour.

## Tests à ajouter ou adapter

- `McpConnectionSettings.test.tsx` : adresse, commande, copie, lien, traduction française, axe.
- `ApiTokenSettings.test.tsx` : commande avec le jeton à la création, retirée avec le jeton.
- `mcpConnection.test.ts` : adresse et commande.

## Points d'attention

- L'adresse vient de l'adresse de la page : derrière un reverse proxy, c'est l'adresse publique.
- Le bouton de copie disparaît hors contexte sécurisé (comportement de `CopyButton`) ; les champs restent sélectionnables.

## Journal

- 2026-11-28 : demande de l'humain : Paramètres ne dit nulle part à quelle adresse répond le serveur MCP ni comment le brancher ; il se demandait s'il fallait exposer un port dans le compose ou changer son reverse proxy. Tâche créée.
- 2026-11-28 : faite. `McpConnectionSettings` (entre les jetons d'API et Code Mode) et `ClaudeCodeCommand`, partagé avec le panneau du jeton créé ; `utils/mcpConnection.ts` construit l'adresse et la commande.
- Notes de version : fonctionnalité visible, `breaking: false`, aucune action requise. Paramètres > « Serveur MCP : connexion » montre l'adresse du serveur MCP (même adresse et même port que le site, rien à exposer, un reverse proxy transmet `/api/` et `Authorization`) et la commande Claude Code à copier ; un jeton tout juste créé propose cette commande avec le jeton rempli.
