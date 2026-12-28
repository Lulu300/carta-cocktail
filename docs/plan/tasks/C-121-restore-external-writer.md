---
id: C-121
title: "Vérifier la sécurité de la restauration sans WAL sous verrou externe"
phase: C
lane: backend
criticite: haute
effort: M
status: done
owner: agent
depends_on: [C-113]
touches: [backend/src/services/backupService.ts, backend/src/lib/prisma.ts, backend/src/lib/prisma.test.ts, backend/src/lib/databaseBusy.ts, backend/src/middleware/errorHandler.ts, backend/src/routes/backup.test.ts, backend/src/test/databaseLock.ts, docs/operations.md, docs/agents/backend.md]
sources: []
branch: feature/C-121-restore-external-writer
pr: 474
---

## Contexte

Le [guide d’exploitation](../../operations.md) réserve la base à un seul backend. La maintenance empêche deux requêtes du serveur d’écrire pendant la bascule. Un autre programme qui ouvre directement le fichier ne passe pas par cette protection.

## Problème constaté

Le 27 décembre 2026, pendant [C-113](C-113-write-lock-waits.md), un processus distinct a tenu `BEGIN IMMEDIATE` sur la base active jusqu’après la réponse de `POST /api/backup/import`. Essais locaux sur copies synthétiques, avec une vraie session et une archive valide.

Avec `SQLITE_WAL=false`, la restauration a répondu 200 et le fichier de la base a changé d’identité (`stat.ino`) pendant le verrou. Même résultat avec `busy_timeout` à 5 000 et à 0 ms. Le checkpoint n’a pas d’effet dans ce mode. En WAL, le checkpoint occupé a donné 500 avant tout remplacement dans les deux essais.

Le tiers n’a modifié aucune ligne et a annulé sa transaction. Aucune perte de données n’a été observée. Le risque à étudier est celui d’une écriture sur l’ancien fichier ou d’un journal qui ne correspondrait plus à la base. La fréquence en exploitation est inconnue.

## Ce qu'il faut faire

Établir sur copie isolée les conséquences d’une écriture tierce et les garanties possibles avant le remplacement. Examiner la fenêtre entre la vérification et le renommage, y compris en WAL. Proposer une protection ou une consigne d’exploitation selon les résultats. Soumettre toute décision de produit au propriétaire avant de modifier le contrat.

## Critères d'acceptation

- [x] Le comportement et le risque sont établis dans les deux modes, avec et sans écriture tierce, avant et après la bascule.
- [x] Les limites de la protection et les précautions d’exploitation sont documentées.
- [x] Si une restauration est refusée avant la bascule, les données, photos et sessions restent en place. La restauration ordinaire et sa reprise restent couvertes.

## Tests à ajouter ou adapter

Utiliser un processus distinct, une archive et des dossiers synthétiques privés. Synchroniser les requêtes sur le verrou. Comparer les lignes vues par chaque connexion, le fichier actif, les journaux SQLite et les photos après fermeture puis réouverture.

## Points d'attention

Ne jamais tenter cette expérience sur une installation ou une sauvegarde réelle. Un test ponctuel du verrou ne garantit pas l’absence d’un autre programme au moment du renommage. Ne pas appliquer automatiquement le 503 des modifications ordinaires à la restauration.

## Journal

### 2026-12-27 · Découverte pendant C-113

La première sonde sur macOS avec Prisma 7.10.1 comparait deux délais sur le code modifié, sans photos. Une seconde sonde a utilisé deux archives Git compilées séparément, leurs réglages d’origine et des photos distinctes dans l’archive et sur la base active. Les fichiers suivis extraits correspondent aux objets Git des deux SHA.

En DELETE sous verrou maintenu, la base `c64ef279` (5 000 ms) a répondu 200 en 29,1 ms et C-113 `54ba85f7` (0 ms) en 24,3 ms. Sur les deux versions, le chemin désignait déjà un nouvel inode et le serveur lisait les données restaurées avec la nouvelle photo. La session précédente était invalidée. Le tiers lisait encore les anciennes données avant son annulation. Après fermeture et réouverture, le contrôle d’intégrité a réussi. Le remplacement sous verrou sans WAL précède donc C-113.

Le refus en WAL sous verrou maintenu précède aussi C-113. Les résultats différents en cas de libération brève pendant le checkpoint sont consignés dans le Journal de C-113. Aucune écriture tierce testée ici.

### 2026-12-28 · Décision du propriétaire en attente

Les essais sur copies synthétiques ont révélé deux risques graves. En DELETE, une écriture validée par un tiers sur l’ancien fichier manquait à la fois dans la base restaurée et dans la copie `pre-restore`. En WAL, malgré une réponse HTTP 200, la corruption causée par une écriture tierce tardive persistait après réouverture. La relecture indépendante confirme ces constats. Les essais ont élargi la fenêtre de concurrence et ne permettent pas d’en estimer la fréquence en exploitation. Un contrôle ponctuel ne détecte pas un tiers qui intervient entre ce contrôle et le renommage.

**Question transmise au propriétaire.** Dans les deux modes, faut-il réserver au seul backend la base, ses journaux et les photos pendant toute la restauration et la reprise, en fermant aussi les connexions directes inactives et en empêchant leur réouverture ? Quelle portée retenir pour C-121 ?

- Documenter cette consigne et ajouter les tests, sans changer le comportement.
- En complément, si un écrivain est déjà détectable en DELETE, refuser immédiatement avant tout effet sur les données, les fichiers et les sessions. Faut-il alors conserver le 500 générique avec un diagnostic interne spécifique ou prévoir un 409 dédié, traduit en français et en anglais ? Dans les deux cas, le renvoi serait manuel après libération du verrou.
- Étudier une restauration hors ligne si l’exclusivité des accès doit être garantie face à un tiers.

