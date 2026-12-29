# Plan d'action Carta Cocktail

Le plan réunit les revues du 8 octobre, du 13 décembre et du 24 décembre 2026. La [feuille de route du 13 décembre](../review/2026-12-13/09-feuille-de-route.md) retrace la modernisation du workflow. L’[audit du 24 décembre](../review/2026-12-24/14-audit.md) relie les 43 constats aux fiches et distingue les scénarios reproduits des risques à vérifier.

Commencer par [E-107](./tasks/E-107-settings-load-failure.md) et [C-95](./tasks/C-95-atomic-pre-migrate-copy.md), puis [E-109](./tasks/E-109-modal-save-errors.md) et [E-110](./tasks/E-110-menu-refetch-draft.md). [E-108](./tasks/E-108-public-js-headroom.md) précède tout ajout de JavaScript public. Les fiches actives restent dans Git en attendant les accords de visibilité et de contenu du pilote D-56.

```
docs/
├── plan/
│   ├── README.md        ← ce guide (règles de travail)
│   ├── build.mjs        ← génère la page de suivi et répond aux questions « quoi faire ensuite ? »
│   ├── index.html       ← page de suivi générée (non versionnée)
│   └── tasks/           ← une tâche = un fichier Markdown (source de vérité)
└── review/              ← rapports classés par date, sources des fiches
```

## Démarrage rapide

```bash
node docs/plan/build.mjs            # valide les tâches et génère docs/plan/index.html
open docs/plan/index.html           # macOS (xdg-open sous Linux)
node docs/plan/build.mjs --ready    # liste des tâches prêtes et lots parallélisables
node docs/plan/build.mjs --check    # validation seule (code de sortie ≠ 0 en cas d'erreur)
node docs/plan/build.mjs --json     # graphe complet en JSON (pour un agent coordinateur)
```

Le script n'a aucune dépendance : Node 20 ou plus suffit.

## Source de vérité

- **Les fichiers `tasks/*.md` font foi.** La page HTML se régénère à partir d'eux. Elle n'est pas versionnée (`.gitignore`), ce qui évite les conflits entre branches.
- Chaque fichier commence par un en-tête (frontmatter) lu par `build.mjs` :

| Champ | Valeurs | Rôle |
|---|---|---|
| `id` | `A-01`… | Lettre = phase, numéro = ordre dans la phase |
| `phase` | `A` à `F` | A Urgences, B Socle, C Fiabilité backend, D Infra & CI/CD, E Frontend, F Évolutions |
| `lane` | `backend`, `frontend`, `infra`, `ci`, `deps`, `docs` | Couloir de travail (voir parallélisme) |
| `criticite` | `critique`, `haute`, `moyenne`, `basse` | Gravité du problème traité |
| `effort` | `S` (< ½ j), `M` (1-2 j), `L` (> 2 j) | Estimation pour un agent + relecture |
| `status` | `todo`, `in-progress`, `review`, `done`, `blocked`, `dropped` | Voir cycle de vie |
| `owner` | `agent`, `human`, `mixed` | `human`/`mixed` : une partie demande une action manuelle (réglages GitHub, décision produit) |
| `depends_on` | liste d'`id` | Tâches à terminer avant de commencer |
| `touches` | liste de chemins ou dossiers (`dossier/`) | Fichiers modifiés. Sert à détecter les conflits entre tâches lancées en parallèle |
| `sources` | liste de `"0X-rapport.md §section"` | Passages des rapports de revue qui justifient la tâche |
| `branch`, `pr` | texte | Renseignés par l'agent qui traite la tâche |

`depends_on`, `touches` et `sources` s'écrivent entre crochets, sur une seule ligne (`[]` s'il n'y a rien). `node docs/plan/build.mjs --check` refuse une valeur scalaire, vide, sans crochet fermant ou écrite en liste YAML sur plusieurs lignes.

