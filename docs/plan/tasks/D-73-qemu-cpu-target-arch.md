---
id: D-73
title: "Limiter QEMU_CPU à la cible arm64 dans l’image backend"
phase: D
lane: ci
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: []
touches: [backend/Dockerfile, scripts/workflow/README.md]
sources: []
branch: chore/D-73-qemu-cpu-target-arch
pr:
---

## Contexte

L’étage `prod-deps` de `backend/Dockerfile` installe les dépendances sur la plateforme cible, avec leurs modules natifs. Il fixe `ENV QEMU_CPU=cortex-a53` depuis le commit `60e2d059` (passage à Node 26).

QEMU lit cette variable au démarrage de chaque processus émulé, quelle que soit l’architecture émulée. Deux sens d’émulation existent.

| Machine | Cible | Émulateur | Effet de `cortex-a53` |
| --- | --- | --- | --- |
| amd64 (CI, publication) | arm64 | `qemu-aarch64` | Évite le modèle `max`, qui a causé des échecs |
| arm64 (Mac Apple Silicon) | amd64 | `qemu-x86_64` | Processeur inconnu, échec |
| Identique à la cible | amd64 ou arm64 | Aucun | Aucun, variable ignorée |

Pour la cible arm64, le projet garde ce choix. [D-47](D-47-dependabot-ignored-majors.md) a relevé que le processeur `max`, que QEMU 9.2.2 et 10.2.3 émulent par défaut, annonce les instructions de copie FEAT_MOPS. V8 14 (Node 26) les emploie pour `memory.copy` en WebAssembly, le module de schéma de Prisma renvoie alors un JSON corrompu et `prisma generate` échoue avec « Unable to parse JSON ». D-47 a aussi relevé que les modèles nommés essayés, de `cortex-a53` à `neoverse-n2`, fonctionnaient. `cortex-a53` n’est donc pas le seul modèle possible. Le projet le retient parce que le Cortex-A53 (Raspberry Pi 3) n’a pas ces instructions et que c’est le plus ancien cœur 64 bits pris en charge : les contrôles des modules natifs s’exécutent ainsi dessus.

## Problème constaté

Constat fait le 2026-12-22 sur un Mac arm64, pendant la vérification complète de [C-75](C-75-reclassified-preferred-bottle.md). C-75 ne modifie pas `backend/Dockerfile`. Les trois sources ci-dessous n’ont pas la même portée.

**Ce que montre la sonde minimale**, une instruction `RUN node -p` :

| Cible | `QEMU_CPU=cortex-a53` | Sans la variable |
| --- | --- | --- |
| amd64 | Échec, `qemu-x86_64: unable to find CPU model 'cortex-a53'` | Réussite |
| arm64 | Réussite | Non essayé |

La sonde ne couvre pas Rosetta.

**Ce qu’indiquait le rapport de l’auteur de C-75** (brouillon de cette fiche et [PR #382](https://github.com/Lulu300/carta-cocktail/pull/382)) :

- La sonde a tourné sur le même moteur que la vérification, qui émulait amd64 par QEMU, avec l’image `node:26.13-alpine`.
- La commande ci-dessous, lancée par `verify.mjs --full`, a échoué avec le même message, à la première instruction `RUN` de `prod-deps`.
- Sur le même moteur temporaire passé à Rosetta, `verify --full` a ensuite réussi ses 39 commandes sur 39. Le cache du build amd64, préparé juste avant, a été réutilisé.

```sh
docker buildx build --output=type=cacheonly --platform=linux/amd64 --build-context=releases=./docs/releases ./backend
```

Ce résultat avec Rosetta vaut pour ce moteur et cet essai, pas pour tous les moteurs arm64.

**Ce qu’on déduit du Dockerfile :** `ENV QEMU_CPU` précède tous les `RUN` de `prod-deps`, donc chaque processus émulé par QEMU dans cet étage lit la variable. L’étage `build` s’exécute sur la plateforme de la machine et ne la définit pas. La CI et la publication construisent amd64 sans émulation et ne sont donc pas concernées. Le problème constaté se limite à l’émulation d’amd64 par QEMU.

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

Pour la sonde, arrêter une copie temporaire du Dockerfile juste après le `FROM` de `prod-deps` et y ajouter ce contrôle. Construire sans cache, puis reprendre le fichier intact pour les builds réels. `undefined` distingue une variable absente d’une chaîne vide.

```dockerfile
ARG BUILDARCH
ARG TARGETARCH
RUN node -e 'const { BUILDARCH, TARGETARCH, QEMU_CPU } = process.env; \
    console.log({ BUILDARCH, TARGETARCH, arch: process.arch, QEMU_CPU }); \
    const assert = require("node:assert/strict"); \
    assert.equal(process.arch, { amd64: "x64", arm64: "arm64" }[TARGETARCH]); \
    assert.equal(QEMU_CPU, TARGETARCH === "arm64" ? "cortex-a53" : undefined)'
```

## Points d'attention

- Garder `cortex-a53` pour la cible arm64, plus ancien cœur pris en charge. Le modèle `max` a causé les échecs relevés par D-47. D’autres modèles nommés essayés fonctionnaient, mais en changer n’entre pas dans cette tâche.
- Ne pas modifier `.github/workflows/release.yml` ni les images publiées. Son commentaire renvoie à `QEMU_CPU` dans `backend/Dockerfile` et doit rester exact.
- Changer un étage de base invalide le cache des dépendances. Prévoir un premier build plus long.
- Il n’est pas établi que QEMU amd64 mène le build complet à terme une fois la variable retirée. Seul un `node -p` a été essayé.
- Ne pas modifier le moteur Docker partagé pour les essais. Employer un moteur ou un constructeur dédié, avec l’accord du coordinateur.

## Journal

- 2026-12-22 — Préparée pendant C-75, à la demande du coordinateur.
- 2026-12-23 — Sources séparées (sonde, rapport de C-75, Dockerfile) et résultat avec Rosetta de la PR #382 ajouté, après la relecture intermédiaire de la PR #392.
- 2026-12-27 — Deux bases sélectionnées par `TARGETARCH` gardent une seule suite d’étapes `prod-deps`. Un `export` dans un `RUN` arriverait après le lancement du shell émulé et ne persisterait pas au `RUN` suivant. Seule la base arm64 définit `QEMU_CPU`. L’étage final repart de Node.
- 2026-12-27 — Sonde préparée, mesures en attente. Sur le moteur privé arm64, identifier l’émulateur utilisé pour amd64. Une réussite sous Rosetta ne valide pas QEMU. La CI amd64 couvre le sens inverse. Pour un contrôle CI sur runner arm64, la sonde ne lance que Node après chargement de la base. Un build complet à froid ajoute notamment `npm ci`, Prisma et les contrôles natifs sous émulation. Chronométrer les deux avant de proposer un job.
