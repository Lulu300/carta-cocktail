# Guide d'exploitation

Ce guide décrit l'exploitation de Carta Cocktail v1.24 avec les images publiées (`docker-compose.prod.yml`) : installation, sauvegardes, mises à jour, retour arrière, secrets et HTTPS. Les commandes se lancent depuis le dossier qui contient `docker-compose.prod.yml` et `.env`.

> **Tester une pré-version.** Lisez ce guide et `UPGRADING.md` sur le tag de la pré-version, par exemple [ce guide](https://github.com/Lulu300/carta-cocktail/blob/v1.24.0-rc.1/docs/operations.md) et [`UPGRADING.md`](https://github.com/Lulu300/carta-cocktail/blob/v1.24.0-rc.1/UPGRADING.md#v1240) pour `v1.24.0-rc.1`. Jusqu'à la version finale, la branche `main` garde les consignes et les scripts de la version précédente. Dans les commandes, remplacez `v1.24.0`, `:1.24.0` et `:1.24` par `v1.24.0-rc.1` et `:1.24.0-rc.1`.

Références :

- [`README.md`](../README.md) : variables d'environnement, dossiers de données et uid, partages réseau, migrations ;
- [`UPGRADING.md`](../UPGRADING.md) : actions obligatoires de chaque version ;
- [GitHub Releases](https://github.com/Lulu300/carta-cocktail/releases) et [`docs/releases/`](releases/) : changements de chaque version.

> **Commandes destructrices.** Les commandes précédées d'un avertissement remplacent ou suppriment des données. Faites d'abord une sauvegarde (voir [Sauvegarde à froid](#sauvegarde-à-froid-des-volumes)), et relisez les noms de volumes et de fichiers avant de valider. N'utilisez jamais `docker compose down -v` sur cette installation : `-v` supprime les volumes, donc la base et les photos.

## Prérequis

- Docker avec Docker Compose v2 (`docker compose version`).
- Un hôte 64 bits : les images existent pour `linux/amd64` et `linux/arm64`, pas pour l'ARM 32 bits.
- `openssl` pour générer le secret, `curl` pour les vérifications.
- Réservez un répertoire de base privé à **une seule installation**, même si vous changez de `DATABASE_URL`. Deux bases dans le même répertoire partagent `backups/` et `.carta-restore.key`, quel que soit leur nom.
- Utilisez pour les photos (`UPLOAD_DIR`) un emplacement séparé, sans imbrication ni alias avec celui de la base. L’export parcourt l’arborescence des photos. N’y placez ni clé ni copie de la base.
- Pour les [copies avant restauration](#copies-avant-restauration), vérifiez les créations exclusives et l’isolement permanent. Si le stockage signale plusieurs liens physiques sur la clé d’installation ou la nouvelle copie, même à tort, l’import s’arrête avant remplacement.

## Installation

1. Récupérer le fichier compose de la version voulue :

   ```bash
   mkdir carta-cocktail && cd carta-cocktail
   curl -fsSLO https://raw.githubusercontent.com/Lulu300/carta-cocktail/v1.24.0/docker-compose.prod.yml
   ```

2. Épingler la version : dans `docker-compose.prod.yml`, remplacer `:latest` par `:1.24` sur les deux lignes `image:`. `:1.24` suit les correctifs 1.24.x ; `:1.24.0` ne bouge jamais. Avec `:latest`, un `pull` peut installer une version dont vous n'avez pas lu les actions obligatoires.

   ```yaml
   image: ghcr.io/lulu300/carta-cocktail/backend:1.24
   image: ghcr.io/lulu300/carta-cocktail/frontend:1.24
   ```

3. Créer `.env` à côté du fichier compose. `JWT_SECRET` (32 caractères au moins) et `ADMIN_PASSWORD` (12 caractères au moins) sont obligatoires : `docker compose` refuse de démarrer sans `JWT_SECRET`, et le backend refuse un secret trop court ou connu.

   ```bash
   openssl rand -hex 32   # valeur de JWT_SECRET
   ```

   ```bash
   JWT_SECRET=<sortie de openssl rand -hex 32>
   ADMIN_EMAIL=admin@monbar.fr
   ADMIN_PASSWORD=<au moins 12 caractères>
   ```

   `.env` contient les secrets : il est prudent de le réserver à son propriétaire (`chmod 600 .env`). `ADMIN_PASSWORD` ne sert qu'à créer l'admin au premier démarrage ; changez ensuite le mot de passe dans Paramètres > Profil administrateur (Settings > Admin Profile). Les variables facultatives (`SQLITE_WAL`, `TRUST_PROXY`, limites de débit…) se mettent aussi dans `.env` : voir [README › "Environment Variables"](../README.md#environment-variables).

4. Démarrer et attendre que les deux conteneurs soient sains :

   ```bash
   docker compose -f docker-compose.prod.yml up -d --wait
   ```

5. Vérifier :

   ```bash
   curl -s http://localhost/api/health
   ```

   Réponse attendue : `{"status":"ok","version":"1.24.0"}`. Le site répond sur le port 80 de l'hôte. Pour un autre port, changer `"80:8080"` en `"<port>:8080"` dans le service `carta-cocktail-frontend` : nginx écoute sur 8080 dans le conteneur.

Le backend tourne sous l'uid 1000, le frontend (nginx) sous l'uid 101. Les volumes nommés n'ont besoin de rien. Pour des dossiers de l'hôte ou un partage réseau (SMB/NFS) à la place des volumes, voir [README › "Data folders and the node user"](../README.md#data-folders-and-the-node-user) et `SQLITE_WAL=false` dans [README › "Database files and network shares"](../README.md#database-files-and-network-shares).

Au premier démarrage sur une base vide, le backend crée les unités et les types de catégorie par défaut en même temps que le compte administrateur, les cartes système et les réglages. Si cette initialisation est interrompue, la transaction est annulée et le prochain démarrage la reprend.

Sur une base existante ou restaurée, le redémarrage conserve les unités et les types tels quels, même si vous avez vidé les deux listes. Vous pouvez aussi garder une unité `dash` inutilisée. La réinitialisation du mot de passe administrateur ne rétablit pas les valeurs supprimées.

Une ancienne version pouvait s’arrêter après la création du seul compte administrateur. Dans ce cas, rien ne distingue les listes vides de listes volontairement effacées. Le démarrage conserve donc ces listes vides et crée les cartes système et les réglages manquants.

## Vérifier l'état

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs --tail 50 carta-cocktail-backend
curl -s http://localhost/api/health
```

`/api/health` répond 200 avec la version quand le backend lit la base, 503 sinon. Le healthcheck Docker l'appelle toutes les 30 secondes, et le frontend ne démarre qu'une fois le backend sain.

## Volumes

| Volume | Monté sur | Contenu |
| --- | --- | --- |
| `<projet>_db-data` | `/app/data` | Base SQLite `carta_cocktail.db` (avec `-wal` et `-shm` pendant que le backend tourne), copies `backups/pre-migrate-<date>.db` et [copies avant restauration](#copies-avant-restauration) (anciens fichiers `.db` et dossiers `.v1.copy/`), clé privée `.carta-restore.key` des générations |
| `<projet>_uploads` | `/app/uploads` | Photos des cocktails |

`<projet>` est le nom du projet compose : par défaut, le nom du dossier qui contient le fichier compose. `-p`, `COMPOSE_PROJECT_NAME` ou `name:` peuvent le changer, et votre fichier compose peut monter des dossiers de l'hôte à la place. Le script de [sauvegarde à froid](#sauvegarde-à-froid-des-volumes) affiche ce que le backend utilise réellement.

Ne copiez jamais `carta_cocktail.db` seul pendant que le backend tourne : les dernières écritures peuvent être dans le fichier `-wal`. Arrêtez le backend, ou utilisez l'export de l'admin.

### Sauvegarde à froid des volumes

En cas de restauration ZIP interrompue, suivez d’abord la [reprise hors ligne](#reprise-hors-ligne-après-une-interruption). Ne suivez pas l’invite de redémarrage du script ci-dessous.

Copie complète de la base et des photos, backend arrêté. Le site est indisponible pendant la copie.

Protégez l’archive comme une donnée confidentielle. La copie de tout le volume de base inclut, dès la première publication, le fichier caché `.carta-restore.key` avec `backups/`. Conservez-les ensemble avec les droits du compte du backend. Une collecte de fichiers SQLite ou un export ZIP ne sauvegarde pas cette clé.

Ne devinez pas les noms des volumes : avec un nom erroné, `docker run -v` crée un volume vide et le copie sans erreur. Le script ci-dessous part du conteneur de cette installation et copie ce qui y est réellement monté, que ce soit un volume Docker (`volume`) ou un dossier de l'hôte (`bind`). Enregistrez-le sur la machine qui exécute Docker, sous le nom `carta-cold-backup.sh`, dans le dossier du fichier compose :

```sh
#!/bin/sh
# Cold copy of the database and the photos of one Carta Cocktail installation.
set -eu
umask 077
COMPOSE=docker-compose.prod.yml   # your compose file
DB_FILE=carta_cocktail.db         # the file named by DATABASE_URL

fail() { echo "ERROR: $*" >&2; exit 1; }

# "volume <name>" or "bind <host folder>" mounted on $1. Shows no environment variable.
source_of() {
  docker inspect -f "{{range .Mounts}}{{if eq .Destination \"$1\"}}{{.Type}} {{if .Name}}{{.Name}}{{else}}{{.Source}}{{end}}{{end}}{{end}}" "$BACKEND"
}

check_source() {
  case "$2" in
    "volume "?*) docker volume inspect "${2#volume }" >/dev/null || fail "volume not found for $1" ;;
    "bind "?*) [ -d "${2#bind }" ] || fail "host folder not found for $1: ${2#bind }" ;;
    *) fail "no volume or host folder is mounted on $1" ;;
  esac
}

IDS=$(docker compose -f "$COMPOSE" ps -a -q carta-cocktail-backend)
# shellcheck disable=SC2086 # one container ID per word
set -- $IDS
[ $# -eq 1 ] || fail "expected one backend container, found $#"
BACKEND=$1
DATA=$(source_of /app/data)
PHOTOS=$(source_of /app/uploads)
check_source /app/data "$DATA"
check_source /app/uploads "$PHOTOS"

docker inspect -f 'Container: {{.Name}}
Folder:    {{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$BACKEND"
echo "Database:  $DATA"
echo "Photos:    $PHOTOS"
printf 'Copy this installation? Its backend will stop. [y/N] '
read -r ANSWER || true
[ "$ANSWER" = y ] || fail "nothing was stopped or copied"

DEST="$PWD/carta-cold-$(date +%Y%m%d-%H%M%S)"
mkdir "$DEST"   # stops here rather than overwrite an earlier copy
finish() {
  STATUS=$?
  [ "$STATUS" -eq 0 ] || echo "FAILED: do not rely on $DEST" >&2
  echo "If the backend is stopped, start it again with: docker start $BACKEND"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM

docker stop "$BACKEND" >/dev/null
# Takes the mounts of the container itself, read-only: no name to type
docker run --rm --volumes-from "$BACKEND:ro" -v "$DEST":/backup alpine sh -ec '
  tar czf /backup/db.tgz -C /app/data .
  tar czf /backup/uploads.tgz -C /app/uploads .'

# Reads both archives to the end, then looks for the database itself
tar tzf "$DEST/db.tgz" >/dev/null
tar tzf "$DEST/uploads.tgz" >/dev/null
HEADER=$(tar xzOf "$DEST/db.tgz" "./$DB_FILE" | head -c 15)
[ "$HEADER" = "SQLite format 3" ] || fail "$DB_FILE is missing or is not a SQLite database"
COUNT=$(tar tzf "$DEST/uploads.tgz" | grep -c '[^/]$' || true)
echo "Copy checked: $DEST (database found, files in the photo folder: $COUNT)"
```

Puis lancez-le depuis ce dossier :

```bash
sh carta-cold-backup.sh
```

1. **Avant de répondre `y`**, vérifiez que le conteneur, le dossier et les deux sources affichés sont ceux de l'installation à sauvegarder. Si vous lancez Compose avec `-p`, donnez le même nom au script, par exemple `COMPOSE_PROJECT_NAME=monbar sh carta-cold-backup.sh`.
2. **Attendez la ligne `Copy checked`.** Sans elle, la copie n'est pas utilisable. Elle montre que les deux archives se lisent et que la base est présente, pas que son contenu est intact : pour le savoir, [testez la restauration](#tester-une-restauration). `0` fichier de photo est normal seulement si aucun cocktail n'a de photo.
3. **Copiez le dossier `carta-cold-…` hors de la machine.** Il contient `db.tgz` et `uploads.tgz`. Chaque lancement crée un nouveau dossier et ne remplace aucune copie précédente.
4. **Redémarrez le backend** avec la commande `docker start` affichée à la fin, ou continuez la mise à jour.

### Restauration à froid des volumes

Si une restauration ZIP a été interrompue, [préservez d’abord les deux volumes et examinez des duplicatas](#reprise-hors-ligne-après-une-interruption). N’exécutez pas les commandes ci-dessous sur les originaux à examiner.

> **Attention : destructif.** Ces commandes effacent tout le contenu des deux volumes ou dossiers (base, copies `backups/`, photos) avant d'y extraire les archives. Ce qui a été saisi depuis la sauvegarde est perdu.

- **Pour un essai**, commencez par [Tester une restauration](#tester-une-restauration), qui crée une installation séparée et dit quand revenir ici.
- **Pour restaurer vraiment une instance**, lancez les commandes depuis son dossier, avec son nom de projet habituel. Si ses conteneurs n'existent plus, ou sur une nouvelle machine, créez-les d'abord avec `docker compose -f docker-compose.prod.yml up --no-start`. N'utilisez jamais cette commande pour préparer un essai.

1. Indiquer le dossier de la copie, puis afficher ce qui est monté dans le backend. Continuer seulement si `/app/data` et `/app/uploads` montrent les volumes ou les dossiers à remplacer :

   ```bash
   BACKUP="$PWD/carta-cold-20261224-150000"
   BACKEND=$(docker compose -f docker-compose.prod.yml ps -a -q carta-cocktail-backend)
   docker inspect -f '{{.Name}}{{range .Mounts}}{{println}}{{.Destination}}: {{.Type}} {{if .Name}}{{.Name}}{{else}}{{.Source}}{{end}}{{end}}' "$BACKEND"
   ```

2. Arrêter le backend et remettre les deux archives :

   ```bash
   docker stop "$BACKEND" &&
   docker run --rm --volumes-from "$BACKEND" -v "$BACKUP":/backup:ro alpine sh -ec '
     [ -d /app/data ]
     [ -d /app/uploads ]
     tar tzf /backup/db.tgz | grep -x ./carta_cocktail.db
     tar tzf /backup/db.tgz >/dev/null
     tar tzf /backup/uploads.tgz >/dev/null
     find /app/data /app/uploads -mindepth 1 -delete
     tar xzf /backup/db.tgz -C /app/data
     tar xzf /backup/uploads.tgz -C /app/uploads
     echo "Restore complete"'
   ```

   Si le backend ne s'arrête pas, rien d'autre n'est lancé. Les contrôles passent avant l'effacement : si un montage ou une archive manque, ou si une archive est abîmée, la commande s'arrête sans rien effacer. Attendez `Restore complete` avant de continuer.

Pour des archives `db-….tgz` et `uploads-….tgz` faites avec une version précédente de ce guide, copiez-les d'abord dans un dossier vide sous les noms `db.tgz` et `uploads.tgz`.

La base revient avec le mot de passe admin et l’état de révocation des sessions au moment de la sauvegarde. Des sessions révoquées depuis pourraient redevenir valides. [Changez `JWT_SECRET`](#rotation-de-jwt_secret) avant de redémarrer avec `docker compose -f docker-compose.prod.yml up -d --wait`, puis révoquez les jetons d’API rétablis. Conservez la clé des [copies avant restauration](#copies-avant-restauration) issue de la même archive.

L'archive restaure les fichiers avec leur propriétaire d'origine (uid 1000). Une sauvegarde faite avant v1.12.0 contient des fichiers de root : donnez-les à l'uid 1000 avant de démarrer, comme dans la [section v1.12.0 d'`UPGRADING.md`](../UPGRADING.md#v1120).

### Tester une restauration

Cet essai vaut pour un ZIP comme pour une copie à froid. Il se fait sur une installation séparée, avec des volumes jetables, et ne remplace rien sur l'instance en service. Une archive qui se lit jusqu'au bout peut contenir une base abîmée ou des photos illisibles : seul un essai le montre.

Ne préparez pas cette installation à la main. Compose reconnaît une installation à son nom de projet, souvent tiré du nom du dossier. Avec le même nom, `up` ou `up --no-start` reprend les conteneurs et les volumes de la production, même depuis un autre dossier. Le script ci-dessous crée un projet au nom unique, à partir du fichier compose publié et non du vôtre. Il ne reprend ni votre `.env`, ni vos noms de conteneurs, ni vos chemins.

1. Sur la machine de production, enregistrez le script sous le nom `carta-restore-test.sh` dans le dossier du fichier compose en service :

   ```sh
   #!/bin/sh
   # Creates a separate and empty installation to test a restore.
   # It starts nothing, copies no data and only reads the installation in service.
   set -eu
   umask 077
   VERSION=1.24.0                         # version in service, 1.24.0-rc.1 for example
   PORT=8081                              # free port, published on this machine only
   PROD_COMPOSE=docker-compose.prod.yml   # empty on a machine without Carta Cocktail

   SERVICE=carta-cocktail-backend
   TEST="carta-restore-test-$(date +%Y%m%d-%H%M%S)"

   fail() { echo "ERROR: $*" >&2; exit 1; }
   source_of() { # container, folder in the container
     docker inspect -f "{{range .Mounts}}{{if eq .Destination \"$2\"}}{{.Source}}{{end}}{{end}}" "$1"
   }

   PROD_DATA=none
   PROD_PHOTOS=none
   if [ -n "$PROD_COMPOSE" ]; then
     PROD=$(docker compose -f "$PROD_COMPOSE" ps -a -q "$SERVICE")
     case "$PROD" in '' | *[!0-9a-f]*) fail "expected one backend in service" ;; esac
     PROD_DATA=$(source_of "$PROD" /app/data)
     PROD_PHOTOS=$(source_of "$PROD" /app/uploads)
     [ -n "$PROD_DATA" ] || fail "nothing is mounted on /app/data in service"
     [ -n "$PROD_PHOTOS" ] || fail "nothing is mounted on /app/uploads in service"
   fi

   USED=$(docker ps -a -q --filter "name=$TEST" &&
     docker volume ls -q --filter "name=$TEST" &&
     docker network ls -q --filter "name=$TEST")
   [ -z "$USED" ] || fail "the project $TEST already exists"
   CODE=0
   curl -s -o /dev/null --noproxy '*' --max-time 5 "http://127.0.0.1:$PORT/" || CODE=$?
   [ "$CODE" -eq 7 ] || fail "port $PORT is not free"   # 7: connection refused

   mkdir "$HOME/$TEST"
   cd "$HOME/$TEST"
   curl -fsSLo published.yml "https://raw.githubusercontent.com/Lulu300/carta-cocktail/v$VERSION/docker-compose.prod.yml"
   sed -e "s|\(carta-cocktail/[a-z]*\):latest|\1:$VERSION|" \
     -e "s|\"80:8080\"|\"127.0.0.1:$PORT:8080\"|" published.yml > docker-compose.prod.yml
   for LINE in "carta-cocktail/backend:$VERSION" "carta-cocktail/frontend:$VERSION" "\"127.0.0.1:$PORT:8080\""; do
     grep -qF "$LINE" docker-compose.prod.yml || fail "unexpected compose file: $LINE is missing"
   done
   SECRET=$(openssl rand -hex 32)
   PASSWORD=$(openssl rand -hex 12)
   printf 'JWT_SECRET=%s\nADMIN_EMAIL=test@example.test\nADMIN_PASSWORD=%s\n' "$SECRET" "$PASSWORD" > .env

   docker compose -p "$TEST" -f docker-compose.prod.yml up --no-start
   BACKEND=$(docker compose -p "$TEST" -f docker-compose.prod.yml ps -a -q "$SERVICE")
   MOUNTS=$(docker inspect -f '{{range .Mounts}}{{.Type}} {{.Name}} {{.Destination}}{{println}}{{end}}' "$BACKEND")
   for MOUNT in "volume ${TEST}_db-data /app/data" "volume ${TEST}_uploads /app/uploads"; do
     echo "$MOUNTS" | grep -qxF "$MOUNT" || fail "do not use $TEST: expected $MOUNT"
   done
   TEST_DATA=$(source_of "$BACKEND" /app/data)
   TEST_PHOTOS=$(source_of "$BACKEND" /app/uploads)
   for SOURCE in "$TEST_DATA" "$TEST_PHOTOS"; do
     if [ "$SOURCE" = "$PROD_DATA" ] || [ "$SOURCE" = "$PROD_PHOTOS" ]; then
       fail "do not use $TEST: it shares $SOURCE with the installation in service"
     fi
   done

   cat <<END
   In service, /app/data:    $PROD_DATA
   In service, /app/uploads: $PROD_PHOTOS
   Test, /app/data:          $TEST_DATA
   Test, /app/uploads:       $TEST_PHOTOS

   Test installation ready, not started. Run its commands from its folder, always with -p:
     cd "$HOME/$TEST"
     docker compose -p $TEST -f docker-compose.prod.yml up -d --wait
   Address: http://localhost:$PORT/login (email and password in its .env)
   For a cold copy, before the start: BACKEND=$BACKEND
   To delete the test and its volumes:
     docker compose -p $TEST -f docker-compose.prod.yml down -v
   END
   ```

2. Réglez `VERSION` et `PORT` en tête du script, puis lancez-le. Si vous lancez la production avec `-p`, donnez son nom comme pour la copie à froid (`COMPOSE_PROJECT_NAME=monbar sh carta-restore-test.sh`).

   ```bash
   sh carta-restore-test.sh
   ```

   Continuez seulement s'il affiche `Test installation ready`, et si les deux sources du test diffèrent de celles de la production. En cas d'erreur, ne restaurez rien.

3. Restaurez la sauvegarde **dans l'installation d'essai**, avec les commandes affichées, sans jamais retirer `-p` :

   - **ZIP** : lancez la commande `up`, ouvrez l'adresse affichée et connectez-vous avec l'email et le mot de passe du `.env` de l'essai. Fermez les onglets de l'admin en service. Vérifiez le port dans la barre d'adresse, puis restaurez le ZIP dans Paramètres > Sauvegarde & Restauration.
   - **Copie à froid** : avant la commande `up`, suivez les deux étapes de la [restauration à froid](#restauration-à-froid-des-volumes). Donnez à `BACKUP` le chemin complet de la copie, et remplacez la ligne `BACKEND=` par celle que le script a affichée. Le nom du conteneur et ceux des volumes doivent commencer par `carta-restore-test-`. Si la production utilise `CARTA_UID` et `CARTA_GID`, ajoutez les mêmes valeurs au `.env` de l'essai. Lancez ensuite la commande `up`.

   Le port n'est ouvert que sur la machine elle-même. Depuis un autre poste, passez par un tunnel, par exemple `ssh -L 8081:127.0.0.1:8081 utilisateur@serveur`.

4. Connectez-vous avec le compte de la sauvegarde, puis vérifiez les recettes, les cartes et les photos.
5. Supprimez l'essai avec la commande `down -v` affichée. C'est la seule installation où `-v` est permis : vérifiez que la commande contient `-p carta-restore-test-…`. Supprimez ensuite son dossier, qui contient des secrets.

## Sauvegarde et restauration depuis l'admin

Dans Paramètres > Sauvegarde & Restauration (Settings > Backup & Restore) :

- **Exporter la sauvegarde** prépare un ZIP avec un cliché cohérent de la base et les photos. Le backend reste disponible. Évitez les modifications de photos pendant la copie.
- **Restaurer une sauvegarde** remplace la base et les photos par celles du ZIP. Le backend régénère ensuite en arrière-plan les copies réduites manquantes (WebP pour la carte, JPEG pour les aperçus de liens). La carte affiche la photo principale en attendant. Les anciens ZIP, avec ou sans ces copies, restent lisibles dans les limites ci-dessous.

> **Opération destructive.** La restauration remplace **toutes** les données et photos actuelles. Avant de lancer l’import, conservez hors des volumes une sauvegarde complète avec les photos et [testez sa restauration](#tester-une-restauration) sur une installation séparée.

**Réservez les deux volumes à un seul backend Carta**, avec ou sans WAL. Avant l’export de précaution et l’import, suspendez les scripts et tâches planifiées. Fermez toutes les connexions directes à la base, même inactives. Empêchez les autres programmes de rouvrir la base, ses journaux (`-journal`, `-wal`, `-shm`) ou les photos, y compris automatiquement. Maintenez cette exclusivité pendant toute la restauration, les contrôles et la reprise. Si vous ne pouvez pas l’assurer, reportez l’import.

Le backend vise à conserver [les dix dernières copies valides de la base remplacée](#copies-avant-restauration) dans `/app/data/backups/`. Si les contrôles de suppression échouent, le dossier peut en contenir davantage. Ces copies ne contiennent aucune photo. Elles conservent les écritures de Carta terminées depuis l’export, mais peuvent omettre une écriture validée par un programme externe. Le contrôle des verrous est ponctuel. Un tiers qui intervient ensuite peut perdre ses modifications ou endommager la base restaurée, même si le serveur répond 200.

- Une fois le ZIP reçu et la restauration engagée, l’API refuse les nouvelles écritures, y compris les photos (HTTP 503). Un outil MCP qui tente de modifier des données renvoie ce code dans son résultat d’erreur. Les opérations déjà acceptées se terminent sur l’ancienne base, même si le client se déconnecte.
- La carte publique, les lectures de l’admin et les photos restent accessibles pendant la préparation. Cela comprend l’export groupé de cocktails et les aperçus d’import de cocktails et de bouteilles. Les jetons en lecture seule restent limités à GET et HEAD sur l’API REST. Confirmer un import est une écriture.
- Le remplacement de la base et des photos suspend aussi les lectures, y compris `/api/health` (HTTP 503). Les requêtes reprennent après reconnexion à la base restaurée ou rétablie et levée du [témoin de restauration](#reprise-hors-ligne-après-une-interruption). Pendant toute la restauration, le backend répond HTTP 409 à toute autre demande de restauration ou d’export de sauvegarde.
- Une restauration réussie termine toutes les sessions, y compris celle qui l'a lancée. Reconnectez-vous avec l'email et le mot de passe enregistrés dans la sauvegarde.
- Une sauvegarde ne contient aucun [jeton d'API](#jetons-dapi-scripts-et-clients-mcp). Une restauration réussie les supprime tous. Recréez ensuite ceux de vos scripts.
- Une sauvegarde dont la base vient d'une version plus récente (migration inconnue de la version installée) est refusée : mettez d'abord l'application à jour. Une sauvegarde d'une version plus ancienne peut demander un redémarrage du backend (quand son schéma est plus ancien ; l'interface l'indique) : voir [UPGRADING › "Restoring a backup from an older version"](../UPGRADING.md#restoring-a-backup-from-an-older-version).

Pour exporter ou restaurer via l'API, utilisez le jeton de session renvoyé par `POST /api/auth/login`. Appelez `GET /api/backup/export` pour l'export et `POST /api/backup/import` (champ multipart `backup`) pour la restauration. Les jetons d'API ne donnent pas accès à ces routes, car la sauvegarde contient le hash du mot de passe admin.

### Copies avant restauration

**Rupture de format. Avant la mise à niveau**, gardez les deux images épinglées à la même version exacte déjà vérifiée. Faites une sauvegarde à froid contrôlée des deux volumes. Service arrêté, archivez hors de `backups/` les copies manuelles, les historiques invérifiables et tout objet d’origine incertaine. Sous un nom historique réservé, une copie manuelle de même schéma peut être indiscernable d’un ancien recours. Ne laissez dans cet espace que les copies automatiques identifiées.

**Adaptez les scripts de collecte avant de changer de version.** Le seul ancien format établi est le fichier plat `pre-restore-AAAAMMJJ-HHMMSSmmm.db` sans suffixe. Les fichiers plats suffixés et les dossiers `.copy/` sans preuve ne sont pas reconnus comme des sauvegardes automatiques. Préservez-les à part. Pour chaque génération `pre-restore-AAAAMMJJ-HHMMSSmmm[-NNNNNN].v1.copy/`, exigez exactement `copy.db`, le dossier vide `complete/` et un unique dossier vide `owner-<32 chiffres hexadécimaux>-<64 chiffres hexadécimaux>/`. Ignorez les liens et les dossiers incomplets ou enrichis. Copiez le dossier complet, y compris les dossiers vides, sans ouvrir l’original dans SQLite. Cette vérification de forme ne certifie pas l’origine. Le marqueur indique la publication de la copie, indépendamment de l’issue de l’import.

**Stockage.** Le compte du backend doit pouvoir lister `backups/`, ses sous-dossiers et les marqueurs, y créer exclusivement des fichiers et des dossiers privés et relire immédiatement les noms et données après fermeture. Utilisez un répertoire ordinaire sans montage imbriqué. Sur SMB ou NFS, conservez `SQLITE_WAL=false`. Aucune création de lien physique n’est nécessaire pour restaurer ou faire tourner les nouvelles générations.

Réservez les chemins au backend **depuis la création des copies, même à l’arrêt et entre deux exécutions**. Empêchez tout autre programme ou compte de déplacer, remplacer ou lier ces fichiers. Sans décompte fiable, le stockage doit empêcher les liens physiques ou l’isolation doit empêcher l’ajout d’un autre nom. Les permissions demandées par Carta ne suffisent pas à démontrer cette isolation. Si un alias extérieur et le changement de métadonnées sont tous deux masqués, aucun contrôle du dossier ne les distingue d’un fichier ordinaire. Si ces conditions manquent, reportez la mise à niveau et utilisez un emplacement réservé ou un support offrant ces garanties.

**Publication.** Carta ferme la base puis réserve sans écrasement un dossier `pre-restore-AAAAMMJJ-HHMMSSmmm.v1.copy/`. La copie exclusive `copy.db` doit correspondre à la base fermée. Carta inscrit une preuve d’origine dans le nom du dossier vide `owner-…/` puis publie par création exclusive du dossier vide `complete/`. Avant remplacement, Carta compare de nouveau les octets par empreinte SHA-256. Un changement d’inode ou d’horodatage seul ne refuse pas la restauration. Le calcul lit la source une fois et la copie deux fois en plus de la copie elle-même, pendant la bascule. Ne déduisez pas de ces contrôles une garantie de persistance après une coupure de courant.

**Preuve d’origine.** Chaque génération porte un identifiant aléatoire et un code HMAC-SHA-256 qui lie cet identifiant au nom exact et à l’empreinte des données. La clé aléatoire de 32 octets est propre à l’installation et indépendante de `JWT_SECRET`. Carta la crée exclusivement, avec une somme de contrôle, dans `.carta-restore.key` à côté de la base, hors de `backups/`. Gardez les volumes de base et de photos séparés. Réservez ce fichier au compte du backend (mode demandé `0600`, droits équivalents à vérifier sur un partage). Ne communiquez jamais la clé ni son contenu aux collecteurs.

**Perte ou panne de la clé.** Avant tout nouvel import, arrêtez le service et préservez l’état des volumes. Préférez la restauration d’une sauvegarde à froid vérifiée contenant la clé et les générations de la même installation au même instant. Une clé présente mais illisible, tronquée, altérée ou liée peut empêcher la préparation du recours. Ne l’écrasez pas. Si elle a disparu, seule une nouvelle publication peut créer une clé neuve. Les anciennes preuves resteront alors invérifiables et les copies intactes hors quota. Si aucune reprise cohérente n’est possible, archivez séparément les anciens recours et tout reste de clé sous accès restreint avant de repartir. Ne reconstituez jamais de preuve. En cas de divulgation, isolez le volume et ne vous fiez plus aux preuves de cette clé.

La preuve durable ne dépend ni des numéros de fichier ni des dates. Une renumérotation seule entre imports, même sans redémarrage, n’empêche pas la rotation. Dans le même processus, si les dates de la copie **et** de son dossier changent depuis la publication, Carta conserve cette génération hors quota par précaution. Pendant le contrôle et le retrait, les identités doivent rester cohérentes. Une substitution à octets, emplacement et preuve identiques peut être indétectable après redémarrage ou si le support masque les modifications. L’isolement permanent reste indispensable.

Après reconnexion réussie et retrait du témoin de restauration, les lectures et écritures ordinaires reprennent. Si les contrôles le permettent, Carta garde les **dix copies valides les plus récentes** et supprime les plus anciennes en commençant par la plus vieille. Jusqu’à la fin de la rotation, Carta refuse les autres imports et exports de sauvegarde (HTTP 409) avant authentification et avant toute écriture du ZIP sur disque par le backend. Les contrôles SQLite synchrones peuvent ralentir les requêtes, y compris la santé. La réponse de l’import et la régénération des miniatures attendent la fin du contrôle. Une restauration échouée ne lance aucune purge. Une copie déjà publiée reste disponible pour le retour arrière et pourra entrer dans la rotation au prochain succès.

- Le tri commun utilise la date UTC valide du nom puis le numéro, indépendamment de la date de modification. Pour la même milliseconde, les suffixes `-000001` à `-999999` précèdent l’extension. Ainsi `pre-restore-20261229-080000500-000001.v1.copy/copy.db` suit `pre-restore-20261229-080000500.db`. Seule une égalité entre deux copies validées suspend la purge. Un homonyme incomplet reste protégé sans empêcher le tri.
- Carta dépasse le dernier numéro déjà présent pour cette milliseconde dans tous les formats, y compris les dossiers incomplets. Elle écarte les noms occupés et les annexes de l’ancien fichier. Même une entrée douteuse portant le suffixe `-999999` épuise les numéros de cet instant. La tentative échoue avant remplacement, même si des numéros antérieurs sont libres.
- Au-delà de dix noms admissibles, Carta vérifie les générations `.v1.copy` sans exiger de création de lien ni d’inode non nul. Un décompte nul, absent ou constamment à un ne prouve pas l’absence d’alias. Si un autre nom visible dans `backups/` ou une base de dossier `.copy/` révèle le même inode non nul sur le même support qu’un candidat autonome, Carta suspend la purge.
- Lors de la préparation du recours, Carta contrôle séparément la clé et la nouvelle copie par leur chemin et sur le fichier ouvert, avant le marqueur puis avant la bascule. **Plus d’un lien signalé sur l’une ou l’autre bloque la restauration avant remplacement**, dès le premier import comme lors de la réutilisation de la clé. Un décompte nul ou absent ne déclenche pas ce refus.
- Sur une ancienne copie, un signal multiple même transitoire écarte le fichier du décompte ou arrête la purge. Si le signal apparaît à la dernière lecture de la preuve, après retrait de `complete/`, Carta laisse la base et sa preuve sur place et interrompt les suppressions suivantes. La restauration reste acquise. Traitez ce dossier comme une suppression interrompue.
- Pour les seuls fichiers plats historiques sans suffixe, Carta exige en plus un inode exploitable, un décompte individuel à un et un essai cohérent sur un fichier vide du même volume (un, deux puis un lien). Carta n’effectue cet essai que si au moins un fichier plat satisfait déjà les contrôles individuels. L’essai ne certifie ni l’origine ni chaque fichier. S’il échoue, les anciens objets restent intacts hors quota sans évincer les nouvelles générations. Ils ne reçoivent jamais de preuve rétroactive. Le dossier peut alors contenir plus de dix bases au total. Contrôlez l’espace et archivez séparément les anciens recours, service arrêté.
- Carta examine uniquement les fichiers ordinaires sans autre lien physique ni annexe `-wal`, `-shm` ou `-journal`. SQLite contrôle un duplicata à la fois dans un dossier temporaire privé du backend. Aucun journal n’est créé ni rejoué auprès des originaux. La taille doit correspondre aux pages SQLite, `integrity_check` doit répondre `ok` et `foreign_key_check` ne signaler aucune violation.
- Sans historique Prisma, la référence est le socle `0_init` avec ses 15 tables et ses six contraintes d’unicité. Avec un historique, les migrations terminées et non annulées doivent former une suite connue depuis `0_init`, sans trou ni doublon. Une tentative annulée est ignorée. La copie reste hors quota si l’historique est inexploitable, si aucune migration n’est appliquée ou si une tentative inachevée reste ouverte. Il en va de même si une colonne comme `User.tokenVersion` manque malgré la migration déclarée.
- Carta reconstruit en mémoire les schémas nécessaires à partir des seuls scripts livrés dans `prisma/migrations`, chacun au plus une fois par rotation. Le contrôle porte sur les tables ordinaires, colonnes, types, nullabilité, clés primaires, références entre colonnes et unicités. Chaque unicité doit porter sur la même table, le groupe complet de colonnes et les mêmes règles de comparaison. Un index partiel ne suffit pas. Le nom de l’index et l’ordre des colonnes sont libres.
- Avec historique, Carta écarte les conflits avec les ajouts en attente, même après annulation. Elle vérifie les noms encore occupés au moment où le script doit créer une table ou un index, par exemple `new_Category` ou `Category_type_idx`. Un index supprimé avant sa recréation avec la table reconstruite ou toléré par `IF NOT EXISTS` ne bloque pas ce contrôle. Ne déclarez pas une reconstruction interrompue annulée pour contourner l’échec. Suivez la [procédure de reprise après échec de migration](../README.md#recovering-from-a-failed-migration).
- Sans historique, la présence du socle ne certifie pas la correspondance exacte exigée au démarrage. Le contrôle tolère les ajouts indépendants et ne compare pas toutes les règles SQL, notamment les valeurs par défaut et les actions en cas de suppression. Il ne garantit ni l’exhaustivité des données ni la réussite de la reprise. La validation des ZIP est distincte.
- Les fichiers douteux restent sur place hors quota. Les liens symboliques, dossiers incomplets ou enrichis, ZIP, noms non reconnus et [copies avant migration](#mise-à-jour) échappent à cette rotation. Un lien symbolique ne protège pas sa cible si celle-ci est une ancienne copie admissible. Maintenez l’accès exclusif aux volumes et à leurs chemins pendant toute l’opération.

**En cas d’incident**, vérifiez le journal du backend.

| Message | Suite à donner |
| --- | --- |
| `Pre-restore copy failed before replacement. Check the backups directory.` | La tentative a échoué avant le remplacement. Vérifiez la reprise du service, l’espace libre, les droits, la clé de l’installation, les créations exclusives et l’absence de lien symbolique pour `backups/` avant de réessayer manuellement. |
| `Pre-restore copy failed before replacement. Multiple links reported for the installation key.` | Le stockage signale plusieurs liens sur la clé privée. Préservez la clé et les recours. Suivez la procédure ci-dessous. |
| `Pre-restore copy failed before replacement. Multiple links reported for the new copy.` | Le signal porte sur la nouvelle copie. La base active n’a pas été remplacée. Suivez la même procédure. |
| `Could not withdraw the pre-restore marker. Isolate the generation.` | Le dossier peut encore sembler complet. Suspendez les collectes et les imports. Isolez cette génération hors ligne avant toute reprise. |
| `Restore cleanup failed for the …` | Le nettoyage d’un élément a échoué. Vérifiez séparément le résultat de l’import et les éventuels messages de refus ou d’échec de reprise. Après un succès, ne relancez pas l’import. Suivez les précautions ci-dessous. |
| `Pre-restore retention skipped questionable copies.` | Des candidats restent hors quota. Préservez les originaux avec leurs éventuels journaux. Contrôlez des duplicatas isolés avant tout choix de récupération. |
| `Pre-restore retention skipped unverified historical copies.` | Les anciens formats sont préservés. Vérifiez l’espace et l’isolement des archives historiques. La rotation des nouvelles générations reste possible. |
| `Pre-restore retention failed. Check the backups directory.` | La restauration a abouti. Ne relancez pas l’import pour nettoyer. Vérifiez l’espace et les droits sur le volume et dans le dossier temporaire du backend, le décompte des liens, les éventuels doublons, puis l’accès aux migrations livrées, l’horloge et l’exclusivité du volume. Carta interrompt la purge si la construction de la référence échoue, si une copie validée a changé ou si le tri exclut la copie de recours en cours. |

**Après un avertissement de nettoyage**, traitez les restes comme des données confidentielles. Le message distingue la base préparée (`prepared database`, suffixe `.restore-…`), ses annexes SQLite (`prepared database side file`), les photos préparées ou précédentes (`staged uploads` ou `previous uploads`, dossiers `.restore-…` ou `.pre-restore-…`) et le ZIP reçu dans le temporaire du backend (`uploaded ZIP`). Chaque nettoyage est tenté séparément. Arrêtez le service, préservez les volumes à froid et vérifiez les droits et l’espace disponible. Isolez hors ligne les seuls éléments identifiés avec certitude. Ne les réinjectez pas dans la base active et ne supprimez rien par motif.

**Après un refus pour liens multiples**, ne relancez pas l’import. Aucune purge n’a lieu. Si le signal apparaît après la création de `complete/`, Carta tente de retirer son marqueur vide. Si le retrait échoue et que le dossier reste identifiable, Carta tente d’y créer `rejected/`. Cette entrée supplémentaire exclut la génération. Si aucune modification sûre n’est possible, le marqueur peut subsister et le dossier redevenir admissible si le signal disparaît. Ne vous fiez donc pas à sa seule apparence.

1. Vérifiez la disponibilité et le contenu de la base en service. Suspendez les collectes, arrêtez le backend et tout accès aux volumes. Conservez une sauvegarde à froid confidentielle des deux volumes, avec la clé, les recours, les annexes et les dossiers interrompus. Ne communiquez ni le contenu de la clé ni les données dans les diagnostics.
2. Hors ligne, identifiez la tentative exacte, suffixe compris. Isolez tous les dossiers incertains hors de `backups/`. Faites contrôler les noms liés, droits, montages et décomptes par le responsable du stockage, sans ouvrir l’original dans SQLite. Ne supprimez ni lien ni clé, ne retirez pas `rejected/` et ne fabriquez pas de marqueur pour passer outre.
3. Un faux décompte systématique de deux peut être indiscernable d’un vrai lien. Dans ce cas, gardez les originaux et rétablissez une sauvegarde cohérente vérifiée sur un support adapté, avec les photos séparées, la clé protégée et ses générations vérifiées. Respectez les consignes de reprise à froid et de renouvellement des accès. Confirmez l’isolement et les décomptes sur des fichiers jetables avant de tester la restauration sur une installation isolée. Ne réessayez en service qu’après résolution de la cause.

**Après une interruption**, un dossier sans `complete/` peut provenir d’une préparation interrompue ou d’une suppression partielle. Carta retire d’abord le marqueur, puis la base, la preuve éventuelle et le dossier vide. Un échec arrête la purge. Ne recréez ni marqueur ni preuve. Mettez les restes à l’abri hors de `backups/`, service arrêté, avant examen. Préservez aussi les anciens dossiers provisoires `.pre-restore-…` ou de sonde `.link-check-…` en cas de doute. La prochaine restauration réussie réévalue les copies publiées, y compris le dernier recours, même après un recul de l’horloge. Le redémarrage seul ne nettoie pas le dossier.

**Retour manuel à la base précédente.** Si un import a été interrompu, suivez plutôt la [reprise hors ligne](#reprise-hors-ligne-après-une-interruption). Pour un retour ordinaire, privilégiez une [sauvegarde à froid des deux volumes](#restauration-à-froid-des-volumes) ou un ZIP complet vérifié. Remettre une base à la main contourne les contrôles de l’import ZIP.

1. Arrêtez le backend et les autres accès aux volumes. Sauvegardez à froid l’état actuel. Repérez la génération complète de l’opération visée, **suffixe exact compris**. À date égale, le fichier plat peut provenir d’une opération antérieure.
2. Préservez tous les originaux. Vérifiez sur une installation isolée un duplicata de `copy.db` ou du fichier historique avec ses annexes éventuelles. Contrôlez l’intégrité, les données attendues, la version de Carta et les photos correspondantes. Les copies avant restauration ne contiennent aucune photo.
3. Toujours à l’arrêt, mettez à l’abri la base remplacée avec ses fichiers `-wal`, `-shm` et `-journal`. Ne mélangez jamais leurs états avec le duplicata vérifié. Installez une copie autonome contrôlée au chemin de la base active avec les droits du backend. Conservez `backups/`, `.carta-restore.key` et le plancher de session `.session-floor` applicable. Pour un plancher illisible, suivez [les consignes de reconnexion](../UPGRADING.md#signing-in-after-a-restore).
4. Une base rétablit l’état de révocation des sessions et les empreintes des jetons d’API qui y figuraient. Les JWT eux-mêmes ne sont pas stockés en base. [Renouvelez `JWT_SECRET`](#rotation-de-jwt_secret) avant de rouvrir le service. Au redémarrage, révoquez séparément les jetons d’API, vérifiez le service, les données et les photos avant de rendre l’accès. Si nécessaire, restaurez les photos avec leur base depuis un ZIP complet compatible et vérifié.

### Contrôler la restauration et reprendre après un refus

Après un succès, reconnectez-vous et contrôlez les cartes, les recettes, le stock et les photos avant de relancer vos scripts.

**Violations de clés étrangères (HTTP 400).** Une référence dans la sauvegarde pointe vers un enregistrement absent. La page Paramètres indique le nombre de références rompues. Ce nombre peut dépasser celui des lignes concernées. Carta vérifie uniquement les clés étrangères déclarées dans le schéma de la sauvegarde. Une clé étrangère facultative peut valoir `NULL`. En cas de refus, la base en service, les sessions et les photos restent inchangées.

Conservez le ZIP original intact. Dans un dossier privé et vide, hors des volumes en service, extrayez uniquement `database.db` à partir d’une copie du ZIP. Lancez ces contrôles en lecture seule sur le fichier extrait.

```sh
sqlite3 -readonly database.db 'PRAGMA integrity_check;'
sqlite3 -readonly database.db "SELECT count(*) FROM temp.pragma_foreign_key_check(NULL, 'main');"
```

Le premier contrôle peut renvoyer `ok` même si le second signale des violations. Choisissez une sauvegarde que vous savez saine et pour laquelle les deux contrôles renvoient `ok` et `0`, puis [testez sa restauration sur une installation isolée](#tester-une-restauration). Carta ne répare pas les références rompues lors de la restauration.

**En cas de HTTP 500**, repérez la tentative dans le journal du backend. Le code HTTP seul ne permet pas de savoir si les données ont été remplacées.

**Accès refusé aux migrations.** Si le journal indique `Restore validation failed before replacement: access denied listing migrations (EACCES)` pour cette tentative, le backend n’a pas pu lire la liste des migrations pendant la validation. Il n’a remplacé ni la base ni les photos et n’a révoqué aucune session ni aucun jeton d’API. Faites rétablir les droits de lecture et de traversée du compte du backend sur le dossier des migrations. Vérifiez que Carta garde l’accès exclusif aux volumes, puis **relancez manuellement l’import du même ZIP**. Le serveur ne réessaie pas automatiquement.

**Base occupée.** Ces deux messages identifient un refus immédiat avant tout remplacement de la base ou des photos et avant toute révocation de session par la restauration.

| Mode effectif | Message du backend |
| --- | --- |
| DELETE (sans WAL), écriture déjà réservée | `SQLite restore refused before replacement: the DELETE journal database is busy` |
| WAL, checkpoint bloqué | `SQLite WAL checkpoint could not complete: the database is busy` |

Si l’un de ces motifs est confirmé pour votre tentative, identifiez le programme qui tient le verrou. Laissez sa transaction se terminer, fermez sa connexion et rétablissez l’accès exclusif de Carta. Vérifiez les données en place, y compris les dernières modifications, et actualisez la sauvegarde de précaution si nécessaire. **Relancez ensuite la restauration manuellement.** Le serveur ne réessaie pas automatiquement. Le 503 signalant une base occupée concerne les modifications ordinaires.

**En cas de 500 sans motif identifié ou de coupure de connexion, le résultat reste incertain.** Une déconnexion du navigateur n’arrête pas une restauration engagée. Vérifiez les journaux et l’état du site avant toute nouvelle tentative. Si le journal indique `Restore recovery required` ou, sur une ancienne version, `Restore recovery failed`, passez à la reprise hors ligne.

#### Reprise hors ligne après une interruption

Carta crée un dossier vide à côté de la base **avant** de publier la copie de recours. Il le retire après la bascule des photos et la reconnexion, y compris lors d’un retour vérifié. Tout objet à ce chemin ou tout doute sur son absence bloque chaque démarrage avant ouverture SQLite, rotation, migrations, initialisation et écoute. Le serveur ne rejoue jamais le ZIP.

**Après retrait**, les écritures peuvent déjà avoir repris pendant la rotation, même sans réponse au navigateur. Un arrêt à ce stade permet un redémarrage ordinaire en l’absence d’autre doute. Un avertissement de nettoyage ou des dossiers restants ne justifient aucun retour en arrière.

**En cas de blocage, de paire douteuse ou d’accès direct suspect, même après un 200**, fermez les accès. Arrêtez backend, collecteurs et clients. **Gardez les relances automatiques coupées jusqu’à la réouverture**, y compris sur le remplacement. Ne reprenez aucune commande de démarrage, de suppression ou de nettoyage des autres procédures.

1. **Vérifiez la cible avant toute commande.** Identifiez le projet isolé, son réseau fermé au public, les deux images épinglées à la même version exacte et les droits du compte backend. Contrôlez les sources réelles de `/app/data` et `/app/uploads` sur le remplacement. Elles doivent être distinctes entre elles et des deux originaux.
2. **Conservez les deux volumes intacts.** À froid, copiez ensemble les deux arborescences intégrales sur un support séparé, avec fichiers cachés, dossiers vides, bases, annexes (`-wal`, `-shm`, `-journal`), `backups/`, `.carta-restore.key`, plancher `.session-floor`, témoin, préparations `.restore-…` et réserves `.pre-restore-…`. Gardez séparément sous accès privé le ZIP source et les temporaires avant toute recréation de conteneur. Pendant un retour, la base active peut être absente ou incomplète. Les contrôles ordinaires de copie (`Copy checked`) et d’extraction exigent sa présence. N’écartez aucun reste et ne redémarrez pas pour obtenir cette validation.
3. **Examinez des duplicatas de travail séparés.** Identifiez le recours de la tentative, suffixe exact compris, seulement s’il a été publié. `complete/` atteste cette publication, sans garantir les photos. Sans recours publié, contrôlez d’abord la base d’origine et ses photos sur duplicata, sans sélectionner automatiquement une copie plus ancienne. Une annexe au nom actif peut appartenir à la base déjà déplacée. Ne mélangez jamais les journaux. Si leur attribution reste incertaine, isolez-les et exigez une autre paire saine vérifiée.
4. **Validez la paire du même instant.** Contrôlez la compatibilité des migrations, `PRAGMA integrity_check` (uniquement `ok`), `PRAGMA foreign_key_check` (aucune ligne), les références, les chemins et les octets des photos, sous-dossiers compris, face à une source saine. Vérifiez et préservez les dernières écritures admises après reconnexion, même celles encore dans le WAL. Revenir au ZIP ou à la base précédente pourrait les perdre.
5. **Préparez le remplacement à l’arrêt.** Installez la paire vérifiée avec ses recours, sa clé et le plancher applicable. Ne fabriquez aucune preuve. Si le plancher est illisible, restez à l’arrêt sans le supprimer. Suivez **uniquement les étapes 1 et 2** de la [rotation du secret](#rotation-de-jwt_secret) pour générer un nouveau `JWT_SECRET` et le configurer dans le `.env` du remplacement.
6. **Décidez explicitement sur le seul remplacement vérifié.** Examinez le chemin exact de la base suivi de `.restore-pending` (par exemple `/app/data/carta_cocktail.db.restore-pending`), sans suivre de lien.
   - **Dossier vide identifié** — Retirez uniquement ce dossier avec `rmdir` et confirmez sa disparition.
   - **Absence établie et expliquée** (retrait confirmé ou ancienne version sans témoin) — Ne créez et ne retirez rien. L’absence seule ne valide jamais la paire.
   - **État inconnu** — Si l’absence reste inexpliquée, si la lecture ou le retrait est incertain, ou en présence d’un lien ou d’un objet inattendu, restez bloqué et faites examiner le stockage.
7. **Autorisez deux démarrages isolés seulement après validation.** Recréez le backend avec le nouveau secret, car un simple redémarrage ne le recharge pas. Pour un ancien schéma, utilisez l’entrypoint qui applique les migrations avant le plancher. Sur le réseau fermé, connectez-vous à l’admin, révoquez séparément tous les jetons d’API rétablis dans Paramètres et contrôlez Code Mode. Vérifiez hors cache les réponses réelles, les dernières écritures et les photos servies. Pour le second démarrage, relancez le backend en isolation. Répétez les contrôles et confirmez que les jetons restent révoqués et que Code Mode est conforme. Rouvrez les accès et rétablissez les relances seulement si tout concorde.

La garde est ponctuelle. Elle suppose un seul backend, les mêmes volumes et chemin de base, un stockage à visibilité immédiate et une version qui connaît le témoin. Elle couvre l’arrêt brutal du processus. Elle ne coordonne pas plusieurs processus et ne protège pas contre une coupure de courant, une panne du stockage, un changement de montage, une commande Prisma manuelle ou une ancienne image.

### Photos principales manquantes

L'export compare les noms des photos du cliché SQLite aux fichiers ajoutés au ZIP. La restauration fait le même contrôle sur la base et les fichiers extraits, avant tout remplacement. Chaque nom doit correspondre à un fichier JPG, JPEG, PNG ou WebP directement dans `uploads/`. Une miniature, un lien symbolique ou un homonyme dans un sous-dossier ne suffit pas. Ce contrôle vérifie la présence des fichiers, sans garantir la qualité de chaque image. À la restauration, le site vérifie aussi [l’adresse de chaque photo principale](#adresse-principale-inaccessible-sur-le-volume-cible).

En cas de nom littéral manquant, l'opération s'arrête avec le nombre de fichiers manquants (HTTP 400, `details.missingPhotos`). Aucun ZIP n'est livré. Un import refusé conserve la base, les photos et les sessions en place. Si une photo a changé pendant l'export, relancez-le une fois les modifications terminées. Un fichier qui disparaît au moment de sa lecture peut aussi provoquer un refus HTTP 409.

Si deux noms distincts du ZIP désignent le même fichier sur le volume cible, la restauration s'arrête aussi avant le remplacement (HTTP 400). Par exemple, certains volumes ne distinguent pas `A.jpg` de `a.jpg`. Conservez le ZIP intact. Pour l'extraction hors ligne et le test sur une installation isolée, utilisez un volume qui distingue les deux noms.

1. **Si l'export reste impossible**, préservez le dernier ZIP sain et faites une [copie à froid des deux volumes](#sauvegarde-à-froid-des-volumes). Vérifiez le montage du dossier des photos et les avertissements `[uploads]` au démarrage. Recherchez les originaux dans les copies précédentes.
2. **Si le seul ZIP disponible est incomplet**, conservez-le intact. Sur une machine isolée et uniquement pour une archive de provenance sûre, vérifiez une copie avec `unzip -t` et extrayez-la hors ligne dans un dossier vide et privé. Dans ce dossier, comparez les noms renvoyés par la commande suivante aux fichiers de `uploads/`. Si ce dossier est absent, toutes les photos référencées manquent.

   ```sh
   sqlite3 -readonly database.db 'SELECT DISTINCT imagePath FROM Cocktail WHERE length(imagePath) > 0 ORDER BY imagePath'
   ```

3. Si vous retrouvez les originaux, ajoutez-les sous leur nom exact dans le dossier `uploads/` **de la copie uniquement**. Créez un nouveau ZIP avec `metadata.json`, `database.db` et `uploads/` à la racine. [Testez sa restauration](#tester-une-restauration) sur une installation séparée, puis vérifiez les recettes et les images.
4. Si des originaux restent introuvables, vous pouvez toujours consulter la copie de la base en lecture seule et récupérer séparément les photos ou miniatures disponibles. Gardez cette copie hors ligne. Ne remplacez aucun volume actif par son contenu.

### Adresse principale inaccessible sur le volume cible

**À la restauration, chaque photo principale doit rester accessible à son adresse.** Le contrôle porte à la fois sur le nom enregistré dans la base et sur le fichier demandé par le site. Il s’applique même si le ZIP contient uniquement des fichiers à la racine de `uploads/`. Ajouter ou retirer une note comme `sub/notes.txt` ne change pas cette exigence.

Par exemple, une recette peut avoir pour nom de fichier `COVER.JPG#photo.jpg`. Le site demande `/uploads/COVER.JPG` car le fragment après `#` ne part pas au serveur. Un volume insensible à la casse peut alors servir `cover.jpg`. Sur un volume sensible, la présence du fichier littéral et de `cover.jpg` ne suffit pas. Si `COVER.JPG` manque, la restauration est refusée **avant tout remplacement (HTTP 400)**. La base, les photos, les sessions et les jetons en place restent intacts.

À la racine, la graphie exacte prime. À défaut, le contrôle exige une correspondance unique en tenant compte de la casse ASCII et de la normalisation Unicode du volume de préparation. Un chemin imbriqué demandé doit figurer sous sa graphie exacte. La restauration refuse aussi une cible absente, un fichier caché que le serveur ne sert pas ou une adresse principale impossible à décoder. Une miniature disponible ou une autre image qui prendrait le nom attendu après aplatissement ne suffit pas.

**En cas de refus, gardez le ZIP d’origine et toutes les photos intacts.** N’intervenez pas sur l’instance active. Le [retrait d’une entrée inutilisée](#fichier-de-casse-différente-à-la-place-dune-copie-réduite) et la [réattribution d’une image qui bloque une miniature](#réattribuer-une-photo-encore-servie-sur-une-copie-isolée) ne conviennent pas ici.

### Récupérer sur copie un transfert refusé pour la casse

Cette procédure se limite à l’exemple ci-dessus. Une seule recette porte la référence `COVER.JPG#photo.jpg`. Le JPEG sous ce nom littéral et le JPEG servi depuis `cover.jpg` sont différents. Le script conserve les deux et **ajoute** les octets du second sous `transfert-<id>.jpg` dans un nouveau ZIP. Seule la référence de la recette confirmée change sur la copie. Ne créez jamais un fichier à partir de l’adresse décodée.

1. **Isolez les essais.** Gardez l’export Carta de confiance en lecture seule à part. Relevez son SHA-256 avec `shasum -a 256` suivi du chemin exact. Dans un dossier vide et privé, placez une copie nommée `sauvegarde.zip` et comparez son empreinte. Respectez les [plafonds](#limites-et-récupération), y compris pour le nouveau ZIP. Utilisez des [installations jetables séparées](#tester-une-restauration). Sur la source et la cible, choisissez la même version intégrant le refus de C-117 avant remplacement, avec ou sans sous-dossier. La version d’exemple du script d’essai ne garantit pas cette protection. Vérifiez le comportement réel du volume des photos de chaque essai. Un volume Docker peut différer de celui de l’hôte. Ne partagez aucun chemin avec l’instance active.
2. **Prouvez l’association sur la source insensible à la casse.** Il faut un relevé indépendant et fiable de la recette (identifiant, nom exact, référence et photo attendue) au moment de l’export. Restaurez le duplicata sur l’essai source. Exigez zéro fichier ignoré, ou exactement un pour la note facultative `sub/notes.txt`. Après régénération, comparez le relevé aux recettes restaurées. Enregistrez hors cache le corps du GET principal dans le dossier privé. Adaptez le port à l’essai.

   ```sh
   curl --noproxy '*' -sS -o reponse.jpg -w '%{http_code}' http://127.0.0.1:8081/uploads/COVER.JPG
   ```

   Exigez 200 et le JPEG attendu. [Contrôlez les fichiers sur la source](#contrôler-les-fichiers-sur-la-source) en lecture seule. Relevez séparément les SHA-256 de `reponse.jpg`, de `cover.jpg` et du fichier littéral `COVER.JPG#photo.jpg`. Les deux premiers doivent coïncider et différer du troisième. Conservez ces preuves et relevez pour chaque autre recette sa référence et les empreintes des fichiers et des GET.
3. **Vérifiez le diagnostic sur l’essai cible sensible à la casse.** Le même ZIP doit être refusé avant remplacement. Un message de collision, une ressemblance de noms ou une image ressemblante ne prouvent rien à eux seuls. Au moindre doute sur l’identité, les octets ou la cause du refus, arrêtez-vous.
4. **Préparez un nouveau ZIP hors ligne.** Revenez dans le dossier privé. Enregistrez le [script de transfert](#script-de-transfert) sous `transfert.py` et lancez `python3 -I transfert.py`. Saisissez les valeurs relevées précédemment. Avant de répondre `oui`, ouvrez `litteral.jpg` et `servie.jpg` et vérifiez intégralement les deux JPEG. Le script n’admet que des noms simples ASCII pour les autres photos et, éventuellement, `sub/notes.txt` sans usage pour le site. Vérifiez que cette note peut rester hors du site. Une photo partagée, plusieurs graphies, une autre référence ambiguë, une collision de casse ou Unicode, un nom occupé ou réservé, même pour une miniature absente, imposent l’arrêt. Ne modifiez pas les contrôles.
5. **Testez la copie sur la cible.** Sans le message « Transfert à tester en isolation », ou après toute erreur, abandonnez le résultat. Revérifiez les empreintes de l’original et du duplicata. Sur un nouvel essai du côté cible, restaurez `transfert.zip` par l’import habituel. Exigez zéro fichier ignoré, ou exactement un pour la note, conservée dans les ZIP de départ et de transfert. Après rattrapage, contrôlez les points suivants.

   - Vérifiez les noms et empreintes de **tous** les fichiers attendus, dont les deux JPEG initiaux.
   - Vérifiez chaque identifiant, nom, référence et GET principal. Le GET de `/uploads/transfert-<id>.jpg` doit rendre exactement les octets de `reponse.jpg`.
   - Pour chaque recette, vérifiez aussi les GET et empreintes des deux WebP (`-480.webp`, `-960.webp`) et de l’aperçu JPEG (`-og.jpg`) contre les copies fournies ou régénérées depuis son propre original sur un essai témoin de même version. Une miniature omise à l’export puis recréée depuis le WebP stocké peut différer de celle du premier envoi. Les anciennes copies du fichier littéral ne servent pas de modèle pour la nouvelle photo.

6. **Vérifiez un deuxième transfert.** Exportez cet essai et restaurez le nouvel export sur un autre essai vierge du côté cible. Exigez zéro fichier ignoré (la note ne revient pas). Après régénération, répétez tous les contrôles, y compris les GET et la comparaison octet par octet. Revérifiez le SHA-256 du ZIP initial. À tout écart, arrêtez-vous. Gardez les originaux, les preuves et les photos à l’abri. Cette procédure ne remplace jamais l’instance active.

#### Contrôler les fichiers sur la source

Pour l’étape 2, enregistrez ce script sous `identite.py` dans le dossier privé, hors du volume des photos. Les deux scripts utilisent Python 3.9 ou ultérieur. Dans ce dossier, exécutez `CONTROLE="$PWD/identite.py"`. Dans le même terminal, placez-vous à la racine du dossier des photos de **l’essai source**, sans écriture en cours, puis lancez `python3 -I "$CONTROLE"`. Ne travaillez pas sur une extraction du ZIP ni sur le volume actif.

Le script lit les noms réellement inscrits dans le répertoire, puis examine les trois chemins fixes sans suivre les liens symboliques. Il affiche pour chacun l’appareil, l’inœud et le nombre de liens. Seule l’entrée `cover.jpg` doit correspondre aux deux graphies de casse. Les deux chemins doivent désigner le même fichier ordinaire, distinct du fichier littéral, avec un seul lien par fichier. À la moindre erreur ou sans « Identité vérifiée », arrêtez-vous.

```python
import os, stat

def identity(name):
    info = os.lstat(name)
    print(name, info.st_dev, info.st_ino, info.st_nlink)
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise SystemExit("Arrêt. Fichier non ordinaire ou plusieurs liens.")
    return info.st_dev, info.st_ino

try:
    entries = os.listdir(".")
    literal = "COVER.JPG#photo.jpg"
    for name in ("cover.jpg", literal):
        if [n for n in entries if n.casefold() == name.casefold()] != [name]:
            raise SystemExit("Arrêt. Graphie absente, différente ou multiple.")
    served = identity("cover.jpg")
    if identity("COVER.JPG") != served or identity(literal) == served:
        raise SystemExit("Arrêt. Identité incohérente.")
except OSError as error:
    raise SystemExit(f"Arrêt. {error}")
print("Identité vérifiée")
```

#### Script de transfert

```python
from copy import copy
from hashlib import sha256
from pathlib import Path
import re, sqlite3, stat, zipfile

def check(ok):
    if not ok:
        raise SystemExit("Arrêt. Gardez le ZIP initial et les photos, abandonnez la copie.")

def digest(data):
    return sha256(data).hexdigest()

def inventory(z):
    items = z.infolist()
    check(len(items) <= 5000 and sum(i.file_size for i in items) <= 500 * 1024**2)
    check(len(items) == len({i.filename.lower() for i in items}))
    for i in items:
        check(i.filename.isascii() and i.filename == i.orig_filename)
        check(not i.is_dir() or i.file_size == 0)
        kind = stat.S_IFMT(i.external_attr >> 16)
        check(kind in (0, stat.S_IFDIR if i.is_dir() else stat.S_IFREG))
    return {i.filename: digest(z.read(i)) for i in items}

def save(name, data):
    with open(name, "xb") as f:
        f.write(data)
    check(Path(name).read_bytes() == data)

def rows(db):
    return db.execute("SELECT id, name, imagePath FROM Cocktail ORDER BY id").fetchall()

def family(photo):
    stem = photo.rsplit(".", 1)[0]
    return {photo, stem + "-480.webp", stem + "-960.webp", stem + "-og.jpg"}

original = Path("sauvegarde.zip")
check(original.stat().st_size <= 200 * 1024**2)
initial = digest(original.read_bytes())
check(input("SHA-256 du ZIP original ? ") == initial)
literal, served = "COVER.JPG#photo.jpg", "cover.jpg"
simple = re.compile(r"[a-z0-9_-][a-z0-9._-]*\.(jpg|jpeg|png|webp)", re.I | re.ASCII)
with zipfile.ZipFile(original) as z:
    expected = inventory(z)
    check({"database.db", "metadata.json"} <= expected.keys())
    note = {"uploads/sub/", "uploads/sub/notes.txt"}
    check("uploads/sub/" not in expected or "uploads/sub/notes.txt" in expected)
    files = expected.keys() - note - {"database.db", "metadata.json"}
    names = {n.removeprefix("uploads/") for n in files if n.startswith("uploads/")}
    check(len(names) == len(files) and {literal, served} <= names)
    check(all(simple.fullmatch(n) or n in family(literal) for n in names))
    save("travail.db", z.read("database.db"))
    db = sqlite3.connect("travail.db")
    db.execute("PRAGMA trusted_schema=OFF")
    check(db.execute("PRAGMA encoding").fetchone()[0] == "UTF-8")
    check(db.execute("PRAGMA journal_mode=DELETE").fetchone()[0] == "delete")
    check(not db.execute("SELECT 1 FROM sqlite_master WHERE type='trigger'").fetchall())
    before = rows(db)
    targets = [(i, name) for i, name, photo in before if photo == literal]
    check(len(targets) == 1)
    target, title = targets[0]
    check(type(target) is int and target > 0 and title.strip() and title.isprintable())
    check(input("Identifiant relevé ? ") == str(target))
    check(input("Nom exact relevé ? ") == title)
    new = "transfert-" + str(target) + ".jpg"
    refs = [p for _, _, p in before if p is not None and p != literal]
    check(all(p in names and simple.fullmatch(p) for p in refs))
    present = {n.lower(): n for n in names}
    reserved = set()
    for photo in [literal, served, *refs, new]:
        for name in family(photo):
            key = name.lower()
            check(key not in reserved and present.get(key, name) == name)
            check(photo != new or key not in present)
            reserved.add(key)
    stored = z.read("uploads/" + literal)
    photo_bytes = z.read("uploads/" + served)
    check(stored != photo_bytes)
    check(all(data.startswith(b"\xff\xd8\xff") for data in (stored, photo_bytes)))
    check(input("SHA-256 du fichier littéral ? ") == digest(stored))
    check(input("SHA-256 du GET source ? ") == digest(photo_bytes))
    check(Path("reponse.jpg").read_bytes() == photo_bytes)
    save("litteral.jpg", stored)
    save("servie.jpg", photo_bytes)
    print("Recette", target, ascii(title), "Nouveau nom", new)
    check(input("Deux JPEG vérifiés et association certaine ? ") == "oui")
    check(Path("litteral.jpg").read_bytes() == stored)
    check(Path("servie.jpg").read_bytes() == photo_bytes)
    check(Path("reponse.jpg").read_bytes() == photo_bytes)
    db.execute("UPDATE Cocktail SET imagePath=? WHERE id=? AND imagePath=?",
               (new, target, literal))
    check(db.total_changes == 1)
    db.commit()
    check(rows(db) == [(i, n, new if i == target else p) for i, n, p in before])
    check(db.execute("PRAGMA integrity_check").fetchall() == [("ok",)])
    check(not db.execute("PRAGMA foreign_key_check").fetchall())
    db.close()
    data = Path("travail.db").read_bytes()
    expected["database.db"] = digest(data)
    expected["uploads/" + new] = digest(photo_bytes)
    with zipfile.ZipFile("transfert.zip", "x", zipfile.ZIP_DEFLATED) as out:
        for i in z.infolist():
            out.writestr(copy(i), data if i.filename == "database.db" else z.read(i))
        out.writestr("uploads/" + new, photo_bytes)

check(Path("transfert.zip").stat().st_size <= 200 * 1024**2)
with zipfile.ZipFile("transfert.zip") as z:
    check(inventory(z) == expected)
check(digest(original.read_bytes()) == initial)
print("Transfert à tester en isolation")
```

### Fichiers des sous-dossiers de `uploads/`

L’application n’écrit aucune photo dans un sous-dossier. À la restauration, un fichier placé là à la main rejoint généralement la racine de `uploads/`. Deux cas justifient de le remettre dans son dossier.

- **Une recette demande ce chemin.** Par exemple, `sub%2Fphoto-480.webp` demande `sub/photo-480.webp`. Une autre recette peut demander `photo-480.webp` à la racine. Si le ZIP contient les deux images et les références littérales, la restauration protège séparément ces chemins, même si un troisième homonyme apparaît plus tôt dans le ZIP. Seule une entrée du ZIP peut fournir un chemin d’écriture.
- **Une copie réduite manque à la racine.** Quand une photo principale permet de recréer sa copie (`-960.webp`, `-480.webp` ou `-og.jpg`), les fichiers de sous-dossiers que le volume cible prend pour cette copie restent dans leur dossier, sous leur nom. La photo principale doit être une photo `.webp` envoyée par l’application, seule propriétaire de cette copie, se lire et ne pas dépasser 5 Mio.

Le site construit les adresses de la photo et des deux tailles WebP de 480 et 960 pixels. Pour l’aperçu de partage JPEG, il encode le nom entier. Ainsi, `sub%2Fphoto.jpg` peut demander `sub/photo.jpg`, mais son aperçu JPEG, une fois créé, demande le fichier littéral `sub%2Fphoto-og.jpg` à la racine. Une référence directe à `sub%2Fphoto-og.jpg` demande bien `sub/photo-og.jpg`. Les noms contenant des séparateurs de `srcset` exigent une vérification des adresses effectivement utilisées.

Une miniature WebP manquante peut avoir un nom proche de celui d’une autre recette. Sur un volume sensible à la casse, `cover-main-480.webp` peut manquer alors que `COVER-MAIN-480.webp` existe. Si la photo principale reste accessible, une simple note ignorée ou une autre image sans rapport dans un sous-dossier n’empêche pas la restauration pour cette raison. En cas d’échec de chargement d’une miniature, le site peut revenir à la photo principale.

Un ancien ZIP peut déjà manquer d’une image. Recréer une copie ne garantit pas les mêmes octets. Les autres homonymes peuvent toujours être aplatis ou ignorés. Sur une installation d’essai, vérifiez les chemins et les octets réellement servis après régénération, même si la réponse vaut 200 ou si le compteur de fichiers ignorés vaut zéro. Si les deux images sont nécessaires, gardez le ZIP et toutes les photos intacts. Ne retirez aucun fichier et ne remplacez pas l’instance active par un essai incomplet.

La restauration peut aussi être refusée avant tout remplacement (HTTP 400) dans les situations suivantes :

- seule une graphie voisine du chemin imbriqué demandé figure dans le ZIP, ou un lien prend la place d’une image nécessaire ;
- une image aplatie ou le premier dossier d’un chemin conservé risque de prendre la place d’une miniature WebP dont seule une graphie voisine figure à la racine ;
- le chemin d’un fichier à remettre dans son sous-dossier contient un segment vide, `.`, `..`, une barre oblique inverse ou un octet nul, ou commence par un dossier de travail `.restore-` ou `.pre-restore-` ;
- un de ses dossiers porte le nom d’un fichier ou d’un lien du ZIP ;
- le volume ne peut pas créer son chemin : nom trop long ou refusé, fichier à la place d’un dossier, deux dossiers ou deux fichiers qu’il confond ;
- un autre fichier du ZIP occupe la place de la copie à recréer, sous une autre casse ou une autre forme Unicode ;
- un de ses dossiers occupe la place d’une copie que le backend doit pouvoir écrire après la restauration, ou, tant que cette copie manque, celle de son fichier temporaire (`.<nom de la copie>.partial`). Cela comprend les copies des anciennes photos et celles que deux photos partagent.

La base et les photos en place sont conservées. Gardez le ZIP d’origine intact. Si le conflit concerne un sous-dossier ajouté à la main, mettez-le à l’abri et vérifiez les noms et les références avant tout changement. Si vous avez identifié avec certitude un fichier ou un dossier inutilisé sur l’instance d’origine, renommez-le, exportez de nouveau puis [testez la restauration](#tester-une-restauration). Ne retirez aucune entrée sur la seule foi du message de collision ou d’une liste affichée par `unzip`. Les caractères de motif peuvent désigner plusieurs entrées, même entre guillemets. La procédure ci-dessous se limite aux collisions à la racine.

### Fichier de casse différente à la place d’une copie réduite

La restauration est aussi refusée avant tout remplacement (HTTP 400), même sans sous-dossier, quand trois conditions sont réunies :

- une copie réduite manque à la racine du ZIP sous son nom exact ;
- le volume cible prend un autre fichier de la racine du ZIP pour cette copie. Un volume insensible à la casse confond par exemple `OLD-480.WEBP` et `old-480.webp`. Même sensible à la casse, un volume APFS peut confondre deux écritures Unicode du même accent ;
- le backend peut recréer la copie depuis au moins une photo principale. L’âge et le poids de la photo ne comptent pas. Une seule photo utilisable suffit quand plusieurs partagent la copie, comme `photo.jpg` et `photo.webp`.

La restauration réussit et garde le fichier dans les autres cas :

- le volume distingue les deux noms. Le backend recrée alors la copie à côté du fichier ;
- aucune photo principale ne permet de recréer la copie : photo illisible, ou si étroite et haute qu’une de ses copies WebP manquantes dépasserait encore 16 383 pixels de haut après réduction. La hauteur de la photo elle-même ne compte pas : une photo de 1 200 × 17 000 pixels donne une copie de 960 × 13 600, que le backend peut faire. Le fichier est peut-être la seule image utilisable ;
- le fichier est lui-même une photo principale, ou la copie d’une autre photo sous son nom exact. Une recette peut alors afficher la miniature de l’autre : voir [Deux photos pour une même copie réduite](#deux-photos-pour-une-même-copie-réduite).

En cas de refus, la base, les photos et les accès en place sont conservés. **Gardez le ZIP d’origine intact.** Après une suppression ou un remplacement, le fichier en cause peut être une ancienne photo principale. Ne forcez pas son nettoyage et ne lui donnez pas le nom de la miniature.

**Le message de collision ne suffit pas pour décider du retrait.** Deux entrées présentes peuvent aussi se heurter à l’extraction. Dans ce cas, ou si plusieurs candidats existent, arrêtez-vous. Ne modifiez rien tant que le diagnostic reste incertain.

**La procédure ne vaut que pour une seule entrée simple et réellement inutilisée.** Par exemple, une recette garde `old.jpg` et une autre référence `OLD-480.WEBP#ancienne.jpg`. Même après le retrait de la référence exacte à `OLD-480.WEBP`, cette dernière image reste demandée. Sur un volume insensible à la casse, elle peut bloquer la restauration. Le fichier littéral et le fichier servi peuvent montrer deux photos différentes. En présence d’un alias possible, conservez le ZIP et toutes les photos intacts et arrêtez la procédure.

Pour ce cas précis d’image encore servie, passez à la [réattribution sur copie isolée](#réattribuer-une-photo-encore-servie-sur-une-copie-isolée). N’exécutez pas le retrait ci-dessous.

1. Sur une machine isolée, placez **une copie** du ZIP de provenance sûre sous le nom `sauvegarde.zip` dans un dossier privé vide. Conservez l’original à part. Le script ci-dessous (Python 3.9 ou plus récent) lit la base du ZIP en lecture seule. Il se limite aux photos à la racine, aux noms simples et à une seule collision possible. Il refuse notamment les doublons, les motifs et les noms ambigus dans une URL ou un `srcset`. Par exemple, `OLD-480.WEBP#ancienne.jpg` peut encore utiliser `OLD-480.WEBP`. **Au moindre doute, arrêtez-vous sans retirer de fichier.**
2. Enregistrez le script sous `recuperer.py` puis lancez `python3 recuperer.py`. Comparez les noms du ZIP et les références en base, affichés avec les caractères échappés et les octets UTF-8 en hexadécimal. Les trois derniers noms comparés sont la source, la copie absente et l’ancienne photo. Le rapprochement Unicode et sans distinction de casse ne fait que proposer un candidat. Vérifiez sur le volume d’essai que les deux derniers noms désignent bien le même fichier, que la source extraite sous le nom affiché est lisible et permet de refaire la copie, et qu’aucune recette n’utilise l’ancienne photo, même par une autre orthographe. Confirmez uniquement dans ce cas.
3. **Ouvrez et vérifiez la photo mise à l’abri** sous le nom affiché par le script. Après la deuxième confirmation, il crée `copie.zip` en excluant une seule entrée par égalité exacte, sans motif. Il compare tous les noms et toutes les empreintes SHA-256 des contenus avec ceux du ZIP de départ moins cette seule entrée, puis revérifie la photo à l’abri et le ZIP de départ.
4. Si le script échoue ou n’affiche pas « Copie vérifiée pour un essai isolé », abandonnez la copie corrigée. Sinon, [testez sa restauration](#tester-une-restauration) sur une installation séparée. Vérifiez les recettes, les photos réellement affichées et la copie recréée. Gardez le ZIP d’origine et la photo mise à l’abri.

```python
from copy import copy
from hashlib import sha256
from pathlib import Path
import sqlite3, stat, unicodedata, zipfile

def check(ok):
    if not ok:
        raise SystemExit("Arrêt. Gardez l'original, ne restaurez pas la copie.")

def key(name):
    return unicodedata.normalize("NFC", name).casefold()

def simple(name):
    return (Path(name).suffix.lower() in (".jpg", ".jpeg", ".png", ".webp")
            and all(c.isalnum() or c in ".-_" or unicodedata.category(c) == "Mn"
                    for c in name))

def inventory(z):
    entries = z.infolist()
    check(len(entries) == len({i.filename for i in entries}))
    for i in entries:
        check(i.filename == i.orig_filename and not stat.S_ISLNK(i.external_attr >> 16))
        check(i.filename.isascii() or i.flag_bits & 0x800)
    return {i.filename: sha256(z.read(i)).hexdigest() for i in entries}

def save(z, entry, label):
    path = Path(label + Path(entry).suffix)
    with path.open("xb") as f:
        f.write(z.read(entry))
    check(sha256(path.read_bytes()).hexdigest() == before[entry])
    print(path, before[entry])
    return path

original = Path("sauvegarde.zip")
digest = sha256(original.read_bytes()).digest()
with zipfile.ZipFile(original) as z:
    before = inventory(z)
    check({"database.db", "metadata.json"} <= before.keys())
    names = [n.removeprefix("uploads/") for n in before if n.startswith("uploads/")]
    check(len(names) + 2 == len(before) and all(map(simple, names)))
    present = {key(n): n for n in names}
    check(len(present) == len(names))
    for n in names:
        print("ZIP", ascii(n), n.encode().hex())
    with open("references.db", "xb") as f:
        f.write(z.read("database.db"))
    db = sqlite3.connect("file:references.db?mode=ro&immutable=1", uri=True)
    check(db.execute("PRAGMA encoding").fetchone()[0] == "UTF-8")
    refs = {r[0] for r in db.execute("SELECT imagePath FROM Cocktail WHERE imagePath IS NOT NULL")}
    db.close()
    for r in refs:
        print("Référence", ascii(r), r.encode().hex())
    check(all(map(simple, refs)) and refs <= set(names))
    copies = [(r, r.rsplit(".", 1)[0] + suffix) for r in refs
              for suffix in ("-480.webp", "-960.webp", "-og.jpg")]
    used = refs | {n for _, n in copies}
    candidates = [(r, c, present[key(c)]) for r, c in copies
                  if key(c) in present and present[key(c)] not in used]
    check(len(candidates) == 1)
    source, missing, old = candidates[0]
    check(source in names and missing not in names and names.count(old) == 1)
    for n in (source, missing, old):
        print(ascii(n), n.encode().hex())
    entry = "uploads/" + old
    save(z, "uploads/" + source, "source")
    check(input("Source lisible, collision confirmée et entrée inutilisée ? ") == "oui")
    saved = save(z, entry, "photo-sauvee")
    check(input("Photo ouverte et vérifiée ? ") == "oui")
    with zipfile.ZipFile("copie.zip", "x") as out:
        for i in z.infolist():
            if i.filename != entry:
                out.writestr(copy(i), z.read(i))

with zipfile.ZipFile("copie.zip") as z:
    check(inventory(z) == {n: h for n, h in before.items() if n != entry})
check(sha256(saved.read_bytes()).hexdigest() == before[entry])
check(sha256(original.read_bytes()).digest() == digest)
print("Copie vérifiée pour un essai isolé.")
```

### Réattribuer une photo encore servie sur une copie isolée

**Cas précis, après un refus de restauration pour collision de noms.** Une recette garde `old.jpg`. Une seule autre recette porte la référence `OLD-480.WEBP#ancienne.jpg`, dont l’URL demande en réalité `OLD-480.WEBP`. Aucun autre nom ambigu n’est admissible. Le fichier `OLD-480.WEBP` est une vraie image WebP distincte que cette recette doit garder. Retirer cette entrée lui ferait afficher une autre image. Le script ci-dessous la renomme uniquement dans un nouveau ZIP, rattache la recette identifiée à ce nouveau nom et garde l’image littérale et les autres fichiers.

1. **N’intervenez pas sur l’instance active.** Conservez le ZIP original intact et à part. Sur une machine isolée, placez une copie d’un export Carta de confiance sous le nom `sauvegarde.zip` dans un dossier privé vide. Comparez les empreintes SHA-256 de l’original et de la copie, par exemple avec `shasum -a 256` suivi de chaque chemin exact. Gardez cette valeur. Les bases et les images extraites sont confidentielles.
2. Retrouvez indépendamment l’identifiant et le nom de la recette, ainsi que l’image réellement servie avant le refus, par exemple avec un relevé vérifié de la recette et une copie de la réponse GET de `/uploads/OLD-480.WEBP`. Calculez l’empreinte SHA-256 de cette réponse. **Si une identification manque ou reste incertaine, arrêtez-vous.** Une ressemblance visuelle ou le nom du fichier ne suffit pas.
3. Enregistrez le script ci-dessous sous `reattribuer.py`. Lancez `python3 reattribuer.py` (Python 3.9 ou plus récent) dans ce dossier. Le script exige les noms indiqués, des photos à la racine et des noms simples pour les autres recettes. Il réserve aussi les noms des copies absentes. Par exemple, si une autre recette a pour photo `reassigned.jpg`, les identifiants 480 et 960 imposent l’arrêt car `reassigned-480.webp` et `reassigned-960.webp` lui sont réservés. Ne modifiez pas ses contrôles pour faire passer une autre archive.
4. Avant de confirmer, ouvrez `source.jpg`, `litteral.jpg` et `servie.webp`. Vérifiez la recette et les trois images. Saisissez l’identifiant et l’empreinte de la photo servie **relevés à l’étape 2**. En cas de doute, interrompez le script et gardez toutes les pièces. Il ne faut jamais donner à la miniature les octets de l’autre recette.
5. Le script ne modifie que `travail.db` et crée `reattribue.zip` à part. Il compare les empreintes de toutes les entrées, en tenant compte du changement de base et du renommage, puis revérifie la photo à l’abri et la copie de départ. Après toute erreur ou sans le message « Copie réattribuée à tester en isolation », abandonnez le résultat. Sinon, vérifiez de nouveau l’empreinte du ZIP original.
6. [Testez la restauration](#tester-une-restauration) de `reattribue.zip` sur une installation jetable avec les contrôles habituels. Exigez zéro fichier ignoré. Après régénération, contrôlez les identifiants, les références et les octets des photos de toutes les recettes. Le GET de la nouvelle adresse `/uploads/reassigned-<id>.webp` doit avoir l’empreinte de `servie.webp`. Vérifiez aussi `old.jpg`, le fichier littéral conservé et les deux miniatures WebP et l’aperçu JPEG de chaque recette. Comparez les copies régénérées avec celles obtenues à partir de leur propre original sur une installation isolée de même version. Exportez cette installation et répétez ces contrôles après restauration du nouvel export sur une installation jetable. Au moindre écart, ne poursuivez pas. Gardez le ZIP original et les images à l’abri.

```python
from copy import copy
from hashlib import sha256
from pathlib import Path
import re, sqlite3, stat, zipfile

def check(ok):
    if not ok:
        raise SystemExit("Arrêt. Gardez toutes les photos et le ZIP initial intacts.")

def inventory(z):
    items = z.infolist()
    check(len(items) == len({i.filename.lower() for i in items}))
    check(all(i.filename == i.orig_filename and not stat.S_ISLNK(i.external_attr >> 16)
              for i in items))
    return {i.filename: sha256(z.read(i)).hexdigest() for i in items}

def save(name, data):
    with open(name, "xb") as f:
        f.write(data)
    check(Path(name).read_bytes() == data)

def rows(db):
    return db.execute("SELECT id, name, imagePath FROM Cocktail ORDER BY id").fetchall()

def reserved(photo):
    name = photo.lower()
    stem = name.rsplit(".", 1)[0]
    return {name, stem + "-480.webp", stem + "-960.webp", stem + "-og.jpg"}

original = Path("sauvegarde.zip")
digest = sha256(original.read_bytes()).hexdigest()
served = "OLD-480.WEBP"
alias = served + "#ancienne.jpg"
entry = "uploads/" + served
simple = re.compile(r"[a-zA-Z0-9_-][a-zA-Z0-9._-]*\.(?:jpg|jpeg|png|webp)", re.I | re.ASCII)
with zipfile.ZipFile(original) as z:
    expected = inventory(z)
    check({"database.db", "metadata.json"} <= expected.keys())
    names = {n.removeprefix("uploads/") for n in expected if n.startswith("uploads/")}
    check(len(names) + 2 == len(expected) and {"old.jpg", served, alias} <= names)
    related = {alias, *(alias[:-4] + s for s in ("-480.webp", "-960.webp", "-og.jpg"))}
    check(all(simple.fullmatch(n) or n in related for n in names))
    save("travail.db", z.read("database.db"))
    db = sqlite3.connect("travail.db")
    db.execute("PRAGMA trusted_schema=OFF")
    check(db.execute("PRAGMA encoding").fetchone()[0] == "UTF-8")
    check(db.execute("PRAGMA journal_mode=DELETE").fetchone()[0] == "delete")
    check(not db.execute("SELECT 1 FROM sqlite_schema WHERE type='trigger'").fetchall())
    before = rows(db)
    targets = [(i, name) for i, name, photo in before if photo == alias]
    check(len(targets) == 1)
    target, title = targets[0]
    refs = [photo for _, _, photo in before if photo is not None and photo != alias]
    check("old.jpg" in refs and all(n in names and simple.fullmatch(n) for n in refs))
    check(all(n.lower() != served.lower() for n in refs))
    check({n for n in refs if n.rsplit(".", 1)[0].lower() == "old"} == {"old.jpg"})
    stem = "reassigned-" + str(target)
    check(not any(n.lower().startswith(stem) for n in names))
    new = stem + ".webp"
    check(all(reserved(new).isdisjoint(reserved(ref)) for ref in refs))
    photo = z.read(entry)
    check(photo[:4] == b"RIFF" and photo[8:12] == b"WEBP")
    for label, name in [("source.jpg", "old.jpg"), ("litteral.jpg", alias),
                        ("servie.webp", served)]:
        save(label, z.read("uploads/" + name))
        print(label, ascii(name), expected["uploads/" + name])
    print("ZIP", digest, "Recette", target, ascii(title), "Nouveau nom", new)
    check(input("Identifiant confirmé de la recette ? ") == str(target))
    check(input("SHA-256 confirmé de la photo réellement servie ? ") == expected[entry])
    check(sha256(Path("servie.webp").read_bytes()).hexdigest() == expected[entry])
    db.execute("UPDATE Cocktail SET imagePath=? WHERE id=? AND imagePath=?",
               (new, target, alias))
    check(db.total_changes == 1)
    db.commit()
    check(rows(db) == [(i, name, new if i == target else photo) for i, name, photo in before])
    check(db.execute("PRAGMA integrity_check").fetchall() == [("ok",)])
    check(not db.execute("PRAGMA foreign_key_check").fetchall())
    db.close()
    data = Path("travail.db").read_bytes()
    expected["database.db"] = sha256(data).hexdigest()
    expected["uploads/" + new] = expected.pop(entry)
    with zipfile.ZipFile("reattribue.zip", "x") as out:
        for i in z.infolist():
            if i.filename == entry:
                out.writestr("uploads/" + new, z.read(i))
            else:
                out.writestr(copy(i), data if i.filename == "database.db" else z.read(i))

with zipfile.ZipFile("reattribue.zip") as z:
    check(inventory(z) == expected)
check(sha256(Path("servie.webp").read_bytes()).hexdigest() == expected["uploads/" + new])
check(sha256(original.read_bytes()).hexdigest() == digest)
print("Copie réattribuée à tester en isolation.")
```

### Deux photos pour une même copie réduite

> **Attention : risque de perte jusqu’à la version 1.24.0 incluse.** Supprimer une recette ou remplacer sa photo peut effacer **la photo principale d’une autre recette** si les deux utilisent le même fichier. De la version 1.19.0 à la version 1.24.0 incluse, l’application supprime aussi les fichiers qui portent le nom des copies de cette photo, même si une autre recette s’en sert. Sur les versions concernées, ne supprimez aucune de ces recettes et ne remplacez aucune de leurs photos avant d’avoir enregistré et ouvert toutes les photos principales concernées, hors de l’instance.

Les versions suivantes gardent les photos principales encore utilisées. Si plusieurs recettes utilisent la même photo, elles gardent aussi ses copies jusqu’au retrait de la dernière référence. Cherchez une photo déjà perdue dans une sauvegarde précédente.

**Si le journal affiche `[uploads] Kept … and its copies`**, la recette a bien été supprimée ou modifiée, mais le backend a gardé tous les anciens fichiers. Il n’a pas pu vérifier la base ou le volume, plusieurs liens physiques désignent un même fichier utilisé, ou un nom en base prête à confusion dans une URL. Par exemple, avec `old-480.webp#ancienne.jpg`, la carte demande `old-480.webp` alors que l’export exige aussi le nom complet. Mettez les deux fichiers à l’abri et vérifiez leur contenu. Si le fichier au nom complet manque et reste référencé, l’export reste impossible. La commande des [photos orphelines](#examiner-et-retirer-des-photos-orphelines) refuse les références ambiguës et ne propose pas les noms anciens comme `old.jpg`. Des copies peuvent aussi apparaître après le nettoyage si leur régénération était déjà en cours.

**Si le journal affiche `[uploads] Could not delete …`**, le backend n’a pas pu retirer le fichier indiqué. Après une suppression ou un remplacement réussi, il a vérifié les références et a pu retirer d’autres copies inutilisées. Le même message peut aussi concerner un nouvel envoi qui a échoué. Le backend tente alors de retirer directement les nouveaux fichiers que la recette n’a jamais reçus.

**Un export réussi peut alors être refusé à la restauration.** Par exemple, une recette garde `old.jpg` et une autre vient de perdre sa référence à `OLD-480.WEBP`. Si ce dernier fichier reste sur le disque, que `old-480.webp` manque sous son nom exact et que le backend peut le recréer, un volume qui confond les deux noms provoque un refus HTTP 400 avant tout remplacement. Deux écritures Unicode peuvent aussi se confondre. Gardez le ZIP d’origine intact et mettez l’ancienne photo de côté. Ne la supprimez pas et ne lui donnez pas le nom de la copie sans avoir identifié son contenu. Suivez la [procédure de récupération](#fichier-de-casse-différente-à-la-place-dune-copie-réduite), puis [testez la restauration](#tester-une-restauration).

Cette protection vaut pour les suppressions faites par l’application. Elle ne couvre ni un fichier retiré à la main, ni une base modifiée pendant que le backend tourne. Elle ne choisit pas non plus la bonne miniature : les précautions ci-dessous restent utiles.

Des photos principales peuvent se partager un fichier :

- `photo.jpg` et `photo.webp` ont les mêmes copies réduites, sur tous les volumes ;
- `A.jpg` et `a.png` ont les mêmes copies, sur un volume insensible à la casse ;
- `old-480.webp` est à la fois la photo principale d’une recette et la copie de `old.jpg`. Il en va de même avec `-960.webp` et `-og.jpg`, et avec une autre casse sur un volume qui l’ignore.

L’application donne un nom unique à chaque photo envoyée : les photos ajoutées depuis l’admin ne sont pas concernées. Ces cas supposent une base ou des fichiers modifiés à la main, ou une ancienne sauvegarde qui en contient.

La restauration accepte le fichier commun, légitime sous son propre nom. **Une recette peut alors afficher la miniature ou l’aperçu de lien de l’autre**, même si les photos principales sont intactes. Restaurer de nouveau, même sur un volume qui distingue la casse, ne suffit pas toujours : une copie présente dans le ZIP est remise en place telle quelle, même si elle montre l’autre photo.

Quand deux photos différentes ont le même radical, retirer la dernière référence à l’une retire aussi leurs copies communes, sauf si une recette les utilise comme photo principale. En revanche, retirer `old-480.webp` seul laisse `old.jpg` et ses deux autres copies en place. Au prochain démarrage ou après restauration, le backend tente de recréer les copies manquantes. Il faut que la photo restante soit lisible et que les dimensions réduites soient acceptées par le format de la copie.

Ne renommez pas une photo principale à la main : la recette garderait l’ancien nom et sa photo serait manquante. Procédez dans cet ordre :

1. **Exportez une sauvegarde** et gardez ce ZIP intact. Dans un dossier vide et privé, relevez le nom de la photo principale de chaque recette concernée :

   ```sh
   unzip -p sauvegarde.zip database.db > database.db
   sqlite3 -readonly database.db 'SELECT id, name, imagePath FROM Cocktail WHERE length(imagePath) > 0 ORDER BY imagePath'
   ```

2. **Enregistrez chaque photo principale hors de l’instance**, sous un nom qui ne prête pas à confusion. Les commandes ci-dessous supposent une seule occurrence exacte de chaque nom simple. N’y insérez aucun motif, même entre guillemets. En cas d’ambiguïté sur une référence, une URL ou un accent, arrêtez-vous. Voir les [précautions de lecture des noms et des références](#fichier-de-casse-différente-à-la-place-dune-copie-réduite).

   ```sh
   unzip -p sauvegarde.zip 'uploads/old.jpg' > recette-a.jpg
   unzip -p sauvegarde.zip 'uploads/old-480.webp' > recette-b.webp
   ```

3. **Ouvrez tous ces fichiers** et vérifiez que chacun montre la bonne recette en entier. S’il en manque un ou si l’un d’eux est illisible, arrêtez-vous là : ne remplacez et ne supprimez rien.
4. Dans l’admin, renvoyez d’abord la photo de la recette dont le fichier porte le nom d’une copie, ici `old-480.webp`. Renvoyez ensuite celle de **chaque** autre recette concernée, ici `old.jpg`. Pour une photo de plus de 5 Mio, envoyez une version allégée et gardez l’original. Chaque recette reçoit un nouveau nom unique, avec ses propres copies.
5. Vérifiez l’image de toutes ces recettes sur la carte, faites un nouvel export, puis [testez sa restauration](#tester-une-restauration). Gardez les originaux et l’ancien ZIP jusque-là.

### Examiner et retirer des photos orphelines

Au démarrage, le journal `[uploads]` signale séparément les originaux manquants et les fichiers potentiellement orphelins (nombre et octets, sans noms). Ce premier inventaire ne décode pas les images. Il ne supprime rien. Le ZIP conserve les orphelins et les fichiers manuels, qui comptent dans ses limites. Il exclut les dossiers de travail de restauration à la racine et les copies régénérables décrites ci-dessous. Un fichier spécial, par exemple un tube nommé, bloque l’export (HTTP 409). Les liens sont archivés comme liens. La restauration les ignore en général, mais un lien à la place d’une image nécessaire peut bloquer la restauration.

Si le dossier est illisible, le journal signale l’échec du contrôle des photos. Vérifiez aussi l’avertissement de volume non monté, indépendant de cette lecture. La commande refuse l’aperçu et la suppression si un nom enregistré en base peut désigner un autre fichier dans une URL ou dans la liste des tailles d’image (`#`, `?`, `%`, virgule, espace, caractère de contrôle ou séparateur de chemin). Par exemple, avec `photo.webp#ancienne.jpg`, le navigateur peut demander `photo.webp`. Conservez les fichiers en cas de doute. Cette précaution ne change pas les noms acceptés à la restauration.

1. **Réservez un arrêt complet.** Suspendez scripts, cron et autres accès aux volumes. Attendez la fin des envois, régénérations, exports et restaurations. Faites une [copie à froid des deux volumes](#sauvegarde-à-froid-des-volumes), vérifiez la ligne `Copy checked` et laissez le backend arrêté. Vérifiez le projet, les montages et la version de l’image. Une installation en cours de récupération doit d’abord être remise en état.
2. Depuis le dossier Compose habituel, avec le même fichier et le même projet (ajoutez le même `-p` si nécessaire), lancez **l’aperçu local**. Cette commande utilise la base et le dossier des photos du service, sans démarrer le serveur ni lancer de migration. Elle n’est accessible ni par HTTP ni par MCP.

   ```bash
   docker compose -f docker-compose.prod.yml run --rm --no-deps -e LANG=fr --entrypoint node carta-cocktail-backend dist/scripts/cleanup-photos.js
   ```

3. Vérifiez les originaux manquants et le nombre d’entrées exclues. Pour chaque candidat, lisez le type, la taille en octets et le champ entier `nom@empreinte`. La commande examine uniquement les fichiers ordinaires à la racine, sans lien supplémentaire, de 5 Mio au plus. Elle reconnaît les noms modernes en minuscules (`<uuid-v4>.webp`, copies `-960.webp`, `-480.webp` et `-og.jpg`), vérifie le format et la largeur, puis décode les pixels. Elle protège les noms référencés et leurs copies, y compris celles d’une ancienne photo ou d’un original manquant. Les sous-dossiers, liens et fichiers inconnus restent en place. **Un fichier ajouté à la main peut ressembler à une photo de l’application.** Examinez la copie à froid et écartez tout fichier dont la provenance ou l’utilité reste incertaine. Pour annuler, passez directement au redémarrage.
4. **Attention, suppression définitive.** Remplacez chaque exemple entre guillemets par le champ complet d’un seul fichier choisi. Retirez le deuxième argument si vous ne voulez supprimer qu’un fichier. Aucune copie n’est sélectionnée automatiquement. `--confirm-offline` confirme la suppression et atteste que vous avez l’accès exclusif aux volumes. La commande ne peut pas vérifier l’arrêt des autres processus. Le verrou de restauration du serveur ne coordonne pas cette commande.

   ```bash
   docker compose -f docker-compose.prod.yml run --rm --no-deps -e LANG=fr --entrypoint node carta-cocktail-backend dist/scripts/cleanup-photos.js --delete 'nom1@empreinte1' 'nom2@empreinte2' --confirm-offline
   ```

5. Contrôlez la liste des fichiers effectivement retirés. La sélection est vérifiée en entier, puis la commande relit les références et vérifie l’identité et le contenu avant chaque suppression. Elle s’arrête au premier échec. Le code de sortie vaut 0 en cas de succès, 1 pour une sélection refusée et 2 en cas d’erreur de commande, de contrôle ou de suppression. **Une suppression partielle ne s’annule pas.** Conservez le bilan, vérifiez les deux volumes et la copie à froid, puis relancez l’aperçu avant toute nouvelle sélection. En cas d’interruption, comparez aussi les fichiers à la copie. Si nécessaire, [rétablissez les volumes](#restauration-à-froid-des-volumes).
6. Une fois les contrôles terminés, redémarrez le backend avec la commande affichée par le script de copie à froid. Vérifiez les journaux, les photos et un nouvel export avant de réactiver les scripts.

### Limites et récupération

Les mêmes plafonds s'appliquent à l'export et à la restauration. Les valeurs indiquées sont incluses.

| Mesure | Maximum |
| --- | --- |
| Entrées du ZIP | 5 000 au total, dont `metadata.json`, `database.db` et les éventuels dossiers |
| Taille du ZIP terminé | 200 Mio (209 715 200 octets), en-têtes et répertoire central compris |
| Taille totale après extraction | 500 Mio (524 288 000 octets), base et métadonnées comprises |

Un dossier contenant 5 000 JPEG donne donc 5 002 entrées, même si les photos sont petites. L'export garde les photos principales, y compris les anciennes. Pour une photo récente référencée en base (`<uuid>.webp`), il omet les copies régénérables seulement après avoir décodé les pixels de la photo principale telle qu’elle est archivée. Si le décodage échoue ou si la photo dépasse 5 Mio, le ZIP garde aussi ses copies. Toute copie elle-même référencée ou partagée entre plusieurs originaux reste dans le ZIP et compte dans les trois limites. Par exemple, `photo.jpg` et `photo.webp` partagent `photo-480.webp`.

En présence d’un nom ambigu dans une URL ou un `srcset`, l’export garde aussi les copies qui pourraient être demandées à la racine. Pour une URL simple, une mention dans un paramètre ou un fragment ne suffit pas. Le nom final d’un chemin clairement imbriqué ne désigne pas non plus à lui seul un fichier à la racine. Les entrées supplémentaires comptent dans les mêmes plafonds. Vérifiez aussi les [homonymes imbriqués à la restauration](#fichiers-des-sous-dossiers-de-uploads).

Le backend prépare le ZIP dans son répertoire temporaire avant de répondre. Prévoyez la place pour le cliché SQLite, ses fichiers de travail et jusqu'à 200 Mio de ZIP **par export simultané**. Le ZIP et le cliché sont supprimés après utilisation, y compris si le client se déconnecte. nginx accepte 210 Mio à l'import pour laisser passer l'enveloppe multipart. L'export et la restauration partagent une limite de 10 requêtes en 15 minutes.

**À l’import**, le dossier temporaire du backend conserve le ZIP reçu (jusqu’à 200 Mio) pendant la [rotation des copies](#copies-avant-restauration). Ajoutez la taille du plus gros fichier candidat, même étranger sous un nom reconnu, et ses fichiers de travail SQLite. Le plafond du ZIP ne borne pas la taille de ce candidat. Sur le volume de données, il faut pouvoir préparer la base restaurée et créer une copie entière de la base en service avant toute purge. Prévoyez aussi la coexistence des anciennes et nouvelles photos sur leur volume. Si plusieurs dossiers partagent le même stockage, additionnez les besoins simultanés.

En cas de dépassement, l'application indique le plafond atteint (HTTP 400 pour les entrées ou la taille extraite, 413 pour la taille du ZIP). Aucun ZIP n'est livré et aucune donnée n'est remplacée. Augmenter la limite de nginx ne change pas les plafonds de restauration.

1. Conservez la dernière sauvegarde saine. Tant que l'instance fonctionne, faites une [copie à froid des deux volumes](#sauvegarde-à-froid-des-volumes) et attendez la ligne `Copy checked`. Stockez les deux archives ensemble, hors de l'hôte. Une copie de la base seule ne protège pas les photos.
2. Pour récupérer une instance au-dessus des plafonds, [testez la restauration](#tester-une-restauration) de la copie à froid sur une installation séparée de la même version. Révoquez les jetons d'API restaurés et vérifiez les recettes et leurs photos avant de remettre cette copie en service. Les volumes ne passent pas par l'import ZIP.
3. Si vous n'avez plus que le ZIP trop grand d'une ancienne version, gardez l'original intact. Pour un ZIP **de provenance sûre uniquement**, testez une copie avec `unzip -t`, puis extrayez-la hors ligne dans un dossier vide avec assez d'espace. Sur une [installation d'essai](#tester-une-restauration) de la version d'origine, backend arrêté, placez `database.db` sous le nom `carta_cocktail.db` dans le volume de base vide et le **contenu** de `uploads/` dans le volume de photos vide. Vérifiez le propriétaire des fichiers (uid 1000 par défaut) et appliquez les mêmes précautions de sécurité et vérifications qu'à l'étape 2. Cette procédure contourne les contrôles d'import. Ne décompressez jamais un ZIP directement dans les volumes actifs.

### Export automatique par cron

**Suspendez la planification avant une mise à jour ou un retour arrière.** Une ancienne version peut répondre HTTP 200 avec un ZIP intègre qui dépasse les limites de restauration ou auquel il manque des photos principales. Le contrôle `unzip` du script vérifie l’intégrité du fichier. Seul le backend mis à jour vérifie aussi les trois plafonds et la présence des photos à l’export. Ne relancez le cron qu’après avoir vérifié la version du backend et testé la restauration d’un export sur une instance isolée. Si vous revenez à une version sans ces contrôles, gardez le cron suspendu et utilisez les [copies à froid](#sauvegarde-à-froid-des-volumes).

Remplacez tout ancien script qui écrit directement dans le ZIP du jour. Le script ci-dessous demande `curl`, `jq`, `mktemp` et `unzip`. Placez-le sur l'hôte, par exemple dans `/usr/local/bin/carta-backup.sh`. Le téléchargement est vérifié puis renommé dans le même dossier. Un refus ou une interruption laisse intacte la dernière sauvegarde et empêche la purge. Surveillez le code de sortie et les messages du cron.

```sh
#!/bin/sh
# Daily export of Carta Cocktail through the admin API.
set -eu
umask 077
. /root/.carta-backup.env   # CARTA_URL, CARTA_EMAIL, CARTA_PASSWORD, CARTA_BACKUP_DIR
LOGIN=$(jq -n --arg email "$CARTA_EMAIL" --arg password "$CARTA_PASSWORD" '{email: $email, password: $password}')
TOKEN=$(curl -fsS -X POST -H 'Content-Type: application/json' -d "$LOGIN" "$CARTA_URL/api/auth/login" | jq -er .token)
TMP=$(mktemp "${CARTA_BACKUP_DIR:?}/.backup.XXXXXX")
trap 'rm -f "$TMP"' EXIT
trap 'exit 1' HUP INT TERM
STATUS=$(curl -sS -H "Authorization: Bearer $TOKEN" -o "$TMP" -w '%{http_code}' "$CARTA_URL/api/backup/export")
if [ "$STATUS" != 200 ]; then
  echo "Backup failed (HTTP $STATUS)" >&2
  jq -r '.error // empty' "$TMP" >&2
  exit 1
fi
unzip -tq "$TMP" >/dev/null
mv "$TMP" "$CARTA_BACKUP_DIR/carta-$(date +%F).zip"
# Keeps 30 days of exports
find "$CARTA_BACKUP_DIR" -name 'carta-*.zip' -mtime +30 -delete
```

Le fichier `/root/.carta-backup.env` contient les identifiants de l'admin (mieux vaut le réserver à root, `chmod 600`) :

```sh
CARTA_URL=http://localhost
CARTA_EMAIL=admin@monbar.fr
CARTA_PASSWORD='<mot de passe admin>'
CARTA_BACKUP_DIR=/volume1/sauvegardes/carta
```

> **Attention :** la dernière ligne du script supprime les fichiers `carta-*.zip` de plus de 30 jours dans `CARTA_BACKUP_DIR`. Choisissez un dossier réservé à ces exports.

Puis, avec `crontab -e` (root) :

```
30 3 * * * /usr/local/bin/carta-backup.sh
```

Pensez à mettre à jour `CARTA_PASSWORD` quand vous changez le mot de passe admin : chaque échec de connexion compte dans la limite de `LOGIN_RATE_LIMIT` (10 échecs en 15 minutes par adresse) ; au-delà, toute connexion venant de la même adresse est refusée pendant 15 minutes au plus.

## Appeler l'API

La page **API** de l'admin documente chaque route : ce qu'elle accepte, ce qu'elle renvoie et ses erreurs. Son bouton de test envoie la requête avec la session ouverte : la requête est réelle et modifie les données. La page lit un document OpenAPI 3.1, que des outils (générateurs de clients, Postman, Insomnia…) savent aussi importer :

- `GET /api/openapi.json`, sans connexion : les routes qu'un client appelle sans session (cartes publiées, connexion, état de santé) ;
- `GET /api/openapi/full.json`, avec un jeton : toutes les routes.

Les routes de l'admin demandent un jeton dans l'en-tête `Authorization: Bearer <jeton>` : un [jeton d'API](#jetons-dapi-scripts-et-clients-mcp) créé dans Paramètres, le plus simple pour un script ou un client MCP, ou un jeton de session (JWT), donné par `POST /api/auth/login`. Le document OpenAPI décrit les deux (`apiToken` et `bearerAuth`) et, route par route, celles qui n'acceptent que la session. Avec un jeton de session, `curl` et `jq`, et les variables `CARTA_URL`, `CARTA_EMAIL` et `CARTA_PASSWORD` du script de sauvegarde ci-dessus :

```sh
LOGIN=$(jq -n --arg email "$CARTA_EMAIL" --arg password "$CARTA_PASSWORD" '{email: $email, password: $password}')
TOKEN=$(curl -fsS -X POST -H 'Content-Type: application/json' -d "$LOGIN" "$CARTA_URL/api/auth/login" | jq -r .token)

# Read: the units, then the document of every route
curl -fsS -H "Authorization: Bearer $TOKEN" "$CARTA_URL/api/units"
curl -fsS -H "Authorization: Bearer $TOKEN" -o carta-openapi.json "$CARTA_URL/api/openapi/full.json"

# Write: a JSON body, as the document describes it
curl -fsS -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name": "Lime", "icon": "🍋"}' "$CARTA_URL/api/ingredients"
```

- Le jeton de session vaut une session de l'admin, avec tous ses droits : gardez-le comme le mot de passe. Il expire au bout de `JWT_EXPIRES_IN` (7 jours par défaut) et prend fin plus tôt quand le mot de passe change, avec « Se déconnecter partout » ou après la restauration d'une sauvegarde : le script se reconnecte alors.
- Une erreur répond toujours en JSON `{ "error": "…", "details": … }` : `error` est un message dans la langue de l'en-tête `Accept-Language` (anglais par défaut), `details` précise certaines erreurs (champs refusés d'une requête invalide, éléments qui bloquent une suppression).
- Les limites de requêtes s'appliquent comme dans l'interface (`API_RATE_LIMIT` par minute et par adresse, 10 sauvegardes en 15 minutes) : au-delà, l'API répond 429 avec l'en-tête `Retry-After`, en secondes.

### Remplacer ou trier la composition d'une carte

Un onglet, un script et un agent peuvent changer la même carte. Trois requêtes envoient une liste entière et pourraient effacer ce qu'un autre vient d'enregistrer. Elles exigent donc la version de la composition lue :

| Requête | Ce qu'elle envoie |
| --- | --- |
| `PUT /api/menus/{id}` avec `cocktails` ou `bottles`, même vide | la nouvelle liste |
| `POST /api/menu-bottles/menu/{menuId}/reorder` | `ids`, toutes les bouteilles de la carte dans leur nouvel ordre |
| `POST /api/menu-sections/menu/{menuId}/sections/reorder` | `sectionIds`, toutes les sections dans leur nouvel ordre |

1. Lire la carte : `GET /api/menus/{id}` donne la composition et sa `compositionVersion`.
2. Changer la liste lue.
3. L'envoyer avec cette `compositionVersion`, dans le corps de la requête.

```sh
# Hides the cocktail 12 of the menu 3, and keeps everything else as it was read
MENU=$(curl -fsS -H "Authorization: Bearer $TOKEN" "$CARTA_URL/api/menus/3")
jq '{compositionVersion, cocktails: [.cocktails[] | {cocktailId, menuSectionId, position, isHidden: (.isHidden or .cocktailId == 12)}]}' <<< "$MENU" |
  curl -sS -X PUT -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d @- "$CARTA_URL/api/menus/3"
```

- **`400`, `details.reason` vaut `compositionVersionMissing`** : la requête n'a pas de version. Rien n'est enregistré.
- **`409`, `details.reason` vaut `compositionVersionStale`** : la carte a changé depuis la lecture. Rien n'est enregistré, même si la liste ou l'ordre envoyés sont identiques. Relisez la carte, puis refaites votre changement sur la liste qu'elle contient maintenant. N'envoyez jamais l'ancienne liste avec la nouvelle version : elle effacerait ce qui a changé.
- La version est un texte à renvoyer tel quel. Elle change à chaque modification des sections ou des éléments de la carte : ajout, retrait, ordre, section, visibilité, synchronisation, suppression d'un cocktail ou d'une bouteille.
- Une modification qui ne change rien (même nom de section, élément déjà masqué) garde la version. Un tri accepté la change toujours, même s'il envoie l'ordre actuel.
- Les autres champs de `PUT /api/menus/{id}` (nom, publication…) et les requêtes qui visent une section ou des bouteilles précises n'ont pas besoin de version. Sans liste, `PUT /api/menus/{id}` n'en vérifie aucune et n'en répond aucune : la carte a pu changer depuis votre lecture. Relisez-la avant d'envoyer une liste ou un ordre.
- Une écriture de la composition répond `composition: { previousVersion, version }`. Pour enchaîner sans relire, vérifiez que `previousVersion` est la version que vous aviez : votre version devient alors `version`. Sinon, la carte a changé ailleurs : relisez-la.

### Remplacer une recette

La même règle protège les recettes. `PUT /api/cocktails/{id}` avec `ingredients` ou `instructions`, même vide, remplace toute la liste et exige la `recipeVersion` lue avec le cocktail.

1. Lire le cocktail : `GET /api/cocktails/{id}` donne la recette et sa `recipeVersion`.
2. Changer la recette lue.
3. L'envoyer avec cette `recipeVersion`, dans le corps de la requête.

```sh
# Replaces the steps of the cocktail 12, and leaves its other fields as they are
RECIPE=$(curl -fsS -H "Authorization: Bearer $TOKEN" "$CARTA_URL/api/cocktails/12")
jq '{recipeVersion, instructions: ["Shake with ice", "Strain"]}' <<< "$RECIPE" |
  curl -sS -X PUT -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d @- "$CARTA_URL/api/cocktails/12"
```

- **`400`, `details.reason` vaut `recipeVersionMissing`** : la requête n'a pas de version. Rien n'est enregistré.
- **`409`, `details.reason` vaut `recipeVersionStale`** : la recette a changé depuis la lecture. Rien n'est enregistré. Relisez le cocktail, puis refaites votre changement sur la recette qu'il contient maintenant. N'envoyez jamais l'ancienne liste avec la nouvelle version : elle effacerait ce qui a changé.
- La version est un texte à renvoyer tel quel. Elle change quand change un champ que `PUT /api/cocktails/{id}` peut écrire : nom, description, notes, tags, disponibilité, ingrédients ou étapes. La photo ne la change pas.
- Les autres champs n'ont pas besoin de version, et la réponse n'en donne alors aucune : la recette a pu changer depuis votre lecture. Relisez-la avant d'envoyer une liste. Une version envoyée sans liste est contrôlée quand même.
- Une réponse qui contient `recipeVersion` donne la nouvelle version : vous pouvez enchaîner sans relire.
- La suppression d'une bouteille, d'une catégorie ou d'un ingrédient change les recettes qui l'utilisent ou la préfèrent. Sa réponse les liste dans `recipes: [{ id, previousVersion, version }]`. Si `previousVersion` est la version que vous aviez, retirez l'élément supprimé de votre copie et continuez avec `version`. Sinon, relisez la recette.

Dans l'éditeur, une recette modifiée ailleurs n'efface pas la saisie en cours. L'admin montre ce qui est enregistré, demande quoi garder pour chaque champ changé des deux côtés, et n'envoie rien avant un nouveau clic sur « Enregistrer ».

## Mise à jour

**Si la publication est en cours ou en échec**, suspendez les téléchargements automatiques. Les alias `:X.Y`, `:X` et `:latest` du backend et du frontend changent séparément. Une panne entre les deux écritures peut prolonger le décalage, même si un tag Git plus récent existe. Gardez les conteneurs en service et épinglez les deux lignes `image:` sur la même version complète déjà annoncée et vérifiée. Après la [reprise de la publication](../README.md#recovering-a-release), vérifiez que les deux services désignent la même version et la même révision, chacun avec l’empreinte de sa propre image versionnée. Si l’un des deux alias manque, gardez les versions épinglées. Si une migration a déjà eu lieu, consultez le [retour arrière](#retour-arrière) avant de changer de version.

1. Lire les sections d'[`UPGRADING.md`](../UPGRADING.md) de toutes les versions entre la vôtre et la nouvelle, et faire leurs actions « Before upgrading ». Ce guide ne les recopie pas.
2. Suspendre [le cron de sauvegarde](#export-automatique-par-cron), conserver le dernier ZIP dont la restauration a été vérifiée et faire une [sauvegarde à froid](#sauvegarde-à-froid-des-volumes).
3. Changer le tag des deux lignes `image:` de `docker-compose.prod.yml` (par exemple `:1.23` → `:1.24`). Avec un tag `:X.Y`, les correctifs de la même mineure arrivent par un simple `pull`. Si la version demande un nouveau fichier compose, téléchargez celui de son tag et remettez-y vos modifications (port, volumes). Les variables facultatives (`SQLITE_WAL`, `TRUST_PROXY`, limites de débit…) restent dans `.env` : si vous les aviez ajoutées à la liste `environment` d'un fichier compose de la v1.15.0 ou plus ancien, mettez-les dans `.env` au lieu de les remettre dans le nouveau fichier.
4. Télécharger et redémarrer :

   ```bash
   docker compose -f docker-compose.prod.yml pull
   docker compose -f docker-compose.prod.yml up -d --wait
   ```

5. Vérifier la version : `curl -s http://localhost/api/health`. Puis faire les actions « After upgrading » d'`UPGRADING.md`. Tester le script dans un dossier vide et [vérifier la restauration du ZIP](#tester-une-restauration) sur une installation séparée avant de réactiver le cron.

**Rappel dans l'administration.** Après une mise à jour, le backend écrit dans son journal les actions obligatoires des versions sautées, lues dans les notes de version embarquées dans l'image (une ligne par action, avec sa version et « before » ou « after »). L'administration les affiche dans un bandeau, sur toutes les pages, jusqu'au clic sur « J'ai fait ces actions ». Les actions « before » s'y trouvent aussi, à vérifier après coup : elles devaient être faites avant de lancer la nouvelle version. `UPGRADING.md` reste la référence. Le bandeau n'apparaît qu'à partir de la mise à jour qui suit la première version qui l'embarque : avant, la version précédente n'était pas enregistrée. Une version de développement (`dev`) n'enregistre rien et n'affiche rien.

**Copie avant migration.** Au démarrage, quand la nouvelle image apporte une migration de la base, le backend copie d'abord la base dans `/app/data/backups/pre-migrate-<date>.db` (le journal affiche `Database backed up to …`, ou `Database unchanged since backup …` quand la base n'a pas changé depuis la copie précédente, qui sert alors), puis applique la migration (`Applying migration …`). Cette copie ne contient pas les photos : elle sert au [retour arrière](#retour-arrière). Si une migration échoue, le backend refuse de démarrer et indique le nom de la copie la plus récente, si elle existe : suivez [README › "Recovering from a failed migration"](../README.md#recovering-from-a-failed-migration).

Le backend réserve la date dans un répertoire caché `.pre-migrate-<date>` du même volume. Après avoir copié tous les fichiers, il renomme les éventuels `-wal` et `-shm`, puis le `.db` en dernier. En cas d’échec, il s’arrête avant la rotation et la migration. Après un arrêt brutal, le répertoire caché ou des annexes sans `.db` peuvent subsister et occuper de la place. Le backend les ignore pour la sélection et la rotation, et évite de réutiliser leurs noms. Ne les rattachez jamais à une autre copie.

Après une publication normale, le backend garde les 10 copies les plus récentes. Si le démarrage s’interrompt après le dernier renommage ou si celui-ci prend effet malgré une erreur, il peut rester plus de 10 copies complètes. Un redémarrage sans changement de la base ni du WAL ne lance pas la rotation. La prochaine publication normale rétablit la limite.

**Avant toute restauration**, vérifiez un duplicata de la base avec son propre `-wal` s’il existe, sur une instance isolée. Contrôlez la présence des données attendues. Une ancienne image a pu laisser un fichier tronqué sous son nom définitif. Même en cas de refus `P3009`, le journal peut désigner ce fichier car il se fie au nom. Conservez les originaux et ne supprimez rien sur le seul critère du nom.

Pour repérer les copies les plus récentes, comparez les horodatages dans les noms `pre-migrate-<date>.db`. Les dates de modification affichées par `ls -l` sont celles des fichiers d’origine, conservées par `cp -p`. Le dossier n’existe pas avant la première tentative de copie.

```bash
docker compose -f docker-compose.prod.yml run --rm --no-deps --entrypoint ls carta-cocktail-backend -l /app/data/backups/
```

## Retour arrière

Suspendre [le cron de sauvegarde](#export-automatique-par-cron) avant de changer de version. Le laisser suspendu tant que le backend n’applique pas les trois plafonds à l’export ou que la restauration du ZIP n’a pas été vérifiée sur une instance isolée.

1. **Avant de changer d'image**, regarder dans le journal du backend si la mise à jour a appliqué une migration. Ce journal disparaît quand le conteneur est recréé, donc par le changement de tag :

   ```bash
   docker compose -f docker-compose.prod.yml logs carta-cocktail-backend | grep -E 'Applying migration|Database backed up|Database unchanged'
   ```

   - Aucune ligne (le journal affiche `No pending migrations to apply.`) : la base n'a pas changé, passer à l'étape 3.
   - `Applying migration …` : une migration a tourné. Repérez la copie que nomme `Database backed up to …`, ou `Database unchanged since backup …` quand la base n'avait pas changé depuis la copie précédente. La liste des copies (commande de [Mise à jour](#mise-à-jour)) permet de vérifier son nom.

   Le journal ne couvre que le conteneur actuel : si le backend a été recréé depuis la mise à jour (changement de `.env`, par exemple), il ne le dit plus. Comparez alors le dossier `backend/prisma/migrations/` des deux versions sur GitHub (`https://github.com/Lulu300/carta-cocktail/tree/v<version>/backend/prisma/migrations`) : un dossier présent seulement dans la nouvelle version est une migration qui a tourné.

2. Si une migration a tourné, restaurer la copie vérifiée avec la nouvelle image encore en place.

   > **Attention : destructif.** La copie remplace la base actuelle : tout ce qui a été saisi depuis la mise à jour est perdu.

   ```bash
   docker compose -f docker-compose.prod.yml stop carta-cocktail-backend
   docker compose -f docker-compose.prod.yml run --rm --no-deps --entrypoint sh carta-cocktail-backend -c '
     B=/app/data/backups/pre-migrate-<date>.db
     cp "$B" /app/data/carta_cocktail.db
     rm -f /app/data/carta_cocktail.db-wal /app/data/carta_cocktail.db-shm
     if [ -f "$B-wal" ]; then cp "$B-wal" /app/data/carta_cocktail.db-wal; fi'
   ```

   La copie revient avec ses sessions : avant l'étape 3, changez `JWT_SECRET` dans `.env` en suivant **uniquement les étapes 1 et 2** de la [rotation de `JWT_SECRET`](#rotation-de-jwt_secret). Ne redémarrez pas le backend maintenant : la nouvelle image appliquerait de nouveau la migration à la copie restaurée. L'étape 3 ci-dessous démarre les deux anciennes images avec le nouveau secret. La copie ramène aussi ses jetons d'API, qui ne dépendent pas de ce secret : révoquez-les séparément après ce démarrage.

3. Remettre le tag précédent sur les deux lignes `image:`, puis :

   ```bash
   docker compose -f docker-compose.prod.yml up -d --wait
   ```

Revenir à une version v1.11.x ou plus ancienne demande aussi son propre fichier compose (pas de `/api/health`, démarrage en root, port 80 jusqu'à v1.7.0) : voir [README › "Running a previous version"](../README.md#running-a-previous-version).

## Mot de passe admin perdu

1. Dans `.env`, ajouter `ADMIN_RESET_PASSWORD=true` (exactement `true`) et mettre le nouveau mot de passe dans `ADMIN_PASSWORD` (12 caractères au moins). `ADMIN_EMAIL` devient l'email de connexion : vérifiez sa valeur, `admin@carta.local` par défaut.
2. Redémarrer avec `docker compose -f docker-compose.prod.yml up -d --wait`. Après validation de la transaction par SQLite, le journal du backend affiche `Admin credentials reset from environment (login email: …)`.

   ```bash
   docker compose -f docker-compose.prod.yml logs carta-cocktail-backend | grep 'Admin credentials reset'
   ```

3. Retirer `ADMIN_RESET_PASSWORD` de `.env` et redémarrer encore (`up -d --wait`) : sinon chaque redémarrage réinitialise le mot de passe.

## Rotation de `JWT_SECRET`

`JWT_SECRET` signe les sessions de l'admin. Le changer déconnecte toutes les sessions ouvertes, sur tous les appareils ; les données ne changent pas. Les jetons d'API n'en dépendent pas : révoquez-les dans Paramètres, ou tous à la fois avec « Se déconnecter partout ». À faire si le secret a fuité, et après avoir remis une base à la main (restauration à froid, copie `pre-migrate` ou `pre-restore`). Une base remise à la main ramène aussi les jetons d'API qu'elle contenait (une copie `pre-restore` garde leurs hash) : révoquez-les ensuite, dans Paramètres ou avec « Se déconnecter partout ».

Le renouvellement de `JWT_SECRET` ne change pas la [clé des copies avant restauration](#copies-avant-restauration). Gardez `.carta-restore.key` en place. Ne différez jamais le renouvellement des sessions pour la rotation des copies.

1. Générer un nouveau secret : `openssl rand -hex 32`.
2. Remplacer la valeur de `JWT_SECRET` dans `.env`.
3. Recréer le backend : `docker compose -f docker-compose.prod.yml up -d --wait`.
4. Se reconnecter dans l'admin.

## HTTPS

Le conteneur frontend sert du HTTP. Pour HTTPS, placez un reverse proxy devant lui (Caddy, Traefik, SWAG…) qui termine TLS :

- **Proxy sur l'hôte** (Caddy, nginx) : publiez le frontend sur l'adresse de bouclage seulement, pour que personne ne contourne le proxy, et sur un port libre (le proxy prend 80 et 443). Dans `docker-compose.prod.yml`, remplacez `"80:8080"` par `"127.0.0.1:8080:8080"`, puis `docker compose -f docker-compose.prod.yml up -d --wait`.
- **Proxy dans Docker** (Traefik, SWAG) : branchez le proxy sur le réseau du projet compose et visez le conteneur `carta-cocktail-frontend`, port **8080** (le seul port que déclare l'image, détecté seul par Traefik). Retirez alors la section `ports` du frontend.

Exemple de `Caddyfile` pour un Caddy installé sur l'hôte (certificat obtenu automatiquement) :

```
carte.monbar.fr {
    reverse_proxy 127.0.0.1:8080
    header Strict-Transport-Security "max-age=31536000"
}
```

- **En-têtes `X-Forwarded-*`** : le proxy doit transmettre `X-Forwarded-For` (Caddy, Traefik et SWAG le font par défaut). L'API s'en sert pour compter les limites de débit par client. Un proxy sur l'hôte ou sur un réseau privé n'a besoin d'aucun réglage ; dans les autres cas (Docker rootless, Podman, Docker Desktop…), voir `TRUST_PROXY` dans [README › "Login limit behind a reverse proxy"](../README.md#login-limit-behind-a-reverse-proxy).
- **Aperçus de liens** : renseignez `PUBLIC_BASE_URL=https://carte.monbar.fr` dans `.env`, puis recréez le backend. Les aperçus d'une carte partagée dans une messagerie (titre, description, photo) ont besoin d'adresses absolues, et derrière le proxy le backend ne voit que `http`.
- **HSTS** s'active sur le proxy, ou dans le conteneur (ligne `Strict-Transport-Security` en commentaire de `frontend/security-headers.conf`) une fois HTTPS en place devant lui, jamais quand le site est servi en HTTP. Une fois activé, les navigateurs refusent le HTTP pour ce domaine pendant toute la durée de `max-age` : activez-le quand HTTPS fonctionne.
- Ne publiez pas le port 3001 du backend : nginx l'atteint par le réseau compose (`docker-compose.prod.yml` ne le publie pas).
- Le reverse proxy ne doit pas mettre en cache `/sw.js` : il transmet tel quel son `Cache-Control: no-cache` (voir [Carte hors ligne](#carte-hors-ligne-et-installation)).

## Carte hors ligne et installation

Le frontend installe un service worker (`/sw.js`) dans le navigateur des invités. Une fois la carte ouverte, elle se rouvre sans réseau : l'application publique, les cartes et les fiches cocktail déjà consultées, et leurs photos. Elle s'installe aussi sur l'écran d'accueil (« Ajouter à l'écran d'accueil »), avec l'icône de l'application.

- **HTTPS obligatoire.** Les navigateurs n'activent un service worker qu'en HTTPS, ou sur `localhost`. Une instance servie en HTTP sur une adresse du réseau local (`http://192.168.1.10`) fonctionne comme avant, sans mode hors ligne ni installation : voir [HTTPS](#https).
- **Données à jour.** Les réponses de `/api/public/` viennent du réseau quand il répond en moins de 3 secondes, du cache sinon. Aucune autre route `/api/` n'est gardée, et l'admin connecté lit toujours le serveur : ses requêtes portent son jeton, que le service worker laisse passer sans les garder. Les pages `/admin` et `/login` se chargent toujours depuis le serveur.
- **Mise à jour.** Après une mise à jour de l'instance, le navigateur trouve le nouveau `/sw.js` au chargement suivant d'une page : le nouveau service worker prend la main, dans tous les onglets du site. Une page publique se recharge d'elle-même sur la nouvelle version. Une page de l'admin ou de connexion ne se recharge pas, pour ne pas perdre une saisie en cours : elle affiche « Une nouvelle version est disponible » avec un bouton « Recharger ». nginx sert `/sw.js` avec `Cache-Control: no-cache` pour qu'aucun cache ne garde l'ancien.

### Désinscrire un service worker bloqué

Si un navigateur reste sur une ancienne version ou affiche une page cassée que le rechargement ne corrige pas :

1. Vérifier que le serveur sert la bonne version : `curl -sI http://localhost/sw.js` répond `200` avec `Cache-Control: no-cache`. Un reverse proxy ou un CDN qui le met en cache bloque la mise à jour pour tous les invités : corrigez sa configuration, puis rechargez la page.
2. Sur le navigateur concerné, effacer les données du site, ce qui désinscrit le service worker et vide ses caches :
   - **Chrome, Edge (ordinateur)** : outils de développement (F12) > Application > Storage > « Clear site data ». Ou `chrome://serviceworker-internals` > « Unregister » sur la ligne du site ;
   - **Firefox** : `about:serviceworkers` > « Unregister », puis Paramètres > Vie privée et sécurité > Cookies et données de sites > Gérer les données > supprimer le site ;
   - **Chrome Android** : Paramètres > Paramètres des sites > Tous les sites > le site > « Effacer et réinitialiser » ;
   - **Safari iOS et iPadOS** : Réglages > Apps > Safari > Avancé > Données de sites web > supprimer le site (sur iOS 17 et plus ancien : Réglages > Safari > Avancé). Une carte ajoutée à l'écran d'accueil garde ses propres données : supprimez l'icône, puis ajoutez-la de nouveau.
3. Recharger la page : elle vient du serveur, et un nouveau service worker s'installe.

Depuis la console du navigateur (F12 > Console, sur une page du site), ces deux lignes font la même chose que l'étape 2 :

```js
navigator.serviceWorker.getRegistrations().then((list) => list.forEach((r) => r.unregister()));
caches.keys().then((names) => names.forEach((name) => caches.delete(name)));
```

## Jetons d'API (scripts et clients MCP)

Un jeton d'API permet à un script ou à un client MCP ([serveur MCP](#serveur-mcp-agents-ia)) d'appeler l'API sans le mot de passe admin ni la session du navigateur.

**Créer un jeton.** Admin > Paramètres > « Jetons d'API » (Settings > API tokens) :

1. Donner un nom qui dit ce qui l'utilise (« Home Assistant », « MCP sur mon portable »).
2. Choisir l'accès :
   - **Lecture seule** : requêtes `GET` et `HEAD` seulement ; toute autre méthode reçoit `403` ;
   - **Lecture et écriture** : toute l'API, sauf les routes réservées à la session (plus bas).
3. Choisir la durée : 30, 90 (par défaut) ou 365 jours. Un jeton expire toujours.
4. Cliquer sur « Créer le jeton », puis le copier : il commence par `carta_` et **n'est affiché qu'une fois**. La base n'en garde que le hash (SHA-256) ; la liste montre son nom et ses 4 derniers caractères.

**Appeler l'API.** Le jeton passe dans l'en-tête `Authorization`, comme une session :

```sh
CARTA_TOKEN='carta_…'   # le jeton copié dans Paramètres
curl -fsS -H "Authorization: Bearer $CARTA_TOKEN" https://carte.mon-bar.fr/api/cocktails
# Avec un jeton en lecture et écriture : met une bouteille à 40 %
curl -fsS -X PUT -H "Authorization: Bearer $CARTA_TOKEN" -H 'Content-Type: application/json' \
  -d '{"remainingPercent": 40}' https://carte.mon-bar.fr/api/bottles/12
```

- **Routes réservées à la session**, refusées à tout jeton (`403`) : la gestion des jetons (`/api/api-tokens`), le compte admin (`PUT /api/settings/profile`), « Se déconnecter partout » (`POST /api/auth/logout-all`) et les sauvegardes (`/api/backup`). Un script de sauvegarde se connecte donc avec l'email et le mot de passe ([export par cron](#export-automatique-par-cron)).
- Un jeton révoqué, expiré ou inconnu reçoit `401`. La liste garde les jetons expirés, marqués « Expiré », jusqu'à leur révocation. Au plus 20 jetons non expirés.
- La limite de l'API (`API_RATE_LIMIT`, 600 requêtes par minute et par adresse) compte aussi les requêtes des jetons.
- **Révoquer** un jeton dans la liste le supprime : il est refusé à la requête suivante. « Se déconnecter partout » supprime **tous** les jetons, en plus des sessions, comme la restauration d'une sauvegarde. Changer le mot de passe ou `JWT_SECRET` ne les touche pas.

## Serveur MCP (agents IA)

L'instance sert un serveur [MCP](https://modelcontextprotocol.io) (Model Context Protocol) à `https://<votre domaine>/api/mcp` : un agent IA (Claude Code, Claude Desktop, un agent Cloudflare…) y trouve des outils pour consulter la carte et le stock, et les modifier. Transport Streamable HTTP, sans session. La route passe par le proxy nginx de l'image frontend comme le reste de `/api/` : rien à configurer. Le MCP répond à la même adresse et sur le même port que le site : aucun port à exposer dans le fichier compose. Un reverse proxy placé devant doit seulement transmettre `/api/` et l'en-tête `Authorization`, ce que fait sa configuration par défaut. Admin > Paramètres > « Serveur MCP : connexion » affiche l'adresse (calculée depuis celle de la page) et la commande Claude Code à copier ; la fenêtre d'un jeton tout juste créé propose cette commande avec le jeton déjà rempli.

**Jeton.** Créez un [jeton d'API](#jetons-dapi-scripts-et-clients-mcp) pour chaque client, nommé d'après lui (« Claude Code sur mon portable »). **Choisissez la lecture seule par défaut** : un agent a tous les droits de son jeton, et peut se tromper. Ne prenez la lecture et écriture que pour un agent qui doit écrire, et révoquez le jeton quand il ne sert plus. La session de l'admin (JWT) marche aussi, mais elle expire et donne tous les droits.

**Outils.**

| Outil | Jeton | Ce qu'il fait |
| --- | --- | --- |
| `list_cocktails`, `get_cocktail` | lecture seule | Cocktails et recettes |
| `list_cocktail_availability`, `get_cocktail_availability` | lecture seule | Cocktails réalisables avec le stock, nombre de verres, ingrédients qui manquent |
| `list_shortages` | lecture seule | Catégories sous leur seuil d’alerte, avec le stock souhaité à atteindre (liste de courses) |
| `list_bottles`, `get_bottle` | lecture seule | Bouteilles et niveau restant |
| `list_categories`, `list_ingredients`, `list_units` | lecture seule | Ce qu'il faut pour écrire une recette |
| `list_menus`, `get_menu` | lecture seule | Cartes et leur composition, avec sa version (`get_menu`) |
| `update_bottle` | lecture et écriture | Ajuster le niveau d'une bouteille (ou un autre champ) |
| `create_cocktail`, `update_cocktail` | lecture et écriture | Créer ou modifier un cocktail. Remplacer les ingrédients ou les étapes demande la `recipeVersion` lue avec `get_cocktail` |
| `update_menu` | lecture et écriture | Publier une carte, y ajouter ou en retirer des cocktails (ou des bouteilles, sur une carte personnelle). Une liste demande la `compositionVersion` lue avec `get_menu` |
| `exclude_menu_bottles`, `restore_menu_bottles` | lecture et écriture | Retirer des bouteilles des cartes Apéritifs et Digestifs, puis les remettre |
| `preview_cocktail_import` | lecture et écriture | Aperçu de l'import d'un fichier de cocktail : n'écrit rien, mais l'API le reçoit en `POST` |

- Un jeton en lecture seule ne voit pas les outils d'écriture.
- Aucun outil ne supprime, ne restaure une sauvegarde ni ne « déconnecte partout » : ces actions restent dans l'admin.
- Chaque outil appelle une route de l'API avec le même jeton : mêmes contrôles, et mêmes erreurs (statut, message, `details`), dans la langue de l'en-tête `Accept-Language` du client. Un appel d'outil compte pour deux requêtes dans `API_RATE_LIMIT` : celle du client MCP, et celle de l'outil vers l'API. Avec `TRUST_PROXY=0`, ou une liste qui n'inclut pas l'adresse du backend lui-même, la requête de l'outil vers l'API est comptée sous l'adresse du backend, dans un compteur partagé par tous les clients MCP.
- `update_menu` avec une liste suit la [règle de l'API](#remplacer-ou-trier-la-composition-dune-carte) : l'agent lit la carte avec `get_menu`, puis envoie la liste entière avec la `compositionVersion` de cette même réponse. Sans elle (`400`) ou si la carte a changé entre-temps (`409`), l'outil répond une erreur et rien n'est enregistré. Aucun outil ne trie les bouteilles ou les sections : [Code Mode côté serveur](#code-mode-côté-serveur-search-et-execute) peut le faire.
- `update_cocktail` avec une liste suit la [même règle](#remplacer-une-recette) : l'agent lit le cocktail avec `get_cocktail`, puis envoie la liste entière avec la `recipeVersion` de cette même réponse. Sans elle (`400`) ou si la recette a changé entre-temps (`409`), rien n'est enregistré.
- Un outil attend la réponse de l'API 30 secondes au plus, puis répond une erreur `504`.
- Les schémas d'entrée et de sortie des outils sont ceux de l'API (document OpenAPI), écrits en entier, sans référence : un client Code Mode en tire une API TypeScript.

**Claude Code.** Remplacez l'adresse et le jeton :

```sh
claude mcp add --transport http carta https://carte.mon-bar.fr/api/mcp \
  --header "Authorization: Bearer carta_…"
```

`--scope user` l'ajoute à tous vos projets, et `claude mcp list` vérifie la connexion.

**Claude Desktop.** Ses connecteurs personnalisés ne prennent pas d'en-tête `Authorization` fixe : passez par le pont local [`mcp-remote`](https://www.npmjs.com/package/mcp-remote) (Node.js requis). Dans `claude_desktop_config.json` (Paramètres > Développeur > Modifier la configuration), puis redémarrez Claude Desktop :

```json
{
  "mcpServers": {
    "carta": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://carte.mon-bar.fr/api/mcp",
        "--header",
        "Authorization:${CARTA_AUTH}"
      ],
      "env": { "CARTA_AUTH": "Bearer carta_…" }
    }
  }
}
```

L'en-tête s'écrit sans espace après `Authorization:`, et le jeton passe par `env` : `mcp-remote` documente cette forme, car Claude Desktop coupe mal les arguments qui contiennent une espace sous Windows.

**Client Code Mode (Cloudflare Agents SDK).** Sans [Code Mode côté serveur](#code-mode-côté-serveur-search-et-execute), le modèle écrit du code qui appelle les outils, exécuté dans un bac à sable de Cloudflare (Worker Loader) ; le serveur Carta reste un serveur MCP ordinaire. Dans un agent :

```ts
import { Agent } from 'agents';
import { createCodeTool } from '@cloudflare/codemode/ai';
import { DynamicWorkerExecutor } from '@cloudflare/codemode';

export class BarAgent extends Agent<Env> {
  async onStart() {
    // Idempotent for the same name and URL. The headers are kept in the storage of the Durable Object.
    await this.addMcpServer('carta', 'https://carte.mon-bar.fr/api/mcp', {
      id: 'carta',
      transport: {
        type: 'streamable-http',
        headers: { Authorization: `Bearer ${this.env.CARTA_MCP_TOKEN}` },
      },
    });
  }

  async codeTool() {
    await this.mcp.waitForConnections({ timeout: 10_000 });
    return createCodeTool({
      tools: this.mcp.getAITools({ serverId: 'carta' }),
      executor: new DynamicWorkerExecutor({ loader: this.env.LOADER }),
    });
  }
}
```

Avec, dans `wrangler.jsonc`, `"compatibility_flags": ["nodejs_compat"]` et `"worker_loaders": [{ "binding": "LOADER" }]`, et le jeton en secret : `npx wrangler secret put CARTA_MCP_TOKEN`. L'outil rendu par `codeTool()` se donne au modèle comme tout outil du SDK AI (`streamText({ tools: { codemode } })`). Le SDK Code Mode est marqué expérimental par Cloudflare : vérifiez sa documentation.

Quand [Code Mode côté serveur](#code-mode-côté-serveur-search-et-execute) est activé, le code tourne chez Carta : l'agent n'a plus besoin de `createCodeTool`, ni de Worker Loader ni de `DynamicWorkerExecutor`. Il donne au modèle les outils du serveur, `search` et `execute` compris :

```ts
const result = streamText({
  model,
  tools: this.mcp.getAITools({ serverId: 'carta' }),
  prompt: 'Which spirits are almost empty?',
});
```

### Code Mode côté serveur (`search` et `execute`)

En plus des outils ci-dessus, le serveur peut exposer les deux outils du [Code Mode de Cloudflare](https://developers.cloudflare.com/agents/model-context-protocol/codemode/), avec les mêmes noms : l'agent écrit une courte fonction JavaScript, et le serveur l'exécute.

- `search({ code })` : le code lit le document OpenAPI des opérations que ce jeton peut appeler, avec `await codemode.spec()` (références `$ref` déjà résolues), et ne renvoie que ce qu'il cherche. Pas de réseau.
- `execute({ code })` : le code appelle l'API avec `await codemode.request({ method, path, query, body })`, qui répond `{ status, body }`. Une réponse d'erreur rejette la promesse avec une `Error` qui porte le `status` et le `body` de l'API (`{ error, details }`).

**Désactivé par défaut.** Admin > Paramètres > « Serveur MCP : Code Mode » l'active, après confirmation, et le désactive. Le changement vaut dès la requête MCP suivante : désactivé, `search` et `execute` disparaissent de la liste des outils, et les appeler échoue. Seule la session de l'admin peut changer ce réglage (`PUT /api/settings/code-mode`) : aucun jeton d'API, même en lecture et écriture, ne peut activer l'exécution de code.

**Risques.** Le code écrit par l'agent s'exécute sur le serveur, avec les droits de son jeton. Il tourne dans un bac à sable, [QuickJS](https://github.com/justjake/quickjs-emscripten) compilé en WebAssembly, jamais dans le moteur de Node : il n'a ni `require`, ni `process`, ni `fetch`, ni système de fichiers, ni minuteries. Chaque exécution a son propre fil d'exécution (worker thread de Node), arrêté à la fin ou dès qu'une limite est atteinte, où que soit le code : le serveur continue de répondre pendant que le code calcule. `codemode.request()` est sa seule sortie, et elle a le même périmètre que les outils :

- les opérations admin du document OpenAPI seulement, sans les routes qui prennent un fichier (photo, import de bouteilles) ;
- jamais de `DELETE`, ni les routes réservées à la session (jetons, compte, « Se déconnecter partout », sauvegardes, ce réglage), même avec la session de l'admin ;
- un jeton en lecture seule n'écrit pas ;
- chaque requête passe par l'API avec le même jeton : mêmes contrôles, même limite `API_RATE_LIMIT` (un appel d'`execute` compte pour une requête, plus une par `codemode.request()`), mêmes erreurs, et 30 secondes au plus par requête.

Activez-le seulement pour des agents de confiance, et gardez des jetons en lecture seule quand ils n'ont pas à écrire.

**Limites d'une exécution.**

| Limite | Valeur | Au-delà |
| --- | --- | --- |
| Durée | 10 s, démarrage et attente des requêtes compris | Erreur, l'exécution est arrêtée et ses requêtes annulées |
| Calcul | 1 s de calcul du code (hors attente des requêtes) | Erreur, l'exécution est arrêtée, même dans une fonction native de QuickJS |
| Mémoire | 64 Mo pour QuickJS, 96 Mo au plus de mémoire WebAssembly | `out of memory` dans le code |
| Pile | 128 Kio | `stack overflow` dans le code ; une récursion que QuickJS ne contrôle pas arrête l'exécution |
| Code reçu | 20 000 caractères | Erreur, rien n'est exécuté |
| Appels au serveur | 50 par exécution, `codemode.spec()` compris (le document ne passe qu'une fois) | Les suivants rejettent avec le statut `429` |
| Argument d'un appel | 5 Mo de JSON | L'appel rejette, sans être envoyé |
| Réponse | 24 000 caractères (environ 6 000 tokens, comme chez Cloudflare) | Coupée, avec la marque `--- TRUNCATED ---` |
| Exécutions simultanées | 2, et 4 en attente | Les suivantes sont refusées aussitôt : erreur `429` (« Le serveur exécute déjà autant de code qu'il le peut »), à réessayer |

Chaque exécution démarre son fil d'exécution : environ 20 ms avant que le code ne tourne (mesuré dans l'image sur un processeur arm64 récent ; davantage sur une machine lente).

**Exemples d'appel.** Arguments de `search`, pour lister les opérations :

```json
{
  "code": "async () => { const spec = await codemode.spec(); return Object.entries(spec.paths).flatMap(([path, methods]) => Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`)); }"
}
```

Arguments d'`execute`, pour les spiritueux presque vides :

```json
{
  "code": "async () => { const { body } = await codemode.request({ method: 'GET', path: '/api/bottles', query: { type: 'SPIRIT' } }); return body.filter((b) => b.remainingPercent < 20).map(({ id, name, remainingPercent }) => ({ id, name, remainingPercent })); }"
}
```

Arguments d'`execute`, pour inverser les sections de la carte 3. La version vient de la même lecture que l'ordre changé ; une [réponse `409`](#remplacer-ou-trier-la-composition-dune-carte) rejette la promesse, et l'agent relit la carte :

```json
{
  "code": "async () => { const { body: menu } = await codemode.request({ method: 'GET', path: '/api/menus/3' }); const sectionIds = menu.sections.map(({ id }) => id).reverse(); return (await codemode.request({ method: 'POST', path: '/api/menu-sections/menu/3/sections/reorder', body: { sectionIds, compositionVersion: menu.compositionVersion } })).body; }"
}
```

Le réglage est enregistré dans la base, mais une restauration le désactive toujours, quelle que soit la valeur de la sauvegarde : comme les jetons d'API, qu'elle supprime, un réglage qui permet d'exécuter du code ne revient pas en silence depuis une autre instance. Réactivez-le dans Paramètres si besoin.

## Intégrer la carte dans le site du bar

Par défaut, aucun site ne peut afficher la carte dans une iframe. Admin > Paramètres > « Intégrer la carte dans un site » liste les sites autorisés, une adresse par ligne (`https://www.mon-bar.fr`, sans chemin ; `http://` est refusé, sauf pour `localhost` et `127.0.0.1`), et donne le code `<iframe>` à coller dans le site.

- Seules les pages `/menu/…` deviennent intégrables. La liste des cartes (`/`), la connexion, l'admin, l'API et les photos gardent `frame-ancestors 'none'` et `X-Frame-Options: DENY`. Dans le cadre, le lien « Connexion » ouvre la fenêtre entière.
- nginx demande la liste au backend à chaque chargement d'une page `/menu/` : un changement s'applique au chargement suivant, sans redémarrage. Si le backend ne répond pas dans les 3 secondes, la page reste servie, mais non intégrable.
- La liste est enregistrée dans la base : une restauration ramène celle de la sauvegarde, et une sauvegarde faite avant cette fonction ramène une liste vide (ressaisissez alors les sites).
- Un site en HTTPS ne peut intégrer qu'une instance servie elle aussi en HTTPS : les navigateurs bloquent un cadre en HTTP.
- Le reverse proxy ne doit pas ajouter son propre `X-Frame-Options` ou `Content-Security-Policy` (SWAG : lignes `add_header X-Frame-Options` de `ssl.conf`, en commentaire par défaut) : il bloquerait le cadre quoi que dise la liste.
- Vérifier : `curl -sI https://carte.mon-bar.fr/menu/<slug> | grep -i -e frame-ancestors -e x-frame-options` montre `frame-ancestors 'self' https://www.mon-bar.fr` et aucun `X-Frame-Options`.

## Mise à jour depuis une ancienne version

Si l'instance a sauté plusieurs versions, appliquez dans l'ordre les sections d'[`UPGRADING.md`](../UPGRADING.md) de chaque version sautée (récupération des photos de v1.5.0, droits des volumes de v1.12.0, port 8080 du frontend, port 3001 non publié…). `UPGRADING.md` et les notes de version font référence : ce guide ne les recopie pas.
