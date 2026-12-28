---
id: C-113
title: "Répondre 503 sans attendre quand un autre programme verrouille la base"
phase: C
lane: backend
criticite: basse
effort: M
status: done
owner: agent
depends_on: [C-101]
touches: [backend/src/index.ts, backend/src/lib/prisma.ts, backend/src/lib/prisma.test.ts, backend/src/lib/serializedAdapter.ts, backend/src/lib/serializedAdapter.test.ts, backend/src/errors.ts, backend/src/middleware/maintenance.ts, backend/src/middleware/errorHandler.ts, backend/src/middleware/errorHandler.test.ts, backend/src/services/apiTokenService.ts, backend/src/services/backupService.ts, backend/src/routes/apiTokens.test.ts, backend/src/routes/writeLocks.test.ts, backend/src/test/databaseLock.ts, backend/src/openapi/document.ts, backend/src/openapi/openapi.test.ts, backend/src/i18n/, frontend/src/queries/queryClient.test.ts, docs/agents/api.md, docs/agents/backend.md, docs/operations.md, docs/plan/tasks/C-121-restore-external-writer.md, docs/plan/tasks/E-130-public-menu-render-storage-denied.md]
sources: ["14-audit.md §BE-12"]
branch: feature/C-113-write-lock-waits
pr: 471
---

## Contexte

Le serveur a une seule connexion SQLite. Une transaction interactive peut attendre deux verrous différents :

- celui du serveur (`serializedAdapter.ts`), qui fait passer les transactions une par une ;
- celui du fichier SQLite, si une autre connexion réserve l’écriture ou si, sans WAL, elle garde une transaction de lecture ouverte au moment du `COMMIT`.

[C-101](C-101-transactional-name-checks.md) a fait passer quatre écritures de plus par une transaction : création et modification des catégories et des unités.

**Périmètre d’exploitation.** Le [guide](../../operations.md) demande de confier la base à un seul processus backend. Le conteneur termine les migrations et le seed avant de lancer le serveur. Les conflits étudiés ici supposent un accès direct concurrent à la base pendant que le serveur tourne. Sans WAL, une simple lecture par un autre programme peut suffire à empêcher la validation d’une écriture. Aucun cas n’a été observé sur une installation, et les mesures ne donnent aucune fréquence.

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

**Restauration en WAL, décidée par le propriétaire le 2026-12-27.** Si un verrou externe empêche le checkpoint, même brièvement, conserver le refus immédiat avant remplacement. Documenter le nouvel essai manuel après libération du verrou. Le 500 observé sur cette restauration reste distinct du 503 des modifications ordinaires.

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

La clé `errors.databaseBusy` désigne la modification de la requête refusée.

| Langue | Message |
| --- | --- |
| FR | La base de données était occupée. Cette modification n’a pas été enregistrée. Réessayez dans un instant. |
| EN | The database was busy. This change was not saved. Try again in a moment. |

Les écrans qui affichent directement l’erreur du serveur reprennent ce texte sans nouvelle clé frontend. Certains parcours conservent une issue incertaine en cas de 503. Le statut seul, notamment celui d’un intermédiaire, ne prouve pas qu’une écriture a échoué.

### Hors périmètre

- Les délais internes, la file du serveur et la réponse à `P2028`.
- Une relance automatique, côté serveur ou interface.
- Les lectures. La décision vise les modifications. Relever ce qui change pour elles, surtout avec `SQLITE_WAL=false`, où un verrou exclusif les bloque aussi.
- Tout changement du mécanisme de restauration, de ses messages ou de sa reprise. Seule la consigne d’exploitation en cas de refus au checkpoint WAL entre dans cette fiche. Le cas sans WAL relève de C-121.

## Critères d'acceptation

