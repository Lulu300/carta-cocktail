---
id: C-125
title: "Empêcher la réouverture sur une base et des photos dépareillées après une restauration interrompue"
phase: C
lane: backend
criticite: haute
effort: M
status: done
owner: agent
depends_on: [C-99]
touches: [backend/src/services/backupService.ts, backend/src/services/maintenance.ts, backend/src/services/maintenance.test.ts, backend/src/index.ts, backend/docker-entrypoint.sh, backend/src/bootstrap/, backend/src/scripts/, backend/src/routes/backup.test.ts, backend/src/routes/restoreMaintenance.test.ts, backend/src/routes/restoreInterruption.test.ts, backend/src/test/restoreChild.ts, backend/src/index.test.ts, scripts/upgrade-test/test/, docs/operations.md]
sources: []
branch: feature/C-125-interrupted-restore-recovery
pr: 504
---

## Contexte

[La restauration ZIP](C-05-backup-robust.md) remplace la base et les photos sur deux volumes. [C-70](C-70-backup-photo-integrity.md) contrôle les photos avant remplacement et [C-97](C-97-restore-maintenance.md) suspend les accès pendant la bascule. [C-99](C-99-pre-restore-retention.md) conserve des copies de la base seule. Le dossier `complete/` marque la publication de la copie de précaution avant le remplacement. Il ne prouve ni le succès de l’import ni la concordance des photos.

## Problème constaté

**Risque déduit du code sur `211c4470`, sans reproduction ni incident observé.** Dans [backupService.ts](../../../backend/src/services/backupService.ts), `installBackup` renomme la base préparée à la place de la base active, renseigne `rollbackPath`, puis appelle `swapUploads`. Les anciennes entrées sont mises de côté, puis les nouvelles déplacées une à une. La liste `movedIn` reste en mémoire.

Après le renommage, une exception rattrapée pendant ces déplacements ou la reconnexion déclenche une tentative de retour arrière. Si elle échoue, [la maintenance](../../../backend/src/services/maintenance.ts) garde les accès suspendus dans le processus courant grâce à `recoveryRequired`. Un arrêt brutal peut empêcher ce traitement. Au redémarrage, ni `movedIn` ni `recoveryRequired` ne subsistent en mémoire.

Les configurations Compose [locale](../../../docker-compose.yml) et [de production](../../../docker-compose.prod.yml) prévoient `restart: unless-stopped`. [L’entrypoint](../../../backend/docker-entrypoint.sh) lance normalement les migrations et le seed avant le serveur. Au [démarrage direct](../../../backend/src/index.ts), [reportUploadsCheck](../../../backend/src/services/uploadsCheck.ts) avertit sur le montage, les photos manquantes ou les fichiers potentiellement orphelins sans bloquer l’écoute. Si le processus s’arrête juste après le remplacement de la base, une recette restaurée pourrait afficher l’ancienne photo au même chemin. Le nombre de références et de fichiers pourrait rester identique alors que les octets diffèrent.

## Ce qu'il faut faire

