---
id: C-113
title: "Répondre 503 sans attendre quand un autre programme verrouille la base"
phase: C
lane: backend
criticite: basse
effort: M
status: todo
owner: agent
depends_on: [C-101]
touches: [backend/src/lib/prisma.ts, backend/src/lib/prisma.test.ts, backend/src/lib/serializedAdapter.ts, backend/src/lib/serializedAdapter.test.ts, backend/src/errors.ts, backend/src/middleware/errorHandler.ts, backend/src/middleware/errorHandler.test.ts, backend/src/services/apiTokenService.ts, backend/src/routes/apiTokens.test.ts, backend/src/routes/writeLocks.test.ts, backend/src/test/databaseLock.ts, backend/src/openapi/document.ts, backend/src/openapi/openapi.test.ts, backend/src/i18n/, frontend/src/queries/queryClient.test.ts, docs/agents/api.md, docs/agents/backend.md]
sources: ["14-audit.md §BE-12"]
branch:
pr:
---

## Contexte

Le serveur a une seule connexion SQLite. Une transaction interactive peut attendre deux verrous différents :

- celui du serveur (`serializedAdapter.ts`), qui fait passer les transactions une par une ;
- celui du fichier SQLite, si une autre connexion écrit dans la même base.

[C-101](C-101-transactional-name-checks.md) a fait passer quatre écritures de plus par une transaction : création et modification des catégories et des unités.

**Périmètre d’exploitation.** Le [guide](../../operations.md) demande de confier la base à un seul processus backend. Le conteneur termine les migrations et le seed avant de lancer le serveur. Le verrou du fichier suppose donc un accès direct en écriture pendant que le serveur tourne. Aucun cas n’a été observé sur une installation, et les mesures ne donnent aucune fréquence.

## Problème constaté

### Mesuré

Le 2026-12-26, avec Prisma 7.10.1, `better-sqlite3` 12.11.1, des données synthétiques, une vraie authentification et le mode WAL. « Avant » désigne les routes de `8897327e`.

**Verrou du serveur, `P2028`.** Prisma abandonne une transaction qui n’a pas démarré après 2 s. La réponse est 500 et rien n’est enregistré.

- Reproduit seulement avec une barrière et un minuteur ajouté dans une transaction ouverte après l’authentification des autres requêtes, avec une session ou un jeton API déjà utilisé depuis moins d’une minute.
- Non reproduit quand la transaction est déjà ouverte à l’arrivée de la requête. L’authentification attend alors sans délai, et l’écriture réussit.
- Non reproduit avec une session quand la transaction n’attend que SQLite, même pendant 2,6 s, ni avec un import réel de 2 000 bouteilles, qui dure 0,2 s.
- Existait avant C-101 pour `PUT /api/menu-sections/sections/{id}`, déjà en transaction. C-101 y ajoute ses quatre écritures.

**Verrou du fichier, `P1008`.** Un autre fil du même processus, avec sa propre connexion, garde le verrou 1 s. Mesuré avec une session. Les deux derniers points viennent d’un verrou plus long, tenu par une autre connexion du même fil.

- 500 immédiat, avant comme après, pour une section et pour une catégorie avec un type nouveau.
- 500 immédiat depuis C-101 pour les unités et pour une catégorie avec un type existant ou sans type envoyé. Ces écritures attendaient 1 s et réussissaient.
- Rien n’est enregistré après le 500. Le renvoi manuel, une fois le verrou rendu, réussit.
- L’attente fige le serveur. Avec un verrou tenu plus de 5 s, l’ancien `PUT` d’unité, hors transaction, a bloqué la boucle d’événements 5,3 s avant de répondre 500.
- Avec un jeton à sa première utilisation et le même verrou long, le `PUT` d’unité actuel met encore 5,3 s à répondre 500. L’écriture de la date d’usage du jeton attend, hors transaction.

### Déduit, non mesuré