- [x] La réponse du propriétaire sur `P1008` est consignée.
- [x] Lorsqu’un verrou externe empêche une modification ordinaire, le serveur répond 503 pendant que le tiers tient encore le verrou, dans les cas testés en transaction, hors transaction et en SQL brut.
- [x] Le corps suit le contrat ci-dessus, en français et en anglais, et OpenAPI le décrit.
- [x] Pendant le verrou, le serveur continue de répondre aux autres requêtes. Les durées avant et après sont au Journal.
- [x] La première utilisation d’un jeton n’attend plus. Une lecture autorisée réussit même si sa date d’usage n’est pas enregistrée.
- [x] La modification refusée par le serveur pour verrou SQLite n’est enregistrée ni tout de suite ni après libération. Elle n’est pas renvoyée automatiquement. Une requête précédente peut déjà avoir réussi.
- [x] La même requête renvoyée volontairement après la libération réussit une seule fois.
- [x] Les autres erreurs gardent leur statut et leur message, `P2028` et un `P2010` sans verrou compris.
- [x] Les conditions mesurées de `P2028` sont testées, sans changer les délais.
- [x] `docs/agents/backend.md`, `docs/agents/api.md` et le commentaire de `prisma.ts` disent quand une écriture attend, et distinguent une transaction jamais démarrée d’une transaction expirée.

## Tests à ajouter ou adapter

**Verrou externe.** Un processus séparé tient `BEGIN IMMEDIATE` sur la base de test. Le test vérifie que le verrou est tenu au moment de l’envoi, puis encore à la réception du 503. Il ne repose donc pas sur une durée. Couvrir :

- une écriture simple, comme un ingrédient ou un type de catégorie, un `upsert` des paramètres du site, une transaction qui lit d’abord, comme une unité ou une catégorie, et le changement de version d’une carte ;
- une session, un jeton à sa première utilisation et un jeton utilisé depuis moins d’une minute, en lecture et en écriture ;
- le mode WAL et `SQLITE_WAL=false`. Dans ce second mode, ajouter un programme qui lit et bloque le `COMMIT` ;
- les deux langues et la forme de la réponse, avec `expectDocumentedResponse()`.

**Disponibilité.** Pendant le verrou, envoyer ensemble une modification et une lecture publique. Les deux répondent avant la libération. Relever à part, avant et après la correction, la durée des réponses et le plus long arrêt de la boucle d’événements, avec un verrou de plus de 5 s.

**Données.** Après le 503, relire par une connexion séparée, tout de suite puis 1 s après la libération. Vérifier la ligne visée, le type de catégorie créé dans la même requête et la version de la carte. Pour une écriture avec photo, vérifier aussi le dossier des photos. Renvoyer ensuite la même requête et trouver une seule écriture.

**Autres erreurs.** Dans `errorHandler.test.ts`, garder les réponses de `P2002`, `P2003`, `P2025`, `P2028` et d’un `P2010` ordinaire. Ajouter une erreur SQLite sans rapport, par exemple une base en lecture seule, qui reste en 500.

**Interface.** Vérifier les réglages par défaut de `createQueryClient()` avec un 503 persistant. Une mutation part une fois et une lecture a droit à deux nouvelles tentatives. Distinguer une recette enregistrée de sa photo refusée dans la requête suivante.

**`P2028`.** Avec une vraie authentification et `gate.ts` :

- transaction déjà ouverte à l’arrivée : l’écriture attend et réussit ;
- transaction ouverte après l’authentification et tenue par un minuteur : 500, rien d’enregistré ni tout de suite ni après la fin, renvoi manuel réussi ;
- transaction qui n’attend que SQLite : l’écriture réussit.

## Points d'attention

Commencer après la fusion de C-101, sur une branche distincte. Ses tests et `gate.ts` servent de point de départ.

Ne pas convertir toutes les erreurs Prisma en 503. `P2010` couvre n’importe quelle erreur de SQL brut et `P2028` vient du serveur lui-même.

Le message porte sur une requête. Vérifier les écritures multiples dans une même route, car un verrou entre deux écritures sans transaction commune laisserait la première en place.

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

### 2026-12-27 · Correction locale après C-101

