---
id: D-58
title: "Contrôler les promesses du backend et les variables inutilisées"
phase: D
lane: backend
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: [D-54]
touches: [backend/eslint.config.js, backend/tsconfig.json, backend/src/i18n/index.ts, backend/src/index.ts, backend/src/test/serverDoubles.ts]
sources: ["10-workflow.md §Maintenabilité"]
branch: feature/D-58-backend-promise-lint
pr: https://github.com/Lulu300/carta-cocktail/pull/393
---

## Contexte

Le frontend dispose déjà d’un lint typé portant sur les promesses. Un essai ciblé du même contrôle au backend a soulevé deux cas.

## Problème constaté

Le démarrage i18n et l’arrêt de Prisma peuvent laisser un rejet à un gestionnaire global. Les options TypeScript de détection des variables inutilisées passent déjà localement.

## Ce qu'il faut faire

1. Appliquer `no-floating-promises` et `no-misused-promises` aux sources couvertes par le projet TypeScript backend. Activer les contrôles de variables et paramètres inutilisés après vérification des scripts.
2. Vérifier le contrat réel de l’initialisation i18n et la terminaison du processus si la déconnexion échoue. Gérer explicitement chaque issue pertinente.

## Critères d'acceptation

- [x] Les deux règles détectent un oubli volontaire sur un exemple isolé. Le code existant passe sans désactivation globale.
- [x] Le démarrage normal et l’arrêt propre ou en erreur ont un résultat observable et borné. Les fichiers générés restent exclus.

## Tests à ajouter ou adapter

Tester le chemin de rejet pertinent avec une dépendance simulée et vérifier le code de sortie. Comparer les temps du lint et relancer compilation, tests et smoke.

## Points d'attention

Éviter les corrections purement syntaxiques qui masquent une erreur. Si l’un des changements implique une refonte du démarrage, ouvrir une tâche séparée.

## Journal

- 2026-12-13 · Fiche créée à partir de la revue du workflow.
- 2026-12-23 · Contrat de i18next 27.2.10. Avec les messages embarqués, `init()` est synchrone et l’instance est prête à son retour. Trois issues sont à distinguer.
  - Une exception synchrone sort de `init()` et fait échouer l’import. Vérifié sur la bibliothèque avec un détecteur de langue simulé.
  - Une erreur de chargement n’arrive qu’au rappel et la promesse se résout quand même. Vérifié avec un backend simulé, l’application n’en utilise aucun. Le rappel relance l’erreur.
  - Une promesse rejetée ne vient que d’une doublure. Elle montre que le serveur attend `i18nReady` avant d’écouter et ne reproduit aucune panne de la version actuelle. Un futur chargeur asynchrone demanderait sa propre gestion des erreurs.
- 2026-12-23 · Contrat de Prisma 7.10.1, vérifié avec le client réel sur une base jetable. Une erreur levée par la fermeture de SQLite rejette `$disconnect()`. Un second appel se résout. Une transaction ouverte est annulée et ne bloque pas la fermeture.
- 2026-12-23 · Défaut confirmé avec l’ancien `src/index.ts` et une déconnexion simulée. Un rejet était seulement journalisé, puis le serveur sortait avec 0. Une déconnexion sans fin donnait aussi 0, car le minuteur de 10 s ne retenait pas le processus (`unref`). Le serveur écrit maintenant la cause et sort avec 1. L’arrêt propre sort toujours avec 0.
- 2026-12-23 · Limite de la borne. Le minuteur de 10 s suppose que la boucle d’événements avance, un appel SQLite synchrone bloqué le retarde. Les fichiers Compose ne fixent pas `stop_grace_period`, dont la valeur par défaut est aussi de 10 s et commence avant le minuteur. Docker peut donc envoyer `SIGKILL` avant la sortie avec 1. C’est une déduction, aucun essai ne l’a reproduite. Le délai et Compose restent inchangés pour laisser le même temps aux requêtes en cours.
- 2026-12-23 · Ajout de `backend/src/test/serverDoubles.ts` au périmètre. Cette doublure est préchargée dans le seul processus enfant de `index.test.ts`, lancé directement par Node comme depuis C-82. Le test vérifie que le minuteur demandé vaut 10 s, puis le réduit à 200 ms. Il n’attend donc jamais 10 s réelles.
- 2026-12-23 · `src/eslintConfig.test.ts` applique la configuration réelle à des exemples en mémoire et vérifie que `src/generated` et `dist` restent exclus. Les options TypeScript ont été contrôlées à la main sur un exemple hors dépôt. Un test exigerait l’API JavaScript de TypeScript, que F-07 pourrait remettre en cause.
- 2026-12-23 · Lint du backend mesuré quatre fois en alternance, Node 26.15.0, macOS arm64, charge de 13 à 15. Sans les règles typées, 1,21 à 1,31 s et environ 0,5 Go. Avec elles, 3,95 à 4,42 s et 1,25 Go.
- 2026-12-23 · Première phase légère terminée dans la [PR #393](https://github.com/Lulu300/carta-cocktail/pull/393). Avis intermédiaire favorable sur `291cefbc9d04ee4c0df6f405455273302f290472`, rendu caduc par les commits suivants.
- 2026-12-23 · Après chaque test, `index.test.ts` arrête les serveurs qu’il a lancés et attend leur fermeture, 10 s au plus, avant de supprimer la base. Avec une expiration forcée à 300 ms, les sept tests échouent et ne laissent ni serveur ni dossier `carta-server-*`.
- 2026-12-23 · Un nouveau test envoie `SIGINT` pendant l’arrêt lancé par `SIGTERM`. La doublure retient la déconnexion jusqu’à l’arrivée du second signal. Le serveur l’ignore, ferme la base une seule fois et sort avec 0. Sans la garde `shuttingDown`, le test échoue.
- 2026-12-23 · Second avis intermédiaire favorable sur `64294868d0676820e0ba99e0d594aea99f36ef2b`, rendu caduc par les commits suivants. Sa suggestion est appliquée. Le nettoyage retient le dossier de la base avant d’attendre les serveurs. Un témoin exécute le vrai texte de `afterEach` avec une suppression simulée et une fermeture tardive. L’ancienne version visait le dossier du test suivant, la nouvelle vise le sien. Ce témoin reste hors dépôt et ne remplace pas un vrai dépassement du délai de 10 s. L’essai à 300 ms ne couvrait qu’une interruption au démarrage.
- 2026-12-23 · `develop` (`d711ae1e5ec210804c111749e358bfd2bd1351f2`) intégré par fusion (`95101073`), sans conflit. `verify.mjs D-58 --targeted` réussit sur `3f5323c753fd056d91f83ff30f0b4b08228315e5`, Node 26.15.0, avec 2 415 tests backend, 343 tests de scripts sans aucun ignoré, le smoke et 43 parcours Playwright, sans réponse 429.
- 2026-12-23 · Témoins non rejoués après la fusion : l’échec des nouveaux tests avec l’ancien `src/index.ts`, l’échec sans la garde `shuttingDown`, l’expiration à 300 ms, le rejet de Prisma sur base jetable, l’exemple des options TypeScript et la mesure du lint. Ils datent d’arbres modifiés avant commit.
- 2026-12-23 · Critères cochés, fiche terminée. Le bilan de `--full` et le contrôle du serveur compilé sur ce commit sont consignés dans la PR.