- **Le comportement actuel est mixte.** Une transaction qui a déjà lu échoue aussitôt. Une écriture simple hors transaction attend encore jusqu’à 5 s et fige le serveur pour tout le monde. D’après le code, c’est le cas des ingrédients, de la modification d’un type de catégorie et de la date d’usage d’un jeton inutilisé depuis plus d’une minute.
- Un `upsert` peut suivre l’une ou l’autre règle. Celui d’un type nouveau échouait aussitôt avant C-101. Les autres, par exemple celui des paramètres du site, restent à mesurer.
- Entre deux processus, SQLite devrait se comporter comme entre deux connexions de fils différents.
- `SQLITE_WAL=false` n’est pas comparé. Un seul relevé existe dans ce mode : `POST` de catégorie avec un type nouveau, verrou tenu jusqu’à l’échec, 500 immédiat avant et après.
- **Les écritures en SQL brut sortent sous un autre code.** D’après le client Prisma installé, toute erreur d’une requête `$executeRaw` devient `P2010`, verrou compris. La cause d’origine reste dans `meta.driverAdapterError`. Le changement de version d’une carte (`compositionVersion.ts`) est dans ce cas. Quand il est la première requête de sa transaction, il devrait aussi attendre 5 s.
- L’adaptateur installé ne produit `P1008` que pour un code `SQLITE_BUSY` ou l’une de ses variantes. L’une d’elles, `SQLITE_BUSY_SNAPSHOT`, touche une transaction dont la lecture date d’avant l’écriture d’un autre programme, même si celui-ci a déjà rendu le verrou.
- Une future transaction qui attendrait un fichier, un minuteur ou le réseau rendrait `P2028` accessible.
- Le Journal de [C-76](C-76-menu-composition-conflict.md) note un 500 après 2 s « derrière une longue écriture ». Il ne dit pas comment cette écriture était tenue. À vérifier avant de conclure sur sa portée.

### Deux cas à ne pas confondre sous `P2028`

- **La transaction n’a jamais démarré**, après 2 s d’attente (`maxWait`). C’est le seul cas mesuré ici.
- **La transaction a démarré puis expiré**, après 5 s par défaut (`timeout`), 30 s pour l’import de bouteilles. Prisma emploie le même code avec un autre message. Ce cas n’a pas été mesuré.

## Décisions validées

**Verrou d’un autre programme, décidé par le propriétaire le 2026-12-26.** Si un autre programme verrouille la base pendant une modification, le serveur répond aussitôt 503. Le message dit que la base est occupée et invite à réessayer à la main. Le serveur ne relance rien et n’attend pas le verrou, car cette attente le fige. La règle vaut aussi pour les écritures hors transaction et pour la date d’usage d’un jeton.

**Attente interne, `P2028`, décidée par le coordinateur.** Les délais restent les mêmes : 2 s pour démarrer, 5 s pour s’exécuter, 30 s pour l’import de bouteilles. Le serveur ne relance rien. La réponse reste 500.

## Ce qu'il faut faire

1. **Supprimer l’attente.** Une écriture du serveur en marche n’attend plus le verrou du fichier, dans une transaction ou non. Le délai de 5 s vient de l’option `timeout` de `better-sqlite3`, posée à l’ouverture de la connexion. Le démarrage, le seed et les clients temporaires de la restauration passent par le même `createPrismaClient`. Vérifier l’effet sur chacun avant de changer une valeur commune.
2. **Reconnaître le verrou, et lui seul.** Une fonction unique identifie `P1008` et le `P2010` dont la cause d’origine est ce même verrou. Relever aussi la forme de l’erreur quand SQLite refuse le `COMMIT`. Toute autre erreur garde sa réponse actuelle.
3. **Répondre 503.** Ajouter une erreur dédiée dans `errors.ts`, que `errorHandler.ts` renvoie avec le message traduit. Garder une ligne dans le journal du serveur.
4. **Ne pas faire échouer une requête pour la date d’usage du jeton.** `recordUse()` ignore déjà un échec d’écriture, il lui reste à ne plus attendre. Une lecture avec un jeton réussit donc sous le verrou, sans date enregistrée. Une modification reçoit le 503 de sa propre écriture. Même principe pour le nouveau hachage du mot de passe à la connexion.
5. **Documenter.** `docs/agents/backend.md`, `docs/agents/api.md` et le commentaire de `prisma.ts` décrivent la règle. Ils distinguent le verrou externe, la transaction jamais démarrée et la transaction expirée.