Base `c64ef279`, correction `1b3e24cb`. Node 26.15.0, Prisma 7.10.1 et better-sqlite3 12.11.1. La publication et la vérification complète restent à faire sur signal du coordinateur.

**Portée.** Trois extensions de code dans `touches` préservent les autres usages de SQLite.

- `index.ts` désactive l’attente SQLite juste avant l’écoute. Le choix du journal, le plancher des sessions et l’enregistrement de version gardent ainsi les 5 s du pilote. Le seed et les clients temporaires ouvrent toujours leur propre connexion avec ce réglage. SQLite peut néanmoins refuser aussitôt la conversion d’une lecture en écriture.
- `backupService.ts` réapplique le réglage de service après reconnexion, y compris au retour à la base précédente. Le réglage est propre à la connexion, pas au fichier.
- `middleware/maintenance.ts` distingue déjà les lectures, dont certains POST, des modifications. Il indique au gestionnaire d’erreurs quand le message sur la modification refusée s’applique. Les sauvegardes, la connexion de l’admin et les lectures gardent leurs erreurs. La santé et la maintenance conservent leurs réponses propres.

**Erreurs constatées.** Sur `BEGIN IMMEDIATE`, une création d’ingrédient, le `upsert` des paramètres et une transaction de catégorie donnent `P1008`. La version de carte en SQL brut donne `P2010`. La cause `meta.driverAdapterError.cause` porte `SocketTimeout` et `SQLITE_BUSY`. Sans WAL, un lecteur peut bloquer le `COMMIT` explicite. L’erreur est alors directement `DriverAdapterError` avec la même cause. L’adaptateur SQLite installé réserve `SocketTimeout` aux variantes de `SQLITE_BUSY`. Une transaction WAL qui a lu avant l’écriture déjà validée d’une autre connexion donne `SQLITE_BUSY_SNAPSHOT` et `P1008`. Une écriture brute en lecture seule donne `P2010` et `SQLITE_READONLY`, toujours 500. La détection ne dépend pas du texte de l’erreur SQLite.

**Atomicité.** Les écritures applicatives multiples examinées passent déjà par une même transaction, y compris les imports, les suppressions en cascade, la synchronisation des bouteilles, les versions de carte et la révocation globale. Le retour arrière de `serializedAdapter.ts` suffit après un refus de validation. Les fichiers neufs d’une photo refusée sont écartés, l’ancienne photo reste intacte. Comme avant, un échec du système de fichiers pendant le nettoyage peut laisser un fichier sans référence. Le message vise la modification demandée. La date d’usage du jeton, indépendante, peut avoir été enregistrée si le tiers prend son verrou après l’authentification. Un échec de cette date ou du rehachage facultatif est journalisé sans refuser la lecture ou la connexion.

**Attente interne.** La barrière de C-101 place la requête avant ou après l’authentification réelle. Si une transaction est ouverte à l’arrivée, la lecture de l’utilisateur attend 2,3 s et la création réussit. Après authentification, un minuteur de 2,7 s dans la transaction concurrente provoque le 500 de démarrage après 2 s, avec une session et un jeton récent. Aucune unité en base, même après la fin et une seconde supplémentaire. Le renvoi volontaire réussit. Une suite de requêtes SQLite sans tour de boucle pendant 2,3 s laisse au contraire la création réussir. Dans une transaction déjà démarrée, une pause de 5,3 s après la création provoque le 500 d’expiration avec retour arrière. Les deux erreurs portent `P2028`. Le délai de 30 s de l’import de bouteilles reste inchangé et n’a pas été provoqué.

**Limites.** Le test de verrou utilise un processus Node distinct. Il confirme l’ouverture de la transaction avant l’envoi et la vérifie encore après la réponse. Une seconde connexion relit les données pendant le verrou puis 1 s après sa libération. Un verrou exclusif sans WAL empêche aussi la lecture publique et l’authentification, désormais sans attendre. Une lecture bloquée garde le 500. Les refus prononcés avant écriture restent prioritaires. La restauration n’entre pas dans le nouveau contrat. La première sonde comparait deux délais sur le même code modifié. La fiche [C-121](C-121-restore-external-writer.md), ajoutée à `touches`, isole le remplacement observé sans WAL.