Établir le comportement au premier redémarrage et aux suivants. Protéger les deux chemins de démarrage tant que la cohérence de l’ensemble ne peut être établie. Distinguer une tentative inachevée, un retour arrière sûr et une restauration acquise après reconnexion. Documenter les limites et la reprise opérateur dans le [guide d’exploitation](../../operations.md#contrôler-la-restauration-et-reprendre-après-un-refus). Le mécanisme reste à choisir.

## Critères d'acceptation

- [x] En cas de doute après interruption, le lancement direct bloque avant écoute et travaux différés. L’entrypoint bloque avant toute migration, résolution du socle ou exécution du seed. Aucune lecture publique ou privée, écriture, requête MCP ou photo ne donne accès à un ensemble incertain, même après plusieurs redémarrages.
- [x] Un diagnostic exploitable sans données privées oriente vers la reprise hors ligne. Les deux volumes, annexes SQLite, recours, fichiers préparés ou mis de côté et éléments de sécurité nécessaires restent disponibles. En cas de doute, suspendre la rotation et tout nettoyage destructif. Ne jamais relancer l’import automatiquement.
- [x] Après succès confirmé ou retour arrière vérifié, les données et le contenu des photos correspondent au même état. Un redémarrage ordinaire reste possible. Une erreur de nettoyage ou de rotation ne défait pas un succès. En phase `retaining`, les lectures et écritures ordinaires reprennent et une sauvegarde concurrente reste refusée avec 409.
- [x] La procédure de reprise permet à l’opérateur de contrôler un état sain sur duplicata, de préserver les originaux et de rouvrir explicitement les accès après vérification, sans réappliquer automatiquement le ZIP.

## Tests à ajouter ou adapter

Uniquement sur **copies synthétiques isolées et jetables**, avec processus dédiés. Préparer deux états distincts ayant les mêmes nombres de références et de fichiers, dont une photo de même chemin et de contenu différent. Comparer les lignes, les chemins et les octets effectivement servis. Vérifier les recours et leurs annexes avant et après chaque reprise, en WAL et en journal DELETE.

1. Synchroniser un arrêt brutal du seul processus d’essai avant puis après le renommage de la base, pendant la mise à l’écart des anciennes photos, entre deux déplacements entrants, avant la reconnexion et pendant un retour arrière. Couvrir un renommage effectif signalé en erreur. Relancer par les deux chemins et contrôler l’ordre des opérations et l’absence d’accès en cas de doute.
2. Comparer à une exception rattrapée avec retour arrière réussi puis en échec, et à une simple déconnexion du client. Réutiliser les témoins de [bascule](../../../backend/src/routes/backup.test.ts) et de [maintenance](../../../backend/src/routes/restoreMaintenance.test.ts).
3. Vérifier une restauration normale, une interruption après reconnexion pendant la rétention, la conservation d’une écriture déjà acceptée, un redémarrage ordinaire et une reprise opérateur. Contrôler les accès, la base et les photos après réouverture.

## Points d'attention

- Suivre les consignes sur les [copies avant restauration](../../operations.md#copies-avant-restauration) et la [reprise à froid](../../operations.md#restauration-à-froid-des-volumes). Suspendre les accès, préserver les deux volumes ensemble, la clé de l’installation et le plancher de session applicable. Ne pas mélanger les journaux SQLite. Vérifier intégrité, clés étrangères et correspondance des photos avec un état sain. En cas de remise manuelle, renouveler le secret de session et révoquer séparément les jetons API avant réouverture. Aucun redémarrage à l’aveugle.
- Sérialiser avec [F-29](F-29-precise-stock-model.md) pour `backupService.ts`, l’entrypoint, les contrôles de démarrage, les tests de restauration et `docs/operations.md`. Revoir les chemins intégrés avant intervention. La conversion du stock et les décisions de service restent hors périmètre.
- Distinguer l’arrêt du processus d’une panne du stockage ou d’une coupure de courant. Aucun essai sur une installation, une sauvegarde ou des photos réelles.

## Journal

- 2026-12-29 — Hypothèse préexistante relevée en préparant la reprise de F-29 pendant [F-28](F-28-stock-precision-study.md). Lecture seule sur `211c4470`. Aucun essai ni début de mise en œuvre.
- 2026-12-29 — Reproduction sur services de `b1f210bc`, uniquement sur données synthétiques. En WAL et DELETE, une erreur après renommage effectif de la base rendait la ligne B avec la photo A après HTTP 500. Après déplacement entrant signalé en erreur, A revenait avec sa photo, mais un chemin propre à B servait encore les octets B. Aucun incident réel constaté.
- 2026-12-29 — Dossier exclusif `<base>.restore-pending` vérifié avant les deux démarrages. Sous maintenance, chaque déplacement doit être établi pour autoriser le retour. Le recours et les octets réinstallés sont vérifiés séparément des mouvements de photos. En cas de doute, maintien du blocage et conservation des préparations, du ZIP temporaire et des recours. La reconnexion suivie du retrait confirmé précède les écritures admises pendant la rotation.
- 2026-12-29 — Tests associés précisés dans `touches`. La suite dédiée et son processus enfant isolent les arrêts brutaux et les relances du fichier SQLite partagé de Vitest. Le test de maintenance couvre l’échec de la seconde reconnexion. Les interruptions par SIGKILL et les erreurs injectées ne simulent ni perte d’alimentation ni panne du stockage. Critères laissés ouverts pour la relecture et la validation complète.
- 2026-12-29 — Notes de version. Garder les images épinglées à la même version vérifiée et une sauvegarde à froid contrôlée des deux volumes. En cas de blocage, suivre la [reprise hors ligne](../../operations.md#reprise-hors-ligne-après-une-interruption) sur duplicata avant toute réouverture. Ne jamais lever le témoin sur un original ni rejouer le ZIP à l’aveugle.
- 2026-12-29 — Contre-lecture de `d271fd53`. Le guide distingue le recours non publié, la base absente ou incomplète pendant le retour et les écritures admises après reconnexion. Sur le remplacement vérifié, relances coupées, configurer le secret à l’arrêt. Retirer seulement un témoin vide identifié, ne rien créer ni retirer en cas d’absence établie et expliquée, rester bloqué en cas de doute. Recréer le backend en isolation, révoquer les jetons et contrôler Code Mode, données et photos sur deux démarrages avant réouverture. Scénarios examinés sur papier, sans intervention sur une installation.
- 2026-12-29 — La relecture de `d271fd53` a relevé un risque de faux positif dans les tests, sans perte de recours constatée. Avant le renommage, l’enfant relève la génération publiée et les empreintes de A fermée, de la copie, de la clé et du reçu. En WAL et DELETE, contrôle du recours sans annexe dès la sortie et après chaque relance, y compris après retour sûr ou écriture admise pendant la rétention. La création ambiguë du témoin précède toute publication. Des altérations sur duplicata vérifient que le contrôle échoue. Aucune modification du code de production.
- 2026-12-29 — Ciblé réussi sur `6b7859034a48fae240355a04225fc99ca8e81658` face à `5c9094ae4f0e8180226afb9116d1ff2d3ade1af4` (24 commandes, validation complète en attente). Sur données synthétiques, les 44 cas de reprise comprennent 22 arrêts de l’enfant par SIGKILL (11 sur 22 en WAL et 11 sur 22 en DELETE). Ces arrêts ne simulent ni panne de stockage ni coupure de courant.
- 2026-12-29 — Même ciblé sur piles isolées. Les deux passages Smoke vérifient après recréation du backend que la photo répond 200 avec un type image et que l’export répond 200 avec un type ZIP et un corps non vide. Playwright vérifie lors d’un import normal le rejet de l’ancienne session, les données et les octets de la photo d’origine après reconnexion, puis le 404 de sa remplaçante. Les 88 exécutions réunissent 84 parcours et quatre préparations de session. Les neuf appels de connexion sont inclus dans les totaux des quatre piles, avec au moins 134 requêtes libres sur 600 et aucun 429.
- 2026-12-29 — Après #502, nouveau ciblé réussi sur `9b90082d494619cece2dec4eb819a9991ec255bb` face à `ba821b357f908be485b0fd6468906a153c0b83aa` (24 commandes). Les 44 cas de reprise incluent 22 arrêts de l’enfant par SIGKILL, 11 en WAL et 11 en DELETE, sans simulation de panne de stockage. En comptant les sept appels sans réponse dans leurs profils respectifs, la réserve minimale atteint 135 requêtes sur 600, sans aucun 429.
- 2026-12-29 — Après #503, ciblé réussi sur `dcc08202fe99a26974d460dbfa31fbcde5cf0099` face à `008e5c4c16de3f490f1d1fcb9cfc1c0575d2ee6c` (24 commandes). Les 44 cas synthétiques incluent 22 arrêts par SIGKILL en WAL et DELETE. Les deux passages Smoke et les 84 parcours Playwright avec quatre préparations ont réussi, avec au moins 134 requêtes libres sur 600 et aucun 429. La reprise hors ligne concerne une paire douteuse ou bloquée. Elle ne s’impose pas lors d’une mise à niveau ordinaire. Preuves du contrôle complet de la tête finale dans la PR #504.
