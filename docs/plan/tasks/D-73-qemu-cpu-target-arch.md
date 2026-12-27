---
id: D-73
title: "Limiter QEMU_CPU à la cible arm64 dans l’image backend"
phase: D
lane: ci
criticite: basse
effort: S
status: done
owner: agent
depends_on: []
touches: [backend/Dockerfile, scripts/workflow/README.md]
sources: []
branch: chore/D-73-qemu-cpu-target-arch
pr: "#450"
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

**Dans le Dockerfile avant correction**, `ENV QEMU_CPU` précède tous les `RUN` de `prod-deps`, donc chaque processus émulé par QEMU dans cet étage lit la variable. L’étage `build` s’exécute sur la plateforme de la machine et ne la définit pas. La CI et la publication construisent amd64 sans émulation et ne sont donc pas concernées. Le problème constaté se limite à l’émulation d’amd64 par QEMU.

## Ce qu'il faut faire

1. Ne fixer `QEMU_CPU=cortex-a53` que si la cible est arm64. Un `ENV` ne peut pas être conditionnel : comparer un étage de base par architecture choisi avec `TARGETARCH` et une autre forme aussi simple. Garder une seule liste d’étapes pour les deux cibles.
2. Conserver la valeur `cortex-a53` et l’explication sur FEAT_MOPS. Compléter le commentaire avec le second sens d’émulation.
3. Vérifier que l’étage d’exécution n’hérite toujours pas de la variable.
4. Indiquer dans `scripts/workflow/README.md` qu’un poste arm64 doit pouvoir émuler amd64, par Rosetta ou par QEMU.

## Critères d'acceptation

- [x] Sur un poste arm64 qui émule amd64 par QEMU, l’erreur `unable to find CPU model` n’apparaît plus et le build amd64 du backend réussit.
- [x] Sur une machine amd64, `prod-deps` pour arm64 est toujours construit avec `cortex-a53` et tous les contrôles des modules natifs réussissent.
- [x] Les builds sans émulation réussissent et l’image finale ne contient pas `QEMU_CPU`.

## Tests à ajouter ou adapter

- Construire `prod-deps` pour amd64 et arm64 dans les deux sens d’émulation. Conserver les journaux.
- Afficher `QEMU_CPU` dans une étape temporaire pour chaque cible, puis retirer cette étape.
- Contrôler l’environnement de l’image finale avec `docker image inspect`.
- Le job « Docker build (backend arm64 dependencies) » couvre déjà la cible arm64 sous QEMU. Aucun job ne couvre l’autre sens. Évaluer le coût d’un contrôle avant d’en proposer un.

Pour la sonde, arrêter une copie temporaire du Dockerfile juste après le `FROM` de `prod-deps` et y ajouter ce contrôle. Construire avec `--no-cache`, puis reprendre le fichier intact pour les builds réels. `undefined` distingue une variable absente d’une chaîne vide. Comparer `BUILDARCH` au worker attendu et identifier son interpréteur séparément. La sortie de Node seule ne distingue pas QEMU de Rosetta.

```dockerfile
ARG BUILDARCH
ARG TARGETARCH
RUN node -e 'const { BUILDARCH, TARGETARCH, QEMU_CPU } = process.env; \
    console.log({ BUILDARCH, TARGETARCH, arch: process.arch, version: process.version, QEMU_CPU }); \
    const assert = require("node:assert/strict"); \
    assert.equal(process.arch, { amd64: "x64", arm64: "arm64" }[TARGETARCH]); \
    assert.equal(QEMU_CPU, TARGETARCH === "arm64" ? "cortex-a53" : undefined)'
```

## Points d'attention

- Garder `cortex-a53` pour la cible arm64, plus ancien cœur pris en charge. Le modèle `max` a causé les échecs relevés par D-47. D’autres modèles nommés essayés fonctionnaient, mais en changer n’entre pas dans cette tâche.
- Ne pas modifier `.github/workflows/release.yml` ni les images publiées. Son commentaire renvoie à `QEMU_CPU` dans `backend/Dockerfile` et doit rester exact.
- Le changement de base peut invalider des couches de dépendances. Prévoir un premier build plus long.
- La sélection de la base couvre les deux cibles publiées. Pour toute autre architecture, prévoir un alias avant le build, sinon BuildKit pourrait chercher une image externe `deps-<architecture>`.
- Ne pas modifier le moteur Docker partagé pour les essais. Employer un moteur ou un constructeur dédié, avec l’accord du coordinateur.

