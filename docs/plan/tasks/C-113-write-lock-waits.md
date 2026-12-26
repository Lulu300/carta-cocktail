---
id: C-113
title: "Décider de l’attente des écritures quand la base est verrouillée"
phase: C
lane: backend
criticite: basse
effort: S
status: blocked
owner: mixed
depends_on: [C-101]
touches: [backend/src/lib/serializedAdapter.ts, backend/src/lib/serializedAdapter.test.ts, backend/src/lib/prisma.ts, backend/src/lib/prisma.test.ts, docs/agents/backend.md]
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
- Une future transaction qui attendrait un fichier, un minuteur ou le réseau rendrait `P2028` accessible.
- Le Journal de [C-76](C-76-menu-composition-conflict.md) note un 500 après 2 s « derrière une longue écriture ». Il ne dit pas comment cette écriture était tenue. À vérifier avant de conclure sur sa portée.

### Deux cas à ne pas confondre sous `P2028`

- **La transaction n’a jamais démarré**, après 2 s d’attente (`maxWait`). C’est le seul cas mesuré ici.
- **La transaction a démarré puis expiré**, après 5 s par défaut (`timeout`), 30 s pour l’import de bouteilles. Prisma emploie le même code avec un autre message. Ce cas n’a pas été mesuré.

## Ce qu'il faut faire

**`P2028`, décidé par le coordinateur.** Garder les délais actuels et l’absence de renvoi automatique. Documenter la limite et tester les conditions mesurées, voir plus bas. Un `maxWait` plus long, pour tout le client ou pour quatre routes, n’est pas retenu.

**`P1008`, décision attendue du propriétaire.**

| Option | Effet | Travail |
| --- | --- | --- |
| Signaler aussitôt l’indisponibilité (503) | Le serveur ne se fige pas. L’admin réessaie quand il le veut | Les écritures hors transaction attendent aujourd’hui : elles sont aussi à changer. Réponse, contrat d’API et traductions à ajouter |
| Attendre jusqu’à 5 s | L’écriture réussit si le verrou est rendu à temps. Les autres utilisateurs sont bloqués aussi | Prendre le verrou d’écriture dès l’ouverture des transactions. Effet à mesurer, y compris sur celles qui ne font que lire |
| Ne rien changer | Mixte : échec immédiat ou attente qui fige le serveur, selon l’écriture. Un échec répond 500 | Documentation seulement |

Aucune option ne renvoie une écriture automatiquement. Compléter `touches` après la décision.

## Critères d'acceptation

- [ ] La réponse du propriétaire sur `P1008` est consignée.
- [ ] Le comportement choisi pour `P1008` est testé, dans une transaction et hors transaction, avec les données enregistrées après l’échec ou l’attente.
- [ ] Les conditions mesurées de `P2028` sont testées, sans changer les délais.
- [ ] `docs/agents/backend.md` et le commentaire de `prisma.ts` disent quand l’attente de 5 s s’applique, et distinguent une transaction jamais démarrée d’une transaction expirée.

## Tests à ajouter ou adapter

**`P1008`.** Un processus séparé tient `BEGIN IMMEDIATE`, et le test vérifie que le verrou est tenu au moment de l’envoi. Couvrir un verrou rendu à temps et un verrou trop long, avec et sans WAL, avec une session et un jeton.

**`P2028`.** Avec une vraie authentification et `gate.ts` :

- transaction déjà ouverte à l’arrivée : l’écriture attend et réussit ;
- transaction ouverte après l’authentification et tenue par un minuteur : 500, rien d’enregistré ni tout de suite ni après la fin, renvoi manuel réussi ;
- transaction qui n’attend que SQLite : l’écriture réussit.

## Points d'attention

Attendre la réponse du propriétaire avant tout code sur `P1008`. Ne pas renvoyer une écriture automatiquement. Garder les délais de `P2028` : 2 s pour démarrer, 5 s pour s’exécuter.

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