### 2026-12-27 · Mesures séparées des tests

Chaque ligne compare `c64ef279` à `1b3e24cb` sur macOS. Un processus distinct garde `BEGIN IMMEDIATE` pendant 6 s. Après confirmation du verrou, le même processus Node que l’application lance ensemble `POST /api/ingredients` et `GET /api/public/menus` par HTTP local. Il mesure chaque réponse depuis le départ commun et le plus grand écart entre passages sur la boucle (minuteur de 5 ms, départ et fin compris). Une observation par cas, en ms, sur données synthétiques. Cet écart inclut le travail normal et l’ordonnancement. Il ne donne ni une durée exacte de blocage ni une garantie de latence.

| Journal, authentification | POST avant | GET avant | Écart avant | POST après | GET après | Écart après |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| WAL, session | 500 en 5 313,8 | 5 320,8 | 5 313,5 | 503 en 33,2 | 41,5 | 32,7 |
| WAL, premier usage du jeton | 201 en 6 028,3 | 6 029,5 | 6 028,1 | 503 en 7,1 | 8,3 | 6,9 |
| Sans WAL, session | 500 en 5 362,5 | 5 363,7 | 5 362,2 | 503 en 3,0 | 3,9 | 3,9 |
| Sans WAL, premier usage du jeton | 201 en 6 005,3 | 6 006,3 | 6 005,0 | 503 en 4,0 | 5,1 | 4,9 |

Le GET a toujours répondu 200. Avant, au premier usage du jeton, l’écriture de sa date épuisait d’abord son attente. La création d’ingrédient attendait à son tour et réussissait après libération. Après, les deux requêtes ont répondu pendant le verrou. Le test du client de requêtes par défaut constate une seule tentative de mutation et trois tentatives de lecture pour un 503 persistant. Il utilise des opérations simulées.

Sur une autre base privée, le seed a créé 18 unités et un admin avec un délai de 5 000 ms. Un tiers a retenu le verrou encore 0,9 s pendant le démarrage en WAL. Le serveur a appliqué le plancher de session de 10 en portant la version du jeton à 11 avant l’écoute. La connexion indiquait alors 0 ms. Le test de restauration retrouve aussi 0 ms après la bascule.

### 2026-12-27 · Contrôles locaux

- Types, lint, formatage et compilation des deux paquets réussis. Aucun écart de schéma ni changement des types générés. Chargement public de 139,98 ko gzip pour un budget de 140. Audit de production au seuil élevé réussi, avec une alerte modérée sur `semver` côté backend.
- Backend en série, 3 309 tests réussis dont les 16 de `writeLocks.test.ts`. Six tests de photos ignorés sur volume insensible à la casse. Huit tests de scripts avaient échoué au premier passage, car le chemin du socket de `tsx` dépassait la limite de macOS. Ils ont réussi isolément puis dans la suite complète avec un chemin temporaire plus court dans le même worktree.
- Frontend, 2 772 tests réussis. Couverture en pourcentage, dans l’ordre lignes, branches, fonctions, instructions : backend 99,61 / 96,47 / 99,53 / 99,09, frontend 99,61 / 95,86 / 98,67 / 99,04. Delta backend 18/18 lignes mesurables, frontend sans ligne exécutable modifiée.
- Phase locale uniquement. Les simulations de vérification ne remplacent ni la pile isolée, ni la vérification complète, ni la relecture indépendante. Aucun envoi distant.

### 2026-12-27 · Portée du message après relecture

