---
id: C-99
title: "Garder les dix dernières copies valides avant restauration"
phase: C
lane: backend
criticite: basse
effort: M
status: review
owner: agent
depends_on: [C-97]
touches: [backend/.dockerignore, backend/.gitignore, backend/src/bootstrap/migrationState.test.ts, backend/src/middleware/maintenance.ts, backend/src/routes/backup.test.ts, backend/src/routes/restoreMaintenance.test.ts, backend/src/services/backupService.ts, backend/src/services/maintenance.ts, backend/src/services/restoreCopies.ts, backend/src/services/restoreCopyFiles.ts, backend/src/services/restoreCopySchemas.ts, backend/src/test/migrationReplay.ts, docs/operations.md]
sources: ["14-audit.md §BE-07", "14-audit.md §Accords"]
branch: feature/C-99-pre-restore-retention
pr:
---

## Contexte

`replaceLiveData` conserve une copie SQLite `pre-restore` de la base remplacée. Ces copies ne contiennent pas les photos.

## Problème constaté

Aucune rotation n’est prévue. Le volume et la fréquence réels sont inconnus.

## Ce qu'il faut faire

Publier une copie complète sans écraser une précédente. Identifier et vérifier les copies valides, puis appliquer la rétention après reconnexion réussie. Documenter le tri et les diagnostics en cas de copie douteuse ou de purge impossible.

## Critères d'acceptation

- [ ] Après douze restaurations réussies sur des états distincts, les dix copies valides les plus récentes restent lisibles.
- [ ] Les fichiers incomplets ne prennent aucune place dans ce quota. Une restauration échouée ne déclenche pas de purge et conserve son recours.
- [ ] Aucun fichier étranger, lien, archive manuelle ou copie avant migration n’est supprimé. Une erreur de purge ne remet pas en cause une restauration validée.

## Tests à ajouter ou adapter

Vérifier noms et contenus après douze succès, dates voisines, présence de copies invalides et d’un fichier hors motif. Injecter échec de copie, de reconnexion et de suppression, puis contrôler la capacité de retour arrière.

## Points d'attention