## Journal

- 2026-12-22 — Préparée pendant C-75, à la demande du coordinateur.
- 2026-12-23 — Sources séparées (sonde, rapport de C-75, Dockerfile) et résultat avec Rosetta de la PR #382 ajouté, après la relecture intermédiaire de la PR #392.
- 2026-12-27 — Deux bases sélectionnées par `TARGETARCH` gardent une seule suite d’étapes `prod-deps`. Un `export` dans un `RUN` arriverait après le lancement du shell émulé et ne persisterait pas au `RUN` suivant. Seule la base arm64 définit `QEMU_CPU`. L’étage final repart de Node.
- 2026-12-27 — Sonde préparée, mesures en attente. Sur le moteur privé arm64, identifier l’émulateur utilisé pour amd64. Une réussite sous Rosetta ne valide pas QEMU. La CI amd64 couvre le sens inverse. Pour un contrôle CI sur runner arm64, la sonde ne lance que Node après chargement de la base. Un build complet à froid ajoute notamment `npm ci`, Prisma et les contrôles natifs sous émulation. Chronométrer les deux avant de proposer un job.

### 2026-12-27 — Essais sur worker arm64 dédié

Le worker Debian 13.8 arm64 utilise Docker 29.10.2, Buildx 0.39.1, BuildKit 0.35.2 et QEMU 10.0.13, avec Rosetta désactivé. L’unique gestionnaire ELF x86_64 et une trace préalable de Node sur ce worker identifient `qemu-x86_64`. Toutes les comparaisons utilisent Node 26.13.1 et le même index `node:26.13-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5`, qui contient un seul manifeste Linux par cible.

**Témoin amd64 sur `b26bffa49a0655866a88ae5cf7e977359c0945e0`.** Dans une copie limitée à l’ancien Dockerfile jusqu’à `ENV QEMU_CPU=cortex-a53` inclus, le seul `RUN` de `prod-deps` est `RUN node -p process.arch`. Échec attendu en 2,377 s, avant toute sortie Node, avec `x86_64-binfmt-P: unable to find CPU model 'cortex-a53'`. Aucun build complet de cette base.

**Correction sur `4408e8d4a5ae7039897ac8e3666ba704fed27354`.** Sonde temporaire puis builds complets du Dockerfile intact avec le contexte `releases`. Les deux images inspectées ont l’architecture Linux attendue et aucune clé `QEMU_CPU` dans `Config.Env`.

| Worker → cible | Node | `QEMU_CPU` dans la sonde | Durée de la sonde | Build complet réussi |
| --- | --- | --- | --- | --- |
| arm64 → amd64 sous QEMU | x64 | absente | 2,174 s | 255,354 s |
| arm64 → arm64 en natif | arm64 | `cortex-a53` | 1,704 s | 281,080 s au second essai |

Le premier build arm64 s’est arrêté après 225,617 s à l’installation de `tini`. Le téléchargement de l’index Alpine 3.24 `community/aarch64` a donné `v2 database format error`. La même commande a réussi malgré un avertissement DNS temporaire sur `main/aarch64`. Cause initiale indéterminée.

Les huit `RUN` de `prod-deps` se sont exécutés sur chaque cible, dont la génération du client Prisma 7.10.1, le contrôle Prisma hors réseau, SQLite en mémoire, sharp WebP et JPEG, et QuickJS. Avec `--no-cache`, seules les bases Node et, en natif, un `WORKDIR` affichent `CACHED`. Les durées incluent les accès réseau et le chargement des images. Elles ne mesurent ni un téléchargement à froid ni le surcoût isolé de QEMU. La sonde suffit à détecter le modèle rejeté. Aucun job ajouté.

Le build natif amd64 et `prod-deps` arm64 sous QEMU restent à vérifier sur worker amd64. Relever les `RUN` réellement exécutés dans les deux jobs CI. Une couche `CACHED` ne prouve pas une nouvelle exécution.