Le test de `67533b27` crée la recette par HTTP (201), puis un autre processus prend le verrou avant le POST de la photo (503). Une seule exécution de chaque opération. Une seconde connexion retrouve la recette sans photo et le dossier reste vide pendant le verrou et 1 s après libération. L’ancien texte affirmait à tort que rien n’avait été enregistré. Le nouveau vise la modification refusée et emploie le passé, car une lecture WAL périmée peut échouer après libération du verrou.

Une sonde séparée sous jsdom a rejoué le test de création existant avec le 503 anglais simulé par MSW au lieu du 500. Après un clic, elle a vérifié le message affiché, un POST de recette, aucun PUT et un POST de photo. L’éditeur conserve l’identifiant créé. Si l’admin enregistre de nouveau, il renvoie les champs par PUT avant la photo. Cette sonde hors dépôt complète le test SQLite sans navigateur.

L’import de bouteilles conserve la protection d’E-112. Sur un 503 de confirmation, il affiche un résultat incertain, relit le stock et exige un nouvel aperçu. Lors de la reprise d’un conflit de composition, un 503 interrompt la reprise et laisse le geste non confirmé. Aucune modification de ces parcours ni relance automatique ajoutée.

### 2026-12-27 · Restauration sur deux révisions

Les archives Git de `c64ef279` et `54ba85f7` ont été compilées séparément après contrôle de tous les fichiers suivis extraits. Le serveur de chaque version a réglé sa propre connexion. Délai relevé avant et après la réponse de 5 000 ms sur la base et de 0 ms sur C-113. Chaque essai utilise une session, une base, des photos et une sauvegarde synthétiques. Le tiers confirme `BEGIN IMMEDIATE` avant l’envoi et annule sa transaction sans écrire.

- Sans verrou, les deux versions restaurent dans les deux modes. En DELETE sous verrou maintenu au-delà de la réponse, les deux remplacent le fichier et les photos (200). Le tiers voit encore les anciennes données. Ce comportement préexistant relève de C-121. Aucune perte observée.
- En WAL sous verrou maintenu, les deux refusent avant remplacement (500 en 5 285,7 puis 26,8 ms). En cas de refus, même inode, données et photos intactes, session toujours valable. Après fermeture et réouverture, les contrôles d’intégrité réussissent.
- En WAL avec libération 350,9 à 352,4 ms après réception de la trace du checkpoint, la base restaure trois fois (200 en 397,5 / 378,5 / 408,2 ms). C-113 refuse trois fois avant libération (500 en 18,9 / 16,6 / 18,6 ms). Le passage à zéro réduit donc la tolérance aux verrous brefs pendant cette opération. Ces durées HTTP locales ne préjugent ni de la fréquence ni d’une latence garantie.

### 2026-12-27 · Contrôles après relecture et décision attendue

Sur `67533b27`, les deux paquets passent les contrôles de types, lint, format, compilation et couverture. Le backend compte 3 310 réussites, dont les 17 tests de verrou, et six cas ignorés sur ce volume insensible à la casse. Le frontend compte 2 772 réussites. Couvertures et deltas inchangés. Le test de verrou réutilise désormais `setupRestoreTests()` pour la base et les photos. La seconde connexion sert au contrôle indépendant.

**Question au propriétaire.** En cas de verrou bref pendant le checkpoint WAL d’une restauration, faut-il conserver le refus immédiat avant remplacement et documenter le nouvel essai manuel, ou permettre jusqu’à 5 s d’attente pour la restauration seule sans bloquer le serveur ?

**Reprise.** Consigner le choix du propriétaire à réception. Dans le premier cas, documenter le refus et le nouvel essai. Dans le second, isoler la correction de restauration dans une fiche distincte et fixer l’ordre des travaux avec le coordinateur. Le checkpoint et la bascule restent inchangés en attendant. Le risque préexistant sans WAL reste suivi par C-121.

### 2026-12-27 · Décision du propriétaire et reprise

Le propriétaire retient le refus immédiat au checkpoint WAL, sans rétablir les cinq secondes d’attente et sans relance automatique. La condition de reprise est remplie. La fiche revient en relecture sous responsabilité de l’agent.