### Contrat d’API

- Statut 503, corps `{ "error": "<message>" }` au format `ApiError`, sans `details`.
- Pas d’en-tête `Retry-After` : un client pourrait s’en servir pour renvoyer l’écriture tout seul.
- OpenAPI décrit déjà un 503 commun, `RestoreMaintenance`, réservé à la restauration. Le renommer ou l’élargir pour couvrir les deux causes. `/api/health` garde son propre 503.
- Les refus 400, 401, 403, 404 et 409 prononcés avant l’écriture restent prioritaires.

Textes proposés, sous la clé `errors.databaseBusy` :

| Langue | Message |
| --- | --- |
| FR | La base de données est occupée par un autre programme. Rien n’a été enregistré. Réessayez dans un instant. |
| EN | The database is in use by another program. Nothing was saved. Try again in a moment. |

L’interface affiche déjà le message renvoyé par le serveur. Aucune clé n’est à ajouter côté frontend.

### Hors périmètre

- Les délais internes, la file du serveur et la réponse à `P2028`.
- Une relance automatique, côté serveur ou interface.
- Les lectures. La décision vise les modifications. Relever ce qui change pour elles, surtout avec `SQLITE_WAL=false`, où un verrou exclusif les bloque aussi.
- La restauration d’une sauvegarde, qui a ses propres messages et sa reprise. Relever son comportement sous le verrou. Si elle demande une correction, ouvrir une fiche.

## Critères d'acceptation

- [x] La réponse du propriétaire sur `P1008` est consignée.
- [ ] Sous un verrou externe, toute modification testée répond 503 alors que le verrou est encore tenu, dans une transaction, hors transaction et en SQL brut.
- [ ] Le corps suit le contrat ci-dessus, en français et en anglais, et OpenAPI le décrit.
- [ ] Pendant le verrou, le serveur continue de répondre aux autres requêtes. Les durées avant et après sont au Journal.
- [ ] La première utilisation d’un jeton n’attend plus. Une lecture autorisée réussit même si sa date d’usage n’est pas enregistrée.
- [ ] Après un 503, rien n’est enregistré, ni tout de suite ni après la libération du verrou. Aucune écriture n’est relancée.
- [ ] La même requête renvoyée volontairement après la libération réussit une seule fois.
- [ ] Les autres erreurs gardent leur statut et leur message, `P2028` et un `P2010` sans verrou compris.
- [ ] Les conditions mesurées de `P2028` sont testées, sans changer les délais.
- [ ] `docs/agents/backend.md`, `docs/agents/api.md` et le commentaire de `prisma.ts` disent quand une écriture attend, et distinguent une transaction jamais démarrée d’une transaction expirée.

## Tests à ajouter ou adapter

**Verrou externe.** Un processus séparé tient `BEGIN IMMEDIATE` sur la base de test. Le test vérifie que le verrou est tenu au moment de l’envoi, puis encore à la réception du 503. Il ne repose donc pas sur une durée. Couvrir :

- une écriture simple, comme un ingrédient ou un type de catégorie, un `upsert` des paramètres du site, une transaction qui lit d’abord, comme une unité ou une catégorie, et le changement de version d’une carte ;
- une session, un jeton à sa première utilisation et un jeton utilisé depuis moins d’une minute, en lecture et en écriture ;
- le mode WAL et `SQLITE_WAL=false`. Dans ce second mode, ajouter un programme qui lit et bloque le `COMMIT` ;
- les deux langues et la forme de la réponse, avec `expectDocumentedResponse()`.

**Disponibilité.** Pendant le verrou, envoyer ensemble une modification et une lecture publique. Les deux répondent avant la libération. Relever à part, avant et après la correction, la durée des réponses et le plus long arrêt de la boucle d’événements, avec un verrou de plus de 5 s.