Le corps suit toujours les mêmes sections : **Contexte**, **Problème constaté**, **Ce qu'il faut faire**, **Critères d'acceptation** (cases à cocher), **Tests à ajouter ou adapter**, **Points d'attention**, **Journal**.

## Cycle de vie d'une tâche

- Une branche qui contient l’identifiant d’une fiche `todo` la signale automatiquement en cours. Les états explicites (`in-progress`, `review`, `blocked`, `done`, `dropped`) restent prioritaires.
- Le passage à `done` dans le dernier commit de la PR ne prend effet sur `develop` qu’à la fusion. Une fiche abandonnée passe à `dropped` avec la raison au Journal. Elle ne satisfait pas un prérequis.
- En cas d’attente humaine, suspendre la tâche, demander la décision et inscrire `status: blocked`, `owner: mixed` si une part du travail reste automatisable, `owner: human` si tout revient au propriétaire. Dater au Journal la question et la condition de reprise. Après réponse, consigner le choix et ne rendre `todo` et `owner: agent` que le travail devenu autonome.
- Pour un blocage technique, garder le propriétaire réel, indiquer `blocked` et préciser la condition de reprise. Signaler le blocage dans la PR ou au coordinateur.

## Auteur

1. Lire [les règles communes](../../AGENTS.md), le guide du paquet concerné, la fiche et les passages cités dans `sources`. Le tableau et `node scripts/workflow/task.mjs ID` produisent les mêmes consignes ciblées.
2. Vérifier les prérequis terminés, les PR hors plan et **lire manuellement les points d’attention**. La sélection ne lit pas les décisions dans le texte. Si une intervention humaine est nécessaire, suivre le [cycle de vie](./README.md#cycle-de-vie-dune-tâche).
3. Utiliser un worktree dédié depuis `origin/develop` et une branche `<type>/<ID>-<slug>`. Choisir `fix/` pour une correction, `feature/` pour un ajout, `chore/` pour l’outillage ou les dépendances, `docs/` pour la documentation.
4. Limiter le changement à `touches` et aux tests associés. Ajouter tout autre fichier indispensable à `touches` avec la raison au Journal. Créer une fiche distincte pour une découverte hors périmètre et la signaler dans la PR.
5. Ajouter les tests demandés et utiliser `node scripts/workflow/verify.mjs ID --targeted` pendant le travail. Examiner les chemins hors périmètre et les contrôles omis.
6. Pousser la branche et ouvrir la PR « ID: résumé » en anglais vers `develop`. Partir du [modèle](../../.github/pull_request_template.md), même avec `gh pr create --body-file`, et appliquer la [catégorie de publication](../../.github/release.yml).
7. Dans le dernier commit, cocher les critères satisfaits, passer la fiche à `done`, renseigner `branch` et `pr`, dater le Journal et pousser.
8. Sur ce commit propre, exécuter `node scripts/workflow/verify.mjs ID --full --json`. Reporter le [bilan](../../scripts/workflow/README.md), les risques, un exemple avant et après, les tests et les exceptions motivées dans la PR. S’arrêter à la PR, sans fusion ni tag. Après correction, actualiser les preuves et demander une nouvelle relecture.
9. Pour tout changement cassant ou nécessitant une intervention, conserver « Required actions » en anglais avec les étapes avant et après mise à niveau, `breaking: true` le cas échéant et l’épinglage recommandé. Ajouter une ligne « Notes de version » au Journal. Seules les tâches de release modifient `docs/releases/` et `UPGRADING.md`.

En relecture, justifier dans la PR les dépassements des références historiques de 150 ou 200 lignes des fiches concernées et tout nouveau score de complexité supérieur à 10. Ces repères restent indicatifs. Motiver une extraction par un risque concret, en priorité dans les imports, et en tester le comportement.

## Relecture et fusion

**Relecteur indépendant.** Le coordinateur confie chaque PR à un sous-agent distinct de l’auteur. Partir du SHA de tête de la PR et de sa base, comparer le diff aux critères et au bilan de ce commit. Vérifier le comportement avant et après, les risques, les tests, les éventuels doublons, les conventions et les actions de mise à niveau. Signaler tout écart à l’auteur. Consigner en anglais le verdict explicite (`approved` ou `changes requested`), le SHA complet relu, la base et les constats dans un commentaire distinct ou un paragraphe daté de la description de la PR. Le coordinateur peut y transcrire l’avis du sous-agent. Conserver les avis antérieurs comme historique en signalant ceux devenus caducs. Un agent utilisant le compte de l’auteur ne compte pas comme un second compte GitHub.

**Coordinateur.** Avant chaque fusion, récupérer la base à jour avec `git fetch origin` et relire `gh pr view <numéro> --json headRefOid,baseRefName,baseRefOid,mergeable,statusCheckRollup`.

1. Comparer les SHA de la tête et de la base ciblée à l’avis et au rapport complet (`status: passed`, `complete: true`, `dirty: false` pour une tâche du plan). Toute nouvelle tête, même documentaire, invalide l’avis et les preuves. Si la base avance, réévaluer le diff et les conflits avec cette base, refaire les vérifications et confirmer la relecture sur cette combinaison.
2. Exiger une approbation indépendante à jour et la CI verte sur le dernier commit. Vérifier `Backend`, `Frontend`, `Docker build (backend)`, `Docker build (frontend)` et `Smoke (docker compose)` avec `gh pr checks <numéro> --required`. Sur `main`, exiger aussi les résultats CodeQL sans nouvelle alerte de sécurité haute ou supérieure ni erreur nouvelle. Surveiller également E2E et les dépendances arm64. Seul l’humain peut changer les protections ou les contourner en urgence.
3. Fusionner uniquement par commit de fusion avec `gh pr merge <numéro> --merge --match-head-commit <SHA>`. Jamais de `--admin`. Récupérer la nouvelle base, recalculer le lot avec `--ready` et assurer le [nettoyage du lot](../agents/cleanup.md#coordinator-at-batch-end).

## Travailler en parallèle

Le coordinateur actualise `origin/develop` et lance `node docs/plan/build.mjs --ready`. Préférer trois ou quatre tâches de couloirs distincts au maximum, compatibles entre elles et avec le travail actif. Vérifier aussi les PR hors plan. Pour chaque tâche retenue, lancer `node scripts/workflow/task.mjs ID` **avant** de créer sa branche. Une fois la branche créée, la fiche est réservée.

Une tâche correspond à un auteur, un worktree, une branche et une PR. Chaque worktree possède ses dépendances et sa base SQLite de test. Utiliser des ports distincts pour les serveurs de développement et les [piles isolées](../../scripts/test-stack/README.md) pour les tests.

- Sérialiser les dépendances d’un même paquet et tous les changements de schéma Prisma. Régénérer une migration après remise à jour de la branche si nécessaire.
- Éviter les modifications simultanées d’un même Dockerfile ou fichier Compose. Recalculer le lot après chaque fusion.

## Releases

Le propriétaire décide de la publication et autorise chaque tag, y compris un tag à reposer. Suivre la [procédure de publication](../../README.md#release).

- **Pré-version** `vX.Y.Z-rc.N`, taguée sur `develop` : images `:X.Y.Z-rc.N` sans toucher `latest`, GitHub Release marquée pre-release.
- **Version finale** `vX.Y.Z`, taguée sur `main` après le merge `develop` → `main` : images `:X.Y.Z`, `:X.Y`, `:X` et `latest`, release normale. Une version plus basse qu'une version déjà publiée (D-28) ne déplace que les tags dont elle est la plus haute : `v1.15.1` après `v1.16.0` publie `:1.15.1` et `:1.15`, sans `:1`, sans `latest`, sans badge « Latest ».
- **CI avant les images** : le job `ci` relance tout `ci.yml` sur le commit tagué ; aucune image n'est poussée s'il échoue. Les images sont construites pour `linux/amd64` et `linux/arm64` (la CI construit les images amd64 et, pour l'arm64, seulement l'étage `prod-deps` du backend sous QEMU : les images arm64 complètes ne sont construites qu'à la release), avec SBOM et provenance, et reçoivent la version (`APP_VERSION`, `dev` hors release).
- **Notes d'abord** : `docs/releases/vX.Y.Z.md` (copie de `docs/releases/TEMPLATE.md`) et la section de `UPGRADING.md` sont mergées sur `develop` avant le premier tag. Une pré-version utilise le fichier de sa version cible, sauf si `docs/releases/vX.Y.Z-rc.N.md` existe. Le coordinateur les rédige à partir des sections « Required actions » des PR et des lignes « Notes de version » des Journaux (règle 9).
- **Banc de mise à jour avant la version finale** : avant de taguer `vX.Y.Z`, passer le [banc de mise à jour](../../scripts/upgrade-test/README.md#options) sur la dernière pré-version, depuis la plus ancienne version encore en production, avec les layouts `friend` et `official`, en mode naïf et conforme (`--path 1.4.0,…,X.Y.Z-rc.N`). Chaque échec inattendu est corrigé (nouvelle pré-version) ou ajouté aux notes de version avant le tag. Le jeu d'essai est fourni par l'humain et ne va jamais dans le dépôt (voir `scripts/upgrade-test/README.md`).
- **Pousser la branche avant le tag** : le job `verify` vérifie que le commit du tag est atteignable depuis `origin/main` (version finale) ou `origin/develop` (pré-version), et que le fichier de notes existe et a un front matter valide. Sinon il échoue avant tout push d'image.
- **Promotion des deux images** (D-76). La matrice crée les références versionnées manquantes. Après son succès, `promote` vérifie les deux empreintes et, par plateforme, la version, la révision, le SBOM et la provenance. Il recopie les index sans reconstruction et relit chaque paire d’alias. Les publications partagent un verrou. Avant la promotion puis l’annonce, les tags distants peuvent restreindre le choix de D-28 fait dans `verify`, même lors d’une relance.
- **[Essai ARM64 natif](../../scripts/test-stack/README.md#native-arm64-production-smoke)** (D-78). Après chaque publication, y compris une préversion, rapprocher le bilan indépendant de l’identifiant du run Release, du commit et des deux empreintes de `promote`. Consigner les durées, l’attente, les reprises et les causes des échecs. Distinguer une exécution ignorée d’un hôte indisponible, même sans démarrage du job. Compter une réussite uniquement si le lanceur indique `Passed` et que le job natif se termine avec `success`. Le contrôle reste informatif, hors du verrou de publication. Présenter l’historique au propriétaire avant D-79. Seul son accord sur la fiabilité permet d’envisager un contrôle obligatoire avant la stable.
- **[Reprise](../../README.md#recovering-a-release)**. Les deux écritures d’un alias restent séparées. En cas d’écart, suspendre les mises à jour et comparer chaque empreinte à celle de la référence versionnée du même service. Les versions finales contrôlent aussi les alias que D-28 interdit de déplacer. Seule l’absence des deux côtés ou une paire de même version et révision permet de poursuivre pour ces alias. Si un tag supérieur existe mais que sa CI a échoué, reprendre la publication autorisée à réparer la paire avant de relancer l’ancienne. Si une image manque après publication partielle, si une empreinte est douteuse ou si une correction s’impose, préparer le prochain correctif ou la prochaine pré-version avec l’accord du propriétaire. Ne jamais déplacer ni repousser un tag ayant publié une image. Avant toute suppression d’un tag refusé, vérifier toutes les tentatives et demander l’accord du propriétaire.
- **Quand faire une release** (décision de l'humain, 2026-11-26) : seulement quand elle apporte quelque chose de concret :
  - une correction de sécurité ;
  - une migration de base, ou un changement qui peut casser une installation (à passer au banc avant qu'il ne s'accumule avec d'autres) ;
  - une fonctionnalité visible qui vaut la peine d'être livrée.

  Sinon, les lots s'enchaînent et s'accumulent sur `develop`.
- **Release allégée** (même décision) :
  - le coordinateur rédige lui-même les notes et la section d'`UPGRADING.md` à partir des lignes « Notes de version », avec un seul relecteur ;
  - un écart trouvé à la relecture va dans les notes ou dans le lot suivant, sauf s'il casse une installation ou perd des données : pas de chaîne de correctifs avant la pré-version ;
  - le banc, automatique, reste complet ;
  - la version finale suit la pré-version dès que le banc passe.
- Chaque tag demande l'accord de l'humain. Première release avec ce modèle : D-12 (`v1.5.0-rc.1` puis `v1.5.0`).

## Décisions validées

Le 29 décembre 2026, après l’accord distinct sur la simulation en lecture seule de F-27, le propriétaire a validé [les douze décisions du modèle de service v7](./stock-service.md#décisions-validées-par-le-propriétaire). Après [F-28](./tasks/F-28-stock-precision-study.md), [F-29](./tasks/F-29-precise-stock-model.md) prépare le stock au dixième de ml et les corrections explicites. [F-30](./tasks/F-30-record-servings.md) ajoute ensuite le service, son annulation et la purge manuelle de l’historique par l’administrateur. Développement autorisé après les prérequis, essais exclusivement sur copie isolée. Cet accord ne permet ni migration du stock réel ni publication.

Les [17 accords du 25 décembre 2026](../review/2026-12-24/14-audit.md#accords-du-propriétaire) complètent l’historique ci-dessous. D-74 observe vingt PR avant les décisions humaines de D-63. Aucun accord ne modifie les protections.

Décisions prises par l'humain le 2026-10-08, complétées le 2026-10-09 et le 2026-10-10 (lignes datées). Chaque tâche concernée les reprend en tête, dans une section « Décisions validées ». Un agent ne les remet pas en cause sans le signaler dans sa PR.

| Sujet | Décision | Tâches |
|---|---|---|
| Mot de passe admin au démarrage | Le seed crée l'admin seulement s'il n'existe pas ; réinitialisation uniquement avec `ADMIN_RESET_PASSWORD=true` | A-04 |
| Secrets obligatoires | `JWT_SECRET` et `ADMIN_PASSWORD` contrôlés partout, développement compris | A-04 |
| Photos déjà en production | L'humain les récupère avec `docker cp` avant de déployer le correctif | A-01 |
| Passage aux migrations | Bascule automatique avec garde-fous (sauvegarde, baseline `0_init` si la base correspond, refus sinon) ; vérification humaine sur une copie avant le premier déploiement | C-01 |
| Couverture (historique) | Le cliquet de B-02 a relevé les seuils initialement inférieurs à 60 % jusqu’à 60 %. B-10 a clos ce rattrapage le 2026-10-12. | B-02, B-10 |
| Couverture (depuis le 2026-12-25) | Chaque paquet doit couvrir au moins 90 % des lignes, 85 % des branches, 60 % des fonctions, 60 % des instructions et 80 % des [lignes modifiées](../../scripts/workflow/delta.mjs). Ces planchers sont fixes. | D-75 |
| Navigateurs supportés (révisée le 2026-11-05) | Cibles de v1.11 : Safari et iOS ≥ 16.0, Chrome et Edge ≥ 107, Firefox ≥ 104 (`build.target`). Remplace la cible par défaut de Vite 8 (Safari 16.4) retenue par B-06 | B-06, E-36 |
| TypeScript | Étape TypeScript 6.0 après Prisma 7 ; TypeScript 7 quand typescript-eslint le supportera | F-07 |
| Conventions Git | Conventional Commits pour les commits, titres de PR `ID: titre`, `.mailmap` vers `Ludwig SIMON <ludwig@simonl.fr>` | D-07 |
| Suppression d'un élément utilisé | Bloquée par défaut avec la liste des impacts ; suppression forcée en cascade possible après confirmation explicite des risques ; pas de forçage pour les unités | C-07, E-04, E-05, E-15 |
| Nom de cocktail | Pas unique ; doublons signalés à l'import sans tenir compte de la casse | C-07, C-09 |
| Bouteilles préférées | Toutes les bouteilles de la catégorie comptent ; avertissement quand aucune préférée n'est disponible | C-08, E-06 |
| Bouteille nommée et sa catégorie (révisée le 2026-12-23) | Les besoins se cumulent, sans compter deux fois le même volume. Chaque bouteille nommée limite les verres à son volume restant divisé par ses demandes directes. Chaque catégorie demandée les limite au volume restant de toutes ses bouteilles, divisé par ses demandes génériques plus les demandes directes sur ses bouteilles. La plus petite limite l'emporte, arrondie à l'entier inférieur. Une autre bouteille ne remplace donc que la demande générique. Pour 30 ml nommés et 30 ml de la catégorie, avec cette seule bouteille, 50 ml donnent zéro verre, 60 ml un et 120 ml deux. Remplace l'approximation de C-08, qui comptait cette réserve deux fois. Ne vaut accord ni pour la simulation de F-27, ni pour les débits de stock de F-28 à F-30 | C-08, C-77 |
| Disponibilité publique | Disponible = interrupteur manuel activé **et** stock suffisant | C-08, E-11 |
| Éditeurs de menus | Enregistrement immédiat de la composition, bouton « Enregistrer » seulement pour les infos du menu | E-07 |
| Lien « Connexion » public | Déplacé dans un pied de page discret | E-11 |
| Exporter / Imprimer une recette (révisée le 2026-12-01) | En style secondaire sous la recette. Imprimer pour tous ; Exporter (le fichier JSON) seulement pour l'admin connecté | E-11, E-69 |
| Cartes de bouteilles (2026-10-09) | `isApero` / `isDigestif` = « disponible pour les cartes de ce type ». Les cartes système « Apéritifs » et « Digestifs » restent non supprimables (renommables, dépubliables) et contiennent automatiquement toutes les bouteilles cochées, sauf celles que l'admin en a retirées. L'utilisateur peut créer ses propres cartes `APEROS` ou `DIGESTIFS`, supprimables, composées à la main parmi les bouteilles cochées. Décocher retire la bouteille de toutes les cartes du type. Pas de fusion des deux types. Le type d'une carte non système ne change plus après sa création | C-06, E-07, F-08 |
| Retrait d'une carte système (2026-10-09) | Liste d'exclusions : retirer une bouteille d'une carte système l'exclut de cette carte seulement ; elle reste cochée, présente dans l'autre carte système et disponible pour les cartes personnelles. La synchro ne la remet jamais, même après décochage puis recochage. L'éditeur liste les bouteilles retirées et permet de les remettre. Supprimer la bouteille ou la carte supprime l'exclusion | C-06, E-07, F-08 |
| Bouteilles vides (2026-10-09) | Une bouteille cochée qui devient vide reste dans ses cartes (place, section, état masqué) et n'est pas affichée sur la carte publique. L'admin la retire à la main si elle ne revient pas en stock (exclusion sur une carte système, retrait simple sur une carte personnelle) | C-06, E-07, F-08 |
| Numéros de version (2026-10-09) | v1.5.0 pour la phase A, taguée après le merge de D-11 ; versions intermédiaires pendant la refonte, v2.0.0 à la fin du plan. Les changements cassants (D-01, D-02, D-03, et C-01 qui peut refuser de démarrer) sortent donc en 1.x, avec `breaking: true`, les actions obligatoires dans les notes et `UPGRADING.md`, et l'épinglage recommandé (`:<version>` avant D-05, `:<majeure>.<mineure>` ensuite) | D-11, D-12, D-05, D-01, D-02, D-03, C-01 |
| Releases (2026-10-09) | Travail sur `develop`. Pré-versions `vX.Y.Z-rc.N` **uniquement sur `develop`** : images versionnées sans `latest`, GitHub Release marquée pre-release. Versions finales taguées sur `main`, publiées de temps en temps. Chaque release a un résumé, un changelog détaillé et les actions obligatoires ; notes en anglais. Pas de tag jetable publié : le pipeline se teste avec `v1.5.0-rc.1` sur `develop` puis `v1.5.0` sur `main` (accord humain donné pour cette séquence). La règle de branche se vérifie avec un tag posé sur une branche jetable, qui doit échouer avant tout push d'image et qu'on supprime ensuite | D-11, D-12, D-05 |
| Rédaction des notes (2026-10-09) | Les tâches ne touchent ni `docs/releases/` ni `UPGRADING.md`. Une PR qui impose une action ou un changement cassant a une section « Required actions » dans sa description et une ligne « Notes de version » dans son Journal ; le coordinateur les reprend au moment de la release (règle 9 ci-dessus) | D-11, D-12, C-01, C-06, D-01, D-02, D-03, F-09 |
| Guide de mise à jour (2026-10-09) | Enchaînement des actions obligatoires de toutes les versions sautées, dans `UPGRADING.md` et si possible dans l'instance | D-11, F-09 |
| Version de Node (2026-10-10, remplacée le 2026-11-27) | Node 26 LTS (D-47 ; Node 24 jusqu'à v1.19.0) pour les images, la CI et le développement ; `engines.node` vaut `>=26` dans les deux paquets. Les builds locaux des images demandent un hôte 64 bits (`node:26-alpine` n'existe pas en ARM 32 bits, et v1.7.0 ne tourne plus en ARM 32 bits). Images de base épinglées sur une mineure (`node:26.13-alpine`) | B-01, D-01, D-02 |
| Port du frontend (2026-10-10) | Le conteneur frontend écoute sur 8080 (nginx non-root, compatible Docker rootless et Podman). Changement cassant : `breaking: true`, un compose personnalisé passe de `"<port>:80"` à `"<port>:8080"` | D-02, D-03, D-09 |
| Image nginx du frontend (2026-11-24) | Image officielle `nginx`, branche mainline, épinglée sur la mineure (`nginx:1.31-alpine`), rendue non-root dans notre Dockerfile comme le faisait `nginxinc/nginx-unprivileged` (uid 101, port 8080). Décisions de l'humain : « Official nginx 1.31.9 (mainline) », puis « Minor: nginx:1.31-alpine » (une release construite plus tard peut avoir un nginx plus récent que la rc passée au banc), `breaking: false`. Image aplatie (`FROM scratch` + `COPY --from=nginx / /`) pour n'exposer que 8080, sans le port 80 déclaré par l'image officielle (D-43, décision de l'humain du 2026-11-24 : « Code fix before the rc ») : un reverse proxy qui détecte seul le port trouve 8080 ; les variables et labels de l'image de base sont perdus. Remplace la ligne stable (« Stay on stable », 2026-11-05) | D-02, D-40, D-43 |

## Ajouter ou modifier une tâche

- Copier un fichier existant, changer l'`id` (prochain numéro libre de la phase) et vider le Journal.
- Lancer `node docs/plan/build.mjs --check` : le script refuse un `id` en double, une dépendance inconnue, un cycle ou une valeur hors liste.
- Une tâche trop grosse (effort `L` qui dépasse 2-3 jours) se découpe en plusieurs fichiers liés par `depends_on`.