**Extension autorisée de `touches`.** Le [guide d’exploitation](../../operations.md#sauvegarde-et-restauration-depuis-ladmin) indique comment reconnaître dans le journal du backend ce refus avant remplacement et quand relancer manuellement la restauration. Le seul statut HTTP 500 ne suffit pas à établir l’état des données. Le commentaire de `maintenance.ts` précise que le 503 de base occupée vise la modification demandée, car l’authentification peut déjà avoir enregistré l’usage du jeton. Aucun changement de logique, de contrat ou de message.

### 2026-12-27 · Intégration locale de `e50b41e5`

Le commit de fusion `703e9edc` réunit la tête relue `6a2cb22a` et la base fixe `e50b41e5`. Seul le guide d’exploitation changeait des deux côtés, à des endroits distincts. La section de récupération de C-120, titres et deux scripts Python compris, est identique à celle de la base intégrée.

Sur cette combinaison, les neuf suites backend ciblées comptent 730 réussites, dont les 360 tests de sauvegarde avec les huit cas du guide sous Python 3.15.3, et les 17 cas de verrou. Six tests de coexistence de fichiers sont ignorés sur le volume insensible à la casse. Le lecteur tiers en journal DELETE garde une transaction de lecture ouverte sans écrire. Il suffit à faire échouer le `COMMIT` du serveur. Le test vérifie le 503, le retour arrière et le renvoi volontaire après libération.

Les cinq suites frontend ciblées comptent 112 réussites, dont les huit tests du client de requêtes. La sonde jsdom séparée a été rejouée sur l’éditeur intégré avec un 503 simulé pour la photo. Avant le deuxième clic, elle compte un POST de recette, aucun PUT et un POST de photo.

Les mesures du checkpoint WAL restent celles des archives `c64ef279` et `54ba85f7`. Le code du checkpoint et du remplacement est identique sur la révision intégrée. Le diagnostic d’un refus avant remplacement repose sur le message du journal associé à la tentative. Aucun nouveau relevé de latence comparable n’a été effectué. Le remplacement sans WAL reste suivi séparément dans C-121.

### 2026-12-28 · Contrôles locaux après intégration d’E-114

Sur `b573c74f` (base `ee72bb1c`), les 461 tests de cinq suites backend passent, dont 17 tests de verrou et 360 de sauvegarde avec les huit cas Python du guide C-120. Les huit tests frontend du client de requêtes passent aussi. Les journaux de la nuit étant indisponibles, les sondes complémentaires ont été reconstituées sur une archive de cette tête. Les nouveaux contrôles de types des deux paquets, sondes comprises, se terminent avec le code 0.

**Interface.** Sous jsdom avec API simulée, neuf parcours passent dans chacune des deux langues. Pendant la sauvegarde d’un ingrédient, Échap ouvre une seule question. Après le 503, « Rester » conserve les champs jusqu’au prochain envoi volontaire. Si l’admin choisit « Abandonner » avant la réponse, celle-ci n’efface pas le nouveau brouillon.

- Pour le stock, le résultat reste incertain. L’assistant relit le stock et demande un nouvel aperçu. L’admin doit refaire son choix et confirmer.
- Dans un lot de recettes, reprendre les choix de B après le 503 ne confirme pas B et ne renvoie pas A. Si seule la photo échoue après création, un nouvel enregistrement modifie la recette existante avant de renvoyer la photo.
- Après deux conflits de composition, le premier geste rejoué reçoit 503 et reste **non confirmé**. Le second n’est pas envoyé pendant cette reprise. C’est lui que l’interface indique comme non enregistré. Les deux gestes repartent après un nouvel accord.

**API locale et SQLite.** Les confirmations d’import de stock et de recette, avec session et données synthétiques en français et en anglais, donnent 12 refus. Un écrivain tiers en WAL ou DELETE provoque `P1008`. Un lecteur en DELETE suffit à faire échouer le `COMMIT`. Le 503 traduit sans `Retry-After` et le 200 de la lecture publique arrivent avant la libération. Un processus indépendant en lecture seule retrouve les 14 tables contrôlées intactes sous verrou, après libération et une seconde plus tard. A reste enregistrée quand B est refusée. Un renvoi volontaire obtient 201 avec les effets attendus une seule fois.

Le 503 de base occupée concerne un verrou qui empêche effectivement la modification ordinaire. Dans les quatre témoins avec lecteur WAL, la confirmation réussit au premier essai (201) pendant que le lecteur conserve sa transaction. Ces essais établissent l’ordre des réponses sans nouvelle mesure de latence.

**Restauration WAL.** Dans les deux langues, le journal de la tentative contient exactement `SQLite WAL checkpoint could not complete: the database is busy`. Ce message identifie le refus avant remplacement. Le seul 500 générique traduit ne suffit pas. Sous verrou puis une seconde après libération, la base garde le même inode et les mêmes données contrôlées, les octets de la photo sont identiques et la session reste valable. L’inode ne prouve pas l’égalité de tous les octets de la base. Un renvoi manuel de la même archive obtient 200, restaure la recette et sa photo, invalide l’ancienne session et laisse l’attente SQLite à zéro.

Au premier passage (17/18), le second cas de restauration trouve trois dérivés de `saved.jpg`. Ils proviennent probablement de la génération en arrière-plan après le succès précédent. Leur créateur n’a pas été tracé. Seule la sonde privée a changé. Après le succès, elle attend une passe supplémentaire et vérifie zéro création, zéro échec et les quatre fichiers attendus. Le contrôle du refus reste intact. Les deux langues passent isolément puis ensemble avec les imports (18/18).

Le redémarrage recommandé après restauration et la mesure du verrou bref du 27 n’ont pas été effectués sur cette tête. Le remplacement sans WAL reste suivi dans [C-121](C-121-restore-external-writer.md). La vérification complète, les couvertures et le budget public sont à actualiser sur la tête finale.

**Avant clôture, sur signal du coordinateur**

- [x] Intégrer la nouvelle base et vérifier le prérequis Python des tests de restauration de C-120 sur la révision intégrée.
- [x] Effectuer les contrôles ciblés sur pile isolée et ouvrir la PR.

### 2026-12-28 · Validation ciblée et clôture dans la PR #471

Sur `72a68fa1` contre `96d34a5a` après E-127, la compilation locale avec cartes de sources cachées donne 139 973 octets JavaScript gzip sur 140 000. Le backend et les 41 chemins d’E-114 sont inchangés depuis `b573c74f`. Les sondes du 28 restent attribuées à cette révision.

Les deux passages ciblés sur tête propre, avec trois workers frontend, valident la parité Compose et celle des workflows, 3 326 tests backend, 3 014 tests frontend et les deux passages Smoke. Six cas de coexistence de photos sont ignorés sur le volume insensible à la casse.

- Premier passage, 28 commandes sur 29 et 85 tests Playwright sur 86. Sous Chromium public, le titre de la carte manque à l’échéance de 5 s dans le cas configuré pour refuser `setItem`. Le profil mobile passe. Marge minimale de 159 requêtes sur 600.
- Seconde exécution intégrale à l’identique, 29 commandes sur 29 et 86 tests Playwright sur 86. Marge minimale de 157 sur 600. Ces marges comptent toutes les requêtes de chaque lancement, y compris celles sans réponse. Aucun 429.

**Extension de `touches` autorisée par le coordinateur.** La fiche [E-130](E-130-public-menu-render-storage-denied.md) isole le délai entre la réponse de la carte et son affichage. La trace ne démontre ni sa cause ni un lien avec le verrou SQLite. Aucun délai, test ou code applicatif modifié pour cet incident.

Après la réussite du ciblé et l’ouverture de la PR #471, la fiche passe à `done`. Le rapport de vérification complète, les couvertures et la relecture indépendante du commit final sont à consigner dans la PR avant fusion.