### 2026-12-27 — Nouveaux builds après C-101

La fusion de `ee51473625e002742adbf420be0ba31ddfa7ba25` donne `103f84275a5a0dd9095413eaddf455a532a71d5e`. Trois sources compilées changent (routes des catégories et unités, service des types de catégories). Les quatre autres fichiers backend modifiés ou ajoutés sont exclus par `.dockerignore`. Le Dockerfile, les entrées de `prod-deps` et le contexte `releases` sont inchangés.

Sur le même worker arm64 après redémarrage, avec le même index Node, le témoin écourté de la nouvelle base reproduit le rejet de `cortex-a53` en 3,440 s. Les sondes rejouées sur la fusion confirment l’absence de `QEMU_CPU` pour amd64 (3,176 s) et `cortex-a53` pour arm64 (1,945 s).

Les builds complets avec `--no-cache` réussissent en 266,375 s sous QEMU x86_64 et 242,827 s en arm64 natif. Le premier essai natif s’était arrêté après 315,322 s sur `EIDLETIMEOUT` du registre npm pendant `npm ci` de `build`. La relance à l’identique réussit. Les 13 `RUN` de chaque build réussi affichent `DONE`, dont les huit de `prod-deps` avec génération Prisma et contrôles des modules. Seuls des `FROM` et `WORKDIR` affichent `CACHED`. Les deux inspections confirment les architectures attendues et l’absence de `QEMU_CPU` dans les images finales. Les contrôles sur worker amd64 restent à faire.

### 2026-12-27 — Intégration de la base après E-122

La fusion de `c088d0b8c9018bc21d1df0d8f17f46d7b416a583` donne `84d63bd2e618d89ef37cf4db69e4da0e0453630c`. Les arbres Git de `backend` et de `docs/releases` sont identiques à ceux de `103f8427`. Les deux mesures de builds complets et les inspections après C-101 portent sur ces mêmes entrées suivies, sur le worker arm64 dédié et avec l’index Node indiqué. Elles restent datées du commit mesuré. Les vérifications du lot utilisent un autre moteur arm64 avec Rosetta.

### 2026-12-27 — Vérifications sur worker amd64 de la PR #450

Sur `aa22fbac`, les 24 commandes ciblées réussissent. La [CI arm64](https://github.com/Lulu300/carta-cocktail/actions/runs/52096537471/job/161087370888) réutilise les huit `RUN` de `prod-deps` en cache. En natif, [Smoke](https://github.com/Lulu300/carta-cocktail/actions/runs/52096537527/job/161087371221) exécute l’installation partagée avec `build`, les sept commandes suivantes et démarre la pile.

Sur `584a3faa9249f3036b417ed0f138d993cb3afac0`, la sonde ci-dessus précède les huit commandes inchangées. Les deux jobs testent la fusion `772d6f0242665cce8df567b378116e950b9761c7`, de même arbre que la tête. Les workers x86_64 utilisent le même index Node 26.13.1 que les essais locaux. Le cache reste activé. La sonde et les huit `RUN` affichent tous `DONE` sans réutilisation pour ces étapes.

| Cible | Sonde | Node | `QEMU_CPU` | Installation, élagages et nettoyage | Prisma, SQLite, sharp et QuickJS |
| --- | --- | --- | --- | --- | --- |
| [amd64 natif](https://github.com/Lulu300/carta-cocktail/actions/runs/52096920365/job/161088712561) | #10 | x64 | absente | #14, #15, #17, #18 | #19, #20, #21, #22 |
| [arm64 sous QEMU](https://github.com/Lulu300/carta-cocktail/actions/runs/52096920365/job/161088712635) | #9 | arm64 | `cortex-a53` | #13, #14, #16, #17 | #18, #19, #20, #21 |

Le job arm64 enregistre `qemu-aarch64` et s’arrête à `prod-deps`. Le job natif construit l’image complète. Les deux sorties CI sont de type `cacheonly`. Les inspections des images restent celles du worker arm64. Le retrait des deux `ARG` et du `RUN` de sonde dans `51094468` restitue l’arbre de `aa22fbac` à l’identique. La PR distingue ces mesures des contrôles sur la tête finale sans sonde.