Rotation distincte de C-95. Ne jamais supprimer la copie en cours d’utilisation. Ne pas exposer son contenu dans les journaux.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (BE-07, Accords).
- 2026-12-29 — Phase locale sur `31359821`, Node 26.15.0. Sept des neuf premiers cas échouent avant correction. Deux restaurations dans la même milliseconde réutilisent le même nom. Une erreur de copie simulée laisse un fichier partiel sous le nom définitif.
- Accord 8. Publication par lien physique depuis un dossier privé du même volume, avec numéro en cas de collision. Après reconnexion, les accès ordinaires reprennent avant le contrôle des copies. Les autres restaurations et exports de sauvegarde restent bloqués pendant ce contrôle. La rotation porte uniquement sur les bases autonomes reconnues et validées. La copie de recours reste protégée. Aucune modification du démarrage ni de la rotation `pre-migrate` de C-95.
- Sur une base synthétique violant une contrainte `CHECK`, `node:sqlite` avec `readOnly: true` a renvoyé `ok` à `integrity_check`, même avec `immutable=1`. Une première version a donc supprimé la copie douteuse et une copie saine de trop. Le contrôle porte désormais sur un duplicata privé à la fois avec `query_only`. Il retrouve la violation sans ouvrir les originaux dans SQLite. Prévoir l’espace temporaire d’une base et de ses annexes.
- Le guide précise les noms réservés, les droits et liens physiques nécessaires, les limites du contrôle et la reprise. Une archive manuelle placée sous un nom réservé et identique à une base Carta est indiscernable d’une copie automatique. Garder les archives indépendantes hors du dossier. Les essais synthétiques ne couvrent ni la perte d’alimentation ni les écritures concurrentes d’un autre programme.
- Après formatage, les 25 cas ciblés de `backup.test.ts` passent sur SQLite synthétique avec un seul processus de test. Douze restaurations à la même milliseconde laissent les dix états attendus, lisibles et d’empreintes inchangées. Les essais couvrent aussi les dates voisines, les annexes, les liens, le retour arrière, les échecs de contrôle et de suppression puis la reprise. Vérifications complètes, couverture, relecture indépendante et publication différées au créneau prévu par la coordination.
- 2026-12-29 — Reprise locale après relecture de `37e43db2`. Six des huit témoins échouent sur cette tête. La base étrangère de quatre tables est supprimée à 008 ms et évince une deuxième copie saine à 207 ms. La rotation exige désormais les colonnes et références du schéma livré `0_init`, recréé en mémoire. La validation des ZIP garde ses quatre tables. Les témoins vérifient les empreintes des fichiers protégés, y compris les schémas amputés, et l’entrée puis la sortie du quota d’une base initiale sans historique.
- Extension à `backend/src/services/maintenance.ts` et `backend/src/middleware/maintenance.ts` pour partager la phase de rétention avec le contrôle HTTP avant authentification. Sur la tête relue, une session révoquée recevait 401 et un import authentifié écrivait déjà son ZIP. Les deux routes répondent désormais 409 en français et en anglais sans authentification ni écriture du ZIP pendant la rétention. Santé, lecture et écriture ordinaires répondent 200. La garde se libère après succès ou erreur de purge. Le test du client déconnecté distingue le dossier d’export des dossiers légitimes de l’import suivant, qui répond 200.
- Les 42 cas ciblés de `backup.test.ts` passent après formatage sur Node 26.15.0. Le suffixe maximal provoque un refus avant remplacement et le succès suivant conserve le fichier douteux. Les essais ne mesurent ni un disque plein ni les délais sur gros volumes. Fichier intégral, suites de maintenance, couverture, vérification réelle et nouvelle relecture à programmer.
- Consignes provisoires du premier format, remplacées par les notes de version ci-dessous après arbitrage du propriétaire. La publication par lien excluait certains supports.
- 2026-12-29 — Seconde reprise locale sur `119623fd`. Neuf des onze témoins échouent avant correction. Sans unicité de l’adresse ou sans `User.tokenVersion` malgré la migration déclarée, la base douteuse est supprimée à 008 ms et évince une base saine à 207 ms. Le script initial arrêté après les quinze tables ne bloquait pas la purge. Le nom provisoire `copy` échappait aux exclusions Git et Docker de développement. Le nouveau nom `copy.db` est couvert selon `git check-ignore` et la lecture des règles Docker.
- Extension à `backend/src/services/restoreCopySchemas.ts` pour séparer le contrôle des duplicatas de la gestion des fichiers. Les SQL livrés construisent en mémoire les références nécessaires, au plus une fois par rotation. Le contrôle exige les six unicités du socle et les éléments correspondant aux migrations appliquées. Une base ancienne sans historique reste admissible. `backend/src/test/migrationReplay.ts` partage désormais la structure de test Prisma de `backend/src/bootstrap/migrationState.test.ts` avec les essais de sauvegarde. Aucun changement de migration, de démarrage ou de contrat ZIP.
- Après formatage, les 55 cas sélectionnés de `backup.test.ts` passent, dont 31 de rétention. Les empreintes des fichiers protégés sont inchangées. Les tentatives annulées ne comptent pas. Une référence initiale privée de ses index empêche toute suppression. À prévoir au créneau de validation, fichier intégral, suites de maintenance et de migrations, vérification réelle, couverture et nouvelle relecture indépendante.
- Question au propriétaire avant publication — La restauration peut-elle exiger des liens physiques exclusifs avec décompte fiable sur tous les supports concernés, dont SMB et NFS, ou faut-il conserver les supports qui ne les garantissent pas ? Reprendre après réponse explicite sur le périmètre des stockages, puis adapter et valider la solution et les consignes de mise à niveau en conséquence. Aucun changement de format ni repli par écrasement dans cette reprise.
- 2026-12-29 — Décision du propriétaire « Oui, préserver ces stockages et adapter la méthode de sauvegarde sans écrasement. » Blocage levé. La restauration doit rester possible notamment sur SMB et NFS sans liens physiques ni garantie sur leur décompte. Intégration locale sans conflit de `c130e8be` dans `8445ea01`.
- Les dix premiers témoins de cette reprise échouent sur la version à liens physiques. Réservation exclusive d’un dossier `.copy`, copie fermée et contrôlée sous `copy.db`, publication par création exclusive du dossier vide `complete/`. Les fichiers historiques `.db` partagent le tri et les numéros. Toute égalité entre formats suspend la purge. Les dossiers incomplets ou enrichis sont préservés.
- Extension à `backend/src/services/restoreCopyFiles.ts` pour réunir les contrôles d’identité à la publication, à la reconnaissance et au retrait du marqueur. `backend/src/routes/restoreMaintenance.test.ts` vérifie l’écriture du client déconnecté dans la génération publiée. `backend/.gitignore` et `backend/.dockerignore` excluent tout le dossier de développement, y compris les restes et les marqueurs vides de l’image locale.
- Après reconnexion uniquement, la rotation vérifie le décompte des liens sur un fichier vide du même volume. En cas de refus, de métadonnées incohérentes ou de classement incertain, elle conserve les copies et avertit. Les essais avec doubles ne qualifient aucun partage réel. Le contrôle ponctuel suppose des métadonnées cohérentes et un accès exclusif.
- Notes de version — Avant mise à niveau, conserver une sauvegarde vérifiée des deux volumes et déplacer les archives manuelles hors des noms réservés. Adapter les collectes à `pre-restore-*.copy/copy.db` avec marqueur vide `complete/`, en gardant les fichiers historiques. Vérifier les créations exclusives et la capacité sur une installation isolée. Après mise à niveau, tester restauration et reprise, vérifier les journaux et surveiller l’accumulation en cas de purge suspendue.
- Essais locaux sous Node 26.15.0 sur données synthétiques. Premier passage intégral de `backup.test.ts` avec les suites de restauration, maintenance et migration, 499 succès sur treize fichiers. Après ajout du cas de deux noms pour un même fichier malgré un compteur trompeur et correction du typage de la simulation de retrait, les 44 cas de rétention passent, ainsi que le typage et le lint du backend. Nouvelle relecture indépendante, vérification réelle et couverture à prévoir. Aucun partage réel utilisé.
