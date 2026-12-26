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
- celui du fichier SQLite, si un autre processus écrit dans la même base.

[C-101](C-101-transactional-name-checks.md) a fait passer quatre écritures de plus par une transaction : création et modification des catégories et des unités.

## Problème constaté

Mesures du 2026-12-26, Prisma 7.10.1, `better-sqlite3` 12.11.1, données synthétiques, vraie authentification.

**Verrou du serveur, `P2028`.** Prisma abandonne une transaction qui n’a pas commencé après 2 s. La réponse est 500 et rien n’est enregistré.

- Reproduit seulement avec une barrière et un minuteur ajouté dans une transaction ouverte après l’authentification des autres requêtes.
- Non reproduit quand la transaction est déjà ouverte à l’arrivée de la requête. L’authentification attend alors sans délai, et l’écriture réussit.
- Non reproduit quand la transaction n’attend que SQLite, même pendant 2,6 s, ni avec un import réel de 2 000 bouteilles, qui dure 0,2 s.
- Existait avant C-101 pour les routes déjà en transaction. Vérifié sur `PUT /api/menu-sections/sections/{id}` avec les routes de `8897327e`. C-101 y ajoute ses quatre écritures.

**Verrou d’un autre processus, `P1008`.** L’attente de 5 s de `better-sqlite3` ne s’applique pas à une transaction qui a déjà lu. SQLite refuse aussitôt l’écriture et la réponse est 500.

- Reproduit avec un autre fil qui garde le verrou 1 s. Existait avant C-101 pour une section et pour une catégorie avec un type nouveau.
- Nouveau depuis C-101 pour une catégorie avec un type existant ou sans type envoyé, et pour les unités. Ces écritures attendaient 1 s et réussissaient.
- L’attente a un coût : elle est synchrone. Sur l’ancien `PUT` d’unité, tout le serveur est resté figé 5,3 s avant de répondre 500.

**Hypothèses, non mesurées.**

- Une future transaction qui attendrait un fichier, un minuteur ou le réseau rendrait `P2028` accessible.
- Un `db:seed` ou un outil SQLite lancé pendant que le serveur tourne pourrait provoquer `P1008`. Aucun cas n’a été observé sur une installation.
- Le Journal de [C-76](C-76-menu-composition-conflict.md) note un 500 après 2 s « derrière une longue écriture ». Il ne dit pas comment cette écriture était tenue. À vérifier avant de conclure sur sa portée.

## Ce qu'il faut faire

**Décision attendue.** Choisir pour chaque verrou, séparément. Aucune option n’est retenue ici.

| Option | Verrou | Effet | Coût |
| --- | --- | --- | --- |
| Ne rien changer | Les deux | Échec sans écriture, à renvoyer à la main | Message 500 peu clair |
| Test qui refuse une transaction rendant la main | Serveur | Garde `P2028` inaccessible | Test à entretenir |
| `maxWait` plus long pour tout le client | Serveur | Attente plus longue avant l’échec | Change toutes les transactions |
| Prendre le verrou d’écriture dès l’ouverture | Autre processus | Rend l’attente de 5 s aux transactions | Fige le serveur pendant l’attente. Effet déduit, à mesurer |
| Réponse dédiée, par exemple 503 | Les deux | Message clair pour l’admin | Contrat d’API et traductions à modifier |

Un `maxWait` réservé aux quatre routes de C-101 les traiterait autrement que les autres écritures. `P2028` couvre aussi une transaction expirée ou fermée : une réponse dédiée doit reconnaître le cas « jamais commencée ». Aucune option ne renvoie une écriture automatiquement.

## Critères d'acceptation

- [ ] La décision est consignée pour chacun des deux verrous.
- [ ] Le comportement choisi est testé, avec les données enregistrées après l’échec ou l’attente.
- [ ] `docs/agents/backend.md` et le commentaire de `prisma.ts` disent quand l’attente de 5 s s’applique.

## Tests à ajouter ou adapter

Pour le verrou du fichier, un fil ou un processus séparé doit tenir `BEGIN IMMEDIATE`, et le test doit vérifier que le verrou est tenu au moment de l’envoi. Pour celui du serveur, utiliser `gate.ts` avec une vraie authentification.

## Points d'attention

Décision requise avant tout code. Ne pas renvoyer une écriture automatiquement. Ne pas changer le délai de 5 s d’une transaction en cours en même temps que celui de l’attente.

## Journal

### 2026-12-26 · Découverte pendant C-101

Constat séparé de C-101 à la demande du coordinateur. Aucun code écrit.

**Question à poser au propriétaire.** Quand un autre programme écrit dans la base, l’admin doit-il recevoir tout de suite un échec à renvoyer, ou le serveur peut-il se figer jusqu’à 5 s pour laisser passer l’écriture ?

**Reprise.** Quand la réponse est consignée et que C-101 est intégrée. Le choix pour `P2028` est technique et peut être fait par le coordinateur.