**Reprise.** Attendre que la coordination transmette le choix explicite du propriétaire, y compris la réponse à renvoyer si le refus en DELETE est retenu. Consigner ce choix ici avant de reprendre les seuls travaux autorisés. La décision de C-113 sur le checkpoint WAL reste inchangée.

### 2026-12-28 · Décision du propriétaire et reprise

Le propriétaire confirme l’exclusivité du seul backend sur la base, ses journaux et les photos pendant toute la restauration dans les deux modes, ainsi que le refus immédiat avant tout effet sur l’état actif si un écrivain est déjà détectable en DELETE. Sa réponse est « Oui, avec l’erreur actuelle (500), un motif précis dans les journaux et une reprise manuelle. »

La condition de reprise est remplie. Le corps générique traduit du 500 et le refus au checkpoint WAL de C-113 sont conservés. Aucun renvoi automatique.

**Extension de `touches`.** Extraire de `middleware/errorHandler.ts` vers `lib/databaseBusy.ts` la reconnaissance de l’erreur du pilote SQLite pour la partager avec la restauration sans dépendre de la couche HTTP. Les tests de `lib/prisma.test.ts` vérifient la libération de la réservation et la distinction entre conflit et erreur de nettoyage.

### 2026-12-28 · Bilan pour relecture

**Observations avant correction.** Sur `3471f631`, les 57 essais synthétiques locaux incluent des répétitions. Sans tiers, les deux modes ont restauré l’archive. En DELETE, un écrivain déjà présent pouvait rester sur l’ancien fichier malgré le 200. Lors d’accès tardifs, quatre validations en DELETE manquaient dans les deux fichiers accessibles. Parmi les 48 réponses initiales 200 des deux modes, neuf en WAL ont été suivies d’un échec persistant du contrôle d’intégrité après réouverture. Les neuf refus initiaux ont été suivis d’une restauration manuelle réussie.

**Déduction et limites.** Les observations sont compatibles avec l’application à la nouvelle base de pages destinées à l’ancienne. Ni le checkpoint WAL ni une réservation d’écriture ponctuelle en DELETE ne protègent contre une connexion inactive ou un accès après le contrôle. Les fenêtres imposées sur macOS ne mesurent ni la fréquence du risque ni le comportement des volumes réseau. Les essais de dommage tardif n’ont pas été rejoués.

**Correction et vérifications.** Sur `1f8e77af`, le test sous verrou obtenait 200 en DELETE au lieu du 500 attendu. Sur `c353877f`, la restauration valide l’archive et prépare la base et les photos temporaires avant le contrôle. En mode effectif DELETE, une connexion dédiée tente de réserver l’écriture sans attendre, puis demande l’annulation de la réservation acquise et la fermeture. Seul un conflit SQLite confirmé à la réservation déclenche le nouveau diagnostic, avant le plancher des sessions, la copie de secours, la suppression des journaux actifs et le remplacement des fichiers. Le checkpoint WAL garde le sien.

Sur `c353877f`, les 496 tests de 13 suites backend passent. Sous verrou d’un processus distinct, les essais retrouvent après refus le même inode de base, les données contrôlées, le même inode et la même taille du journal observé, les octets de la photo principale et la session valide. En DELETE, le plancher des anciennes archives reste inchangé. Après validation ou annulation par le tiers, un nouvel envoi explicite réussit et la copie de secours reflète le résultat de sa transaction. Le [guide d’exploitation](../../operations.md#contrôler-la-restauration-et-reprendre-après-un-refus) détaille les contrôles et la reprise.

**Notes de version.** Avant de restaurer, réserver la base, ses journaux et les photos au seul backend et vérifier une sauvegarde complète. En cas de 500, identifier le motif avant tout renvoi manuel. Aucun changement de contrat public ni migration.

### 2026-12-28 · Précisions après relecture

**Extension de `touches`.** Le [guide backend](../../agents/backend.md#sqlite-locks) distinguait mal les clients temporaires. Préciser dans `docs/agents/backend.md` le délai de verrou de cinq secondes au plus pour les clients de préparation, le délai nul du contrôle DELETE et les limites communes aux deux modes. L’intégration de `2ce17187` dans `d89bbb1e` apporte uniquement les fiches E-128 et E-129.

**Essai isolé sur `d89bbb1e`.** Sur une seule base synthétique DELETE, après une vraie réservation, l’annulation a été empêchée artificiellement. Avec fermeture effective, un second client à délai nul a pu réserver immédiatement. Lorsque la sonde a aussi empêché la fermeture avant tout appel au pilote, l’erreur de fermeture a masqué celle d’annulation. Le second client a reçu un refus immédiat, puis a pu réserver après la fermeture réelle imposée en fin d’essai.

**Portée.** La libération dépend donc d’une annulation ou d’une fermeture effective. Les deux défaillances ont été injectées. Cet essai ne démontre ni une panne spontanée du pilote ni sa fréquence. Aucun changement de comportement.

### 2026-12-28 · PR 474

Les relectures techniques de `3be616b3` puis `6e24d78a` ont confirmé le périmètre et les limites de la protection. La fusion locale de `23d51c11` apporte le CSS, le test et la fiche E-95. Le backend et le guide d’exploitation restent identiques à `c353877f`.

Sur `1260bc72`, les 24 commandes de la validation ciblée passent. Le backend compte 3 340 succès et six cas ignorés sur le volume insensible à la casse. Les deux passages Smoke et les 86 tests Playwright réussissent. Les quatre lancements conservent au moins 157 requêtes libres sur 600, en comptant les deux requêtes sans réponse, sans HTTP 429. La [PR 474](https://github.com/Lulu300/carta-cocktail/pull/474) porte les résultats de la tête finale et sa relecture.