**Données.** Après le 503, relire par une connexion séparée, tout de suite puis 1 s après la libération. Vérifier la ligne visée, le type de catégorie créé dans la même requête et la version de la carte. Pour une écriture avec photo, vérifier aussi le dossier des photos. Renvoyer ensuite la même requête et trouver une seule écriture.

**Autres erreurs.** Dans `errorHandler.test.ts`, garder les réponses de `P2002`, `P2003`, `P2025`, `P2028` et d’un `P2010` ordinaire. Ajouter une erreur SQLite sans rapport, par exemple une base en lecture seule, qui reste en 500.

**Interface.** Avec `createQueryClient()`, une modification refusée en 503 ne part qu’une fois. Les lectures gardent leurs deux nouvelles tentatives.

**`P2028`.** Avec une vraie authentification et `gate.ts` :

- transaction déjà ouverte à l’arrivée : l’écriture attend et réussit ;
- transaction ouverte après l’authentification et tenue par un minuteur : 500, rien d’enregistré ni tout de suite ni après la fin, renvoi manuel réussi ;
- transaction qui n’attend que SQLite : l’écriture réussit.

## Points d'attention

Commencer après la fusion de C-101, sur une branche distincte. Ses tests et `gate.ts` servent de point de départ.

Ne pas convertir toutes les erreurs Prisma en 503. `P2010` couvre n’importe quelle erreur de SQL brut et `P2028` vient du serveur lui-même.

Le message affirme que rien n’a été enregistré. Chercher les routes qui font plusieurs écritures sans transaction commune : un verrou pris entre deux écritures y laisserait la première.

Sans attente, un verrou externe très bref donne aussi un 503. C’est l’effet accepté de la décision.

Au démarrage, `configureSqlite()` change le mode du journal et peut rencontrer un verrou. Le serveur ne sert encore personne : ne pas rendre ce démarrage plus fragile.

`backend/src/i18n/` est aussi dans C-102 et C-105. Ne pas mener ces fiches en même temps.

## Journal

### 2026-12-26 · Découverte pendant C-101

Constat séparé de C-101 à la demande du coordinateur. Aucun code écrit.

### 2026-12-26 · Options soumises au propriétaire

Le coordinateur a soumis deux options pour le verrou externe (`P1008`) :

1. signaler immédiatement l’indisponibilité (503) et laisser l’admin réessayer volontairement, sans figer le serveur ;
2. attendre jusqu’à 5 s, en bloquant aussi les autres utilisateurs.

Choisir la première partout demanderait également du travail, car des écritures hors transaction attendent aujourd’hui. **Réponse non reçue à ce jour.**

Pour `P2028`, le coordinateur a tranché : délais actuels conservés, aucun renvoi automatique, limite à documenter et à tester ici.

**Reprise.** Quand la réponse du propriétaire est consignée et que C-101 est intégrée.

### 2026-12-26 · Réponse du propriétaire

Le propriétaire a retenu la première option : 503 immédiat, message clair, nouvel essai à la main. Aucune relance automatique ni attente qui fige le serveur. La règle couvre les écritures hors transaction et la date d’usage du jeton. La décision sur `P2028` ne change pas.

La condition de reprise sur la réponse est remplie. La fiche passe à `todo` et `agent`. Elle attend encore la fusion de C-101, sa dépendance.

- **Fiche.** Titre, périmètre, critères et tests suivent la décision. L’effort passe de S à M, car le contrat, les traductions et les écritures hors transaction s’ajoutent. Les mesures et leurs limites sont conservées.
- **Lu dans le code, non mesuré.** Une écriture en SQL brut refusée par le verrou devrait sortir en `P2010`. Traiter `P1008` seul la manquerait.
- **Interprétation à confirmer en relecture.** Pour la date d’usage du jeton, la fiche supprime l’attente sans faire échouer une lecture autorisée. Le code actuel ignore déjà cet échec.

Aucun code écrit.
