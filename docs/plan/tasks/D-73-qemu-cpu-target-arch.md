---
id: D-73
title: "Limiter QEMU_CPU à la cible arm64 dans l’image backend"
phase: D
lane: ci
criticite: basse
effort: S
status: todo
owner: agent
depends_on: []
touches: [backend/Dockerfile, scripts/workflow/README.md]
sources: []
branch:
pr:
---

## Contexte

L’étage `prod-deps` de `backend/Dockerfile` installe les dépendances sur la plateforme cible, avec leurs modules natifs. Il fixe `ENV QEMU_CPU=cortex-a53` depuis le commit `60e2d059` (passage à Node 26).

QEMU lit cette variable au démarrage de chaque processus émulé, quelle que soit l’architecture émulée. Deux sens d’émulation existent.

| Machine | Cible | Émulateur | Effet de `cortex-a53` |
| --- | --- | --- | --- |
| amd64 (CI, publication) | arm64 | `qemu-aarch64` | Nécessaire |
| arm64 (Mac Apple Silicon) | amd64 | `qemu-x86_64` | Processeur inconnu, échec |
| Identique à la cible | amd64 ou arm64 | Aucun | Aucun, variable ignorée |

Pour la cible arm64, ce choix doit rester. Le processeur `max` que QEMU émule par défaut possède les instructions de copie FEAT_MOPS. V8 14 (Node 26) les emploie pour `memory.copy` en WebAssembly, le module de schéma de Prisma renvoie alors un JSON corrompu et `prisma generate` échoue avec « Unable to parse JSON ». Le Cortex-A53 (Raspberry Pi 3) n’a pas ces instructions. C’est aussi le plus ancien cœur 64 bits pris en charge, et les contrôles des modules natifs s’exécutent donc dessus.

## Problème constaté

Constat fait le 2026-12-22 pendant la vérification complète de [C-75](C-75-reclassified-preferred-bottle.md), sur un Mac arm64 avec un moteur Docker qui émule amd64 par QEMU. C-75 ne modifie pas ce fichier.

La commande de `verify.mjs --full` suivante échoue à la première instruction `RUN` de `prod-deps` :

```sh
docker buildx build --output=type=cacheonly --platform=linux/amd64 --build-context=releases=./docs/releases ./backend
```

```text
qemu-x86_64: unable to find CPU model 'cortex-a53'
```

Essai minimal sur le même moteur, avec la même image `node:26.13-alpine` et un simple `node -p` :

| Cible | `QEMU_CPU=cortex-a53` | Sans la variable |
| --- | --- | --- |
| amd64 (émulée) | Échec, même message | Réussite |
| arm64 (native) | Réussite | Non essayé |

L’essai minimal n’a pas couvert Rosetta. La CI et la publication ne sont pas touchées, car elles construisent amd64 sans émulation. Seul un poste arm64 qui émule amd64 par QEMU ne peut pas terminer `verify.mjs --full`.

## Ce qu'il faut faire

1. Ne fixer `QEMU_CPU=cortex-a53` que si la cible est arm64. Un `ENV` ne peut pas être conditionnel : comparer un étage de base par architecture choisi avec `TARGETARCH` et une autre forme aussi simple. Garder une seule liste d’étapes pour les deux cibles.
2. Conserver la valeur `cortex-a53` et l’explication sur FEAT_MOPS. Compléter le commentaire avec le second sens d’émulation.
3. Vérifier que l’étage d’exécution n’hérite toujours pas de la variable.
4. Indiquer dans `scripts/workflow/README.md` qu’un poste arm64 doit pouvoir émuler amd64, par Rosetta ou par QEMU.

## Critères d'acceptation

- [ ] Sur un poste arm64 qui émule amd64 par QEMU, l’erreur `unable to find CPU model` n’apparaît plus et le build amd64 du backend réussit.
- [ ] Sur une machine amd64, `prod-deps` pour arm64 est toujours construit avec `cortex-a53` et tous les contrôles des modules natifs réussissent.
- [ ] Les builds sans émulation réussissent et l’image finale ne contient pas `QEMU_CPU`.

## Tests à ajouter ou adapter

- Construire `prod-deps` pour amd64 et arm64 dans les deux sens d’émulation. Conserver les journaux.
- Afficher `QEMU_CPU` dans une étape temporaire pour chaque cible, puis retirer cette étape.
- Contrôler l’environnement de l’image finale avec `docker image inspect`.
- Le job « Docker build (backend arm64 dependencies) » couvre déjà la cible arm64 sous QEMU. Aucun job ne couvre l’autre sens. Évaluer le coût d’un contrôle avant d’en proposer un.

## Points d'attention

- Ne pas retirer ni remplacer `cortex-a53` pour la cible arm64 : la publication échouerait de nouveau.
- Ne pas modifier `.github/workflows/release.yml` ni les images publiées. Son commentaire renvoie à `QEMU_CPU` dans `backend/Dockerfile` et doit rester exact.
- Changer un étage de base invalide le cache des dépendances. Prévoir un premier build plus long.
- Il n’est pas établi que QEMU amd64 mène le build complet à terme une fois la variable retirée. Seul un `node -p` a été essayé.
- Ne pas modifier le moteur Docker partagé pour les essais. Employer un moteur ou un constructeur dédié, avec l’accord du coordinateur.

## Journal

- 2026-12-22 — Préparée pendant C-75, à la demande du coordinateur.
