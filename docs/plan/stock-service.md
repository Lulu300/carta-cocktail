# Déduire les verres réellement servis

**Étude [F-28](./tasks/F-28-stock-precision-study.md) · Version 7 du 29 décembre 2026**

Le propriétaire a répondu « Valider ce périmètre et autoriser le développement après les prérequis, avec essais sur copie uniquement ». Sur une bouteille de 700 ml, un trait de 0,6 ml représente environ 0,086 point de pourcentage. Arrondir le niveau à chaque trait peut faire disparaître les dix débits. On veut retrouver les 6,0 ml servis et pouvoir annuler un service sans perdre les mouvements suivants.

[La simulation F-27](./tasks/F-27-evening-simulation.md) est intégrée. Après cette étude vient [F-29, la précision du stock](./tasks/F-29-precise-stock-model.md), puis [F-30, le service](./tasks/F-30-record-servings.md). **Tous les essais futurs se font sur copie isolée uniquement.** Aucun accord pour migrer la base réelle, modifier le stock réel ou publier une version.

## Décisions validées par le propriétaire

1. Enregistrer les quantités réellement servies avec historique et possibilité d’annuler. La simulation F‑27 ne réserve et ne débite rien.
2. Pour chaque service, cumuler par bouteille avant d’arrondir au dixième de ml le plus proche, les demis vers le haut. Appliquer le même arrondi à la conversion des anciens niveaux. Montrer un aperçu et demander une mesure en cas d’ambiguïté, notamment si l’arrondi ramène une quantité positive à zéro.
3. Réserver l’enregistrement, l’annulation et la consultation de l’historique détaillé à l’administrateur connecté dans l’application. Les invités, jetons API et outils MCP n’y ont pas accès.
4. Conserver les mouvements jusqu’à une **purge manuelle réservée à l’administrateur**. Aucune échéance automatique.
5. Bloquer une recette vide. Pour un ingrédient déclaré indisponible, exiger une confirmation explicite, sans modifier sa disponibilité.
6. Ignorer un pourcentage inchangé renvoyé par un ancien client. Exiger une correction explicite pour toute modification du niveau, même si les clients doivent évoluer.
7. Renvoyer 1 % ou 99 % aux limites intermédiaires des anciens clients. Réserver 0 % aux bouteilles vides et 100 % aux bouteilles pleines. Afficher aussi le volume exact dans l’administration.
8. Si la capacité corrigée devient inférieure au volume enregistré, corriger ensemble la capacité et le volume mesuré. Montrer les deux changements dans un aperçu et exiger un motif.
9. Autoriser les clients API et MCP dotés du droit d’écriture à corriger le volume et la capacité par une demande explicite, avec version attendue et motif obligatoire. Ils ne peuvent ni gérer les services ni consulter l’historique.
10. Après migration, afficher le besoin théorique et le débit arrondi. Évaluer la faisabilité sur le débit arrondi après répartition par bouteille.
11. Autoriser un débit total supérieur au besoin du seul fait de l’arrondi par bouteille si le stock suffit pour chaque débit et si l’administrateur confirme explicitement l’écart affiché.
12. Pour corriger ensemble capacité et volume, imposer l’aperçu dans l’application. Pour les clients API et MCP en écriture, rendre l’aperçu facultatif et accepter les valeurs exactes, la version attendue et le motif en une seule demande.

Les sections suivantes décrivent le comportement attendu après développement. Les [cas à vérifier](#cas-à-vérifier-exclusivement-sur-copie-isolée) sont des simulations sur papier. Les [propositions techniques](#séquencement-technique-proposé) et le [relevé des contrats actuels](#contrats-après-la-fusion-de-f-27) précisent le travail des auteurs.

## Ce que montre la simulation après migration

Pour **0,44 ml demandés** sur une bouteille contenant **0,4 ml**, afficher « Besoin théorique 0,44 ml · Débit prévu 0,4 ml · Reste prévu 0,0 ml ». Le service est faisable si les autres contrôles passent. À 0,45 ml, le débit prévu passe à 0,5 ml et il manque 0,1 ml. La simulation seule ne change jamais le niveau.

Avant de connaître les bouteilles et leur répartition, présenter une estimation. Quand le résultat dépend de la répartition, afficher « Répartition à préciser » et renvoyer `feasible: false` avec un motif distinct d’une pénurie. Par exemple, pour 0,45 ml et deux bouteilles contenant chacune 0,2 ml, répartir 0,22 et 0,23 ml donne deux débits de 0,2 ml. Répartir 0,20 et 0,25 ml exige 0,2 et 0,3 ml. Il manque alors 0,1 ml sur la seconde bouteille. Dès que la répartition est connue, afficher le besoin et le débit par bouteille ainsi que leurs totaux. Recalculer après tout changement de répartition.

La disponibilité publique et le nombre maximal de verres (`maxServings` côté administration) restent des estimations sur les quantités théoriques. À 0,4 ml disponibles pour 0,44 ml par verre, le calcul donne zéro verre et la carte indique que la recette est indisponible. La simulation d’un service précis peut néanmoins en couvrir un après arrondi. Dix verres dans un seul service demandent 4,4 ml. Multiplier le débit arrondi d’un verre par dix donnerait à tort 4,0 ml.

## Comment enregistrer un service

1. **Simuler** le nombre de verres souhaités. Quatre verres à 50 ml et trois à 40 ml demandent 320 ml. Si le stock disponible est de 300 ml, il manque 20 ml. Aucun volume n’est réservé.
2. **Indiquer ce qui a réellement été servi** dans une action distincte. L’administrateur indique de 1 à 999 verres par recette, une seule fois par recette, puis choisit les bouteilles et la répartition. Afficher l’emplacement si disponible et un identifiant distinct pour chaque homonyme, même quand les emplacements manquent, se répètent ou figurent déjà dans les noms. Une recette supprimée impose de refaire l’aperçu. Une ligne nommée exige sa bouteille. Une ligne générique peut utiliser plusieurs bouteilles de la catégorie. La préférence reste une suggestion. Une même réserve ne compte qu’une fois, selon C‑77.
3. **Vérifier** chaque ligne. L’aperçu montre par exemple « Gin · étagère B · 350,0 ml − 40,0 ml → 310,0 ml ». Les totaux de contrôle par bouteille et par catégorie de la simulation peuvent se recouvrir. Pour 30 ml de gin A et 30 ml de gin au choix, le total de catégorie de 60 ml inclut déjà les 30 ml nommés. Le service débite seulement les parts attribuées aux bouteilles physiques, soit 60 ml en tout.
4. **Confirmer** l’ensemble. Si le stock manque, si un élément utile a changé ou si un contrôle échoue, aucune bouteille n’est débitée. Une nouvelle confirmation exige un nouvel aperçu. Après enregistrement ou annulation, actualiser stocks, menus, disponibilités et pénuries. Un refus ne modifie aucun niveau en cache. En cas de conflit, relire les données pour le nouvel aperçu. Une reprise de lecture ne renvoie jamais l’écriture.

| Contrôle de la simulation F‑27 | Action pour le service |
| --- | --- |
| Recette vide (`emptyRecipe`) | Bloquer le service jusqu’à correction ou retrait de la recette. |
| Source inconnue (`unknownSource`) | Bloquer tout le service tant que la source reste inconnue. Une fois la source retrouvée, appliquer les règles de son type. Vérifier les bouteilles pour un débit de volume. Un ingrédient libre ne débite rien et, s’il est indisponible, exige une confirmation explicite sans changement de disponibilité. |
| Dose non convertible (`unmeasured`) | Demander la mesure réelle pour un facteur absent ou nul et pour une ancienne ligne à quantité nulle. Distinguer une mesure explicitement nulle sur cette ancienne ligne d’une dose positive perdue à l’arrondi. |
| Stock nul (`noStock`) | Refuser tout débit positif. Corriger l’inventaire séparément puis refaire l’aperçu. Une ligne nommée reste liée à sa bouteille. |
| Ingrédient suivi par disponibilité (`ingredient`) | Le montrer sans débit de bouteille. |
| Ingrédient indisponible (`unavailable`) | Exiger la confirmation de son utilisation dans cet aperçu. Sans confirmation, aucun débit. Conserver son état indisponible dans tous les cas. |

## Ce qui restera en stock

Le niveau de référence est un entier en dixièmes de ml entre zéro et dix fois la capacité en ml. Le volume exact détermine si la bouteille est vide ou pleine partout, y compris les filtres, les cartes publiques, la recherche de réutilisation et les lignes sans conversion. Réserver les mentions « 0 % » et « 100 % » aux vrais extrêmes. Afficher le volume exact à une décimale dans l’administration. Pour les lectures entières de l’API et de MCP, arrondir le pourcentage au plus proche, demis vers le haut, puis le borner entre 1 et 99 si le niveau est strictement intermédiaire. Aucun calcul de stock ne repart de cet affichage.

### Anciens niveaux

Convertir une seule fois par calcul entier. Pour une capacité de C ml et un pourcentage entier P, le nombre de dixièmes de ml vaut `⌊(C × P + 5) / 10⌋`. C’est l’arrondi au dixième le plus proche, les demis vers le haut.

Un ancien niveau est une estimation. Si la conversion rend un niveau intermédiaire vide ou plein, le signaler avant migration et exiger une mesure pour cette bouteille. En migration ou restauration sans interface de saisie, arrêter avant de remplacer la base si une mesure est nécessaire. Produire la liste des bouteilles concernées et reprendre après résolution sur une copie de travail. Aucun faux service dans le journal. Contrôler chaque couple capacité et pourcentage. À 1 %, seules les capacités entières de 1 à 4 ml s’arrondissent à vide. À 99 %, celles de 1 à 5 ml s’arrondissent à plein. D’autres pourcentages intermédiaires peuvent aussi produire ces extrêmes.

### Service

Répartir les volumes théoriques ou mesurés entre les bouteilles avant tout arrondi. Vérifier en décimal que les parts totalisent la quantité à répartir. Additionner les parts et les doses directes de chaque bouteille, puis arrondir une seule fois son cumul au dixième de ml, demis vers le haut. Afficher la somme des débits ainsi obtenus et demander une mesure si une contribution positive cumulée sur une bouteille disparaît. Ne jamais arrondir les verres séparément.

Si des parts entraînent une différence entre le volume théorique et le débit total, afficher les parts, les débits, leur total et l’écart signé. Pour enregistrer, exiger une confirmation explicite de l’écart, y compris si le débit est supérieur. À défaut, permettre de revoir la répartition. Un stock insuffisant sur une seule bouteille interdit l’enregistrement même après confirmation.

### Pénuries

Conserver le seuil en équivalents de bouteille. Additionner les fractions exactes restant dans chaque bouteille et comparer au seuil actuel avant arrondi d’affichage. Une demi-bouteille de 700 ml et une demi-bouteille de 1 000 ml représentent ensemble une bouteille pour ce seuil, et 850 ml pour les recettes.

Conserver le contrat entier de `Shortage.totalPercent` pour les anciens lecteurs et transmettre aussi l’écart exact pour les calculs. Si le seuil vaut 30 %, 209,9 ml sur 700 ml restent en pénurie. L’interface signale un manque inférieur à un point de pourcentage même si l’arrondi donne 30 %. Trier sur les fractions réelles et compter comme utilisable toute bouteille de volume positif.

### Correction de capacité

Toute modification de capacité exige une correction explicite avec version attendue et motif. Si le volume tient dans la nouvelle capacité, le conserver exactement sauf nouvelle mesure explicite. Sinon, demander la mesure réelle. Par exemple, pour une capacité de 750 ml corrigée à 700 ml et un volume enregistré de 720,0 ml, une mesure de 680,0 ml donne l’aperçu « Capacité 750 → 700 ml · Volume 720,0 → 680,0 ml ». Après confirmation, appliquer les deux changements dans une seule transaction avec une seule entrée de correction. Ne jamais ramener automatiquement le niveau à 700 ml.

Si la mesure dépasse la capacité, si la version a changé ou si l’on annule, ne rien écrire. En cas de conflit (409), conserver la saisie, afficher les valeurs actuelles et laisser l’administrateur reprendre ses changements manuellement, sans écrasement direct.

## Compatibilité des écritures API et MCP

Pour la modification d’une bouteille existante par `PUT /api/bottles/:id` ou `update_bottle`, comparer le champ historique `remainingPercent` à la valeur entière calculée côté serveur sur le stock courant avant modification.

- Pour toute modification des autres champs (nom, catégorie, prix, degré d’alcool, date d’ouverture, emplacement, apéritif ou digestif), ignorer un pourcentage absent ou identique et préserver le volume exact. Une capacité inchangée renvoyée par un ancien formulaire reste sans effet. Refuser toute modification de capacité par cette voie. Le formulaire web envoie uniquement les champs modifiés.
- Si le pourcentage diffère, refuser toute la requête et indiquer comment adapter le client. Une ancienne valeur devenue périmée ne doit jamais écraser le niveau courant.
- Les clients API et MCP autorisés en écriture peuvent demander explicitement une correction de volume, de capacité ou des deux. Exiger la version attendue, un motif non vide et les nouvelles valeurs exactes. Accepter l’écriture directe sans jeton d’aperçu préalable. Un aperçu facultatif ne modifie ni le stock ni sa version et ne dispense pas de fournir la version attendue. Dans l’application, afficher obligatoirement l’aperçu avant de confirmer une correction conjointe.

Recontrôler les droits et la version lors de l’écriture. Refuser toute la demande si les champs sont contradictoires, si le motif ou la version manque, si la version est périmée ou si le volume mesuré sort de la plage autorisée. Enregistrer les valeurs avant et après, le motif et l’auteur. La réponse donne l’état courant de la bouteille et sa nouvelle version, sans accès à l’historique. Un client en lecture seule ne peut rien corriger.

La vérification de la version attendue doit distinguer les générations de la base. Après restauration ou purge non vide, refuser une correction API ou MCP préparée avant l’opération, même si les droits sont à nouveau valides et si le niveau et la version locale de la bouteille sont identiques. Une nouvelle lecture permet de préparer une nouvelle correction avec la version courante et un motif.

**Exemple.** Une bouteille de 700 ml contient 699,9 ml. Un renommage accompagné de 99 % laisse 699,9 ml. Obtenir volontairement 693,0 ml exige une correction explicite, même si l’affichage entier reste à 99 %.

## Historique, droits et annulation

Pour enregistrer ou annuler un service, consulter l’historique ou le purger, vérifier la session administrateur côté serveur à chaque étape. Fermer les aperçus si la session change. Ne pas exposer ces actions dans les outils MCP ni aux jetons API, même en écriture. Séparer les routes de correction d’inventaire des routes de service et d’historique réservées à la session.

Comme pour les jetons étudiés dans [E-135](./tasks/E-135-settings-history-after-signout.md), lier les lectures à la génération de session, écouter les changements de session des autres onglets et supprimer les données sensibles du cache dès la fermeture (`gcTime: 0`). Masquer immédiatement les données en cas de perte de session, écarter les réponses tardives et vérifier le retour par l’historique du navigateur sans réaffichage de données privées. Ce mécanisme reste local à la fonctionnalité. Au remontage, vérifier la session courante avant de lancer une lecture, même si la déconnexion a eu lieu dans un autre onglet pendant la fermeture.

Conserver un instantané de chaque mouvement avec la date, l’identité de l’auteur, le motif, les recettes et nombres de verres concernés, les noms et identifiants des bouteilles, les capacités et les niveaux avant et après. Un renommage ou une suppression ultérieure ne réécrit pas ces faits. Les références facultatives aux données courantes peuvent être détachées en cas de suppression. L’historique seul ne bloque pas la suppression d’une bouteille ou d’une recette. Garder la trace des corrections, des changements de capacité et des inventaires, y compris si le niveau redevient ensuite identique.

### Confirmation et réponse perdue

Enregistrer le reçu et les débits dans une seule transaction. Contrôler d’abord la session puis la génération de la base. Chercher ensuite l’identifiant de confirmation. Si la demande est identique, renvoyer le reçu déjà enregistré, même si le premier débit a changé la version du stock. Refuser toute réutilisation avec un contenu différent. Pour une nouvelle demande seulement, recalculer les débits et contrôler la confirmation de tout écart sur la répartition présentée. Vérifier les versions, les stocks, les catégories, les recettes, les unités et leurs facteurs de conversion. Deux confirmations distinctes du même aperçu ne peuvent débiter deux fois le stock. Une fermeture de fenêtre ne vaut pas annulation. Après perte de réponse, rechercher le reçu avant de proposer un nouvel envoi.

### Annulation

L’annulation ajoute une seule écriture inverse à partir des quantités d’origine. Conserver tous les autres mouvements, antérieurs et postérieurs. Un second clic restitue le reçu d’annulation. Si une bouteille a disparu, si sa capacité a été modifiée depuis le service, même temporairement, si un inventaire a eu lieu depuis ou si la restitution déborde, bloquer toute l’annulation et proposer une correction d’inventaire motivée. Contrôler les événements postérieurs uniquement pour les bouteilles du service. Un inventaire sur une autre bouteille ne bloque rien. La modification ou la suppression ultérieure d’une recette ne change pas les débits enregistrés à restituer.

## Purge manuelle

**Effacer l’historique ne change jamais le stock.** L’annulation, elle, rétablit les quantités. Ces deux commandes sont distinctes.

1. L’administrateur choisit une date limite exclusive affichée avec le fuseau horaire. L’aperçu indique les dates extrêmes, le nombre de services, d’annulations et de corrections concernés, ainsi que les éléments conservés. Une paire service et annulation reste entière si l’un des mouvements est encore dans la période à garder. Si la sélection est vide, désactiver la confirmation et conserver la génération.
2. Expliquer avant confirmation que les services purgés ne seront plus annulables depuis l’application et que les sauvegardes ZIP et les copies précédant une restauration dans `backups/` conservent leurs données jusqu’à leur propre suppression ou rotation. Fermer l’aperçu ou refuser la confirmation ne supprime rien.
3. Vérifier de nouveau les droits et la sélection. Si celle-ci a changé depuis l’aperçu, demander une nouvelle confirmation. Dans une transaction unique, supprimer les mouvements sélectionnés et renouveler la génération de la base. Rafraîchir uniquement l’historique après purge et invalider les anciens aperçus. Une erreur laisse l’historique et le stock intacts.
4. Invalider les demandes préparées avant la purge, y compris les tentatives de renvoi après perte de réponse. Une ancienne demande ne doit jamais recréer un débit effacé. Conserver les informations minimales nécessaires au contrôle des inventaires et des corrections pour les services restants, sans dupliquer les détails effacés. Utiliser un numéro de séquence strictement croissant, indépendant des corrections de l’horloge et conservé après purge, pour ordonner les événements et les contrôles d’annulation.

## Imports, sauvegardes et retour arrière

L’import actuel crée des bouteilles et ne remplace pas leur niveau. Conserver cette règle et les choix sur les doublons. Lire les anciens JSON, CSV et archives ZIP de stock en pourcentage, y compris les bouteilles créées lors d’un import de recettes. Proposer un format versionné avec un seul champ de niveau précis, en ml à une décimale, validé sans perte. Les échanges de stock ne reconstituent pas les services. Prévoir des tests d’aller-retour, de sélection et d’ordre et un avertissement avant un éventuel export ancien avec perte de précision.

En création, en import et dans l’assistant de recettes, signaler chaque conversion ambiguë et demander la mesure exacte. Sans possibilité de saisie, indiquer les lignes à corriger avant tout enregistrement. Refuser les champs de niveau contradictoires. Deux bouteilles de 700 ml à 699,9 et 693,0 ml restent distinctes à l’export malgré leur affichage commun de 99 %.

### Restauration ZIP dans l’application

Rétablir ensemble stock et historique au point sauvegardé. Régénérer explicitement l’identifiant de la base, même si les paramètres de l’instance restent conservés. Invalider les aperçus et confirmations en attente de l’ancienne génération.

Toujours prévenir avant confirmation de la perte possible des mouvements postérieurs. En l’absence d’aperçu validé du ZIP, afficher un avertissement fixe sans date. Ne rien déduire du nom de fichier. Prévoir un rapprochement manuel avec une copie de précaution. La base restaurée ne peut pas retrouver seule les mouvements absents. Une sauvegarde antérieure à une purge peut aussi rétablir les détails effacés. Le préciser avant restauration. Aucune réapplication automatique.

Terminer le changement de génération avant la reprise des écritures. Avec C‑99, distinguer la bascule en maintenance (503) de la rotation des copies (`retaining`), pendant laquelle les écritures ordinaires reprennent et une opération de sauvegarde concurrente reçoit un conflit 409.

### Reprise manuelle à froid

Une copie de précaution C‑99 contient la base seule, sans les photos. La reprise contourne le traitement du ZIP. Avant réouverture, suivre la procédure de reprise, renouveler le secret de session, révoquer les jetons API, renouveler la génération des confirmations et rapprocher les mouvements. Tester ces étapes sur copie isolée.

### Retour à la sauvegarde et retour de version

Sur papier, une sauvegarde après un service de 40 ml contient le reçu et 310,0 ml sur les 350,0 ml initiaux. Un autre service de 25 ml fait passer le niveau à 285,0 ml. Restaurer la sauvegarde remet 310,0 ml et le premier reçu seulement. Rejeter les deux anciennes confirmations, même celle dont le reçu figure dans la sauvegarde. Rapprocher les 25 ml manquants dans l’historique à l’aide de la copie de précaution, sans rejouer le service.

Pour revenir à la version précédente, repartir hors ligne d’une **copie de la sauvegarde compatible d’avant mise à niveau**, avec les photos et la version applicative correspondantes. Conserver à part l’état récent pour le rapprochement. Ne pas ouvrir le schéma récent avec l’ancienne version ni tenter de reconstruire les niveaux historiques à partir des pourcentages affichés. Contrôler niveaux individuels, totaux, historique disponible à cette date et accès avant reprise. Si la version antérieure ignore les confirmations, ses routes de service sont absentes. En cas de nouvelle migration après ce retour arrière, renouveler la génération avant d’accepter de nouvelles demandes.

## Cas à vérifier exclusivement sur copie isolée

### Conversion et compatibilité

| Scénario | Résultat attendu |
| --- | --- |
| 705 ml à 33 % | 232,65 ml estimés donnent 232,7 ml. |
| 4 ml à 1 % | 0,04 ml estimé. Demander une mesure avant de déclarer vide. |
| 5 ml à 99 % et à 1 % | 4,95 ml s’arrondiraient à 5,0 ml et nécessitent une mesure. À 1 %, 0,05 ml donne 0,1 ml. |
| 1 ml à 95 % | Le résultat arrondi serait plein. Demander une mesure. |
| 0,1 ml puis 699,9 ml dans 700 ml | API et MCP renvoient 1 % puis 99 %. L’administration montre 0,1 ml puis 699,9 ml. Vérifier aussi 0 ml → 0 % et 700 ml → 100 %. |
| Renommer en renvoyant 99 % pour 699,9 ml | 699,9 ml conservés. Une écriture implicite de 98 % est refusée en totalité. |

### Simulation et répartition

Sur papier, dix retraits successifs de six dixièmes de ml font passer le stock de 7 000 à 6 994, 6 988, 6 982, 6 976, 6 970, 6 964, 6 958, 6 952, 6 946 puis 6 940 dixièmes. Pour les partages, l’écart signé vaut la somme des débits moins le besoin. Ainsi 0,22 + 0,23 ml sur deux bouteilles donnent un écart de −0,05 ml à confirmer, tout comme l’écart de +0,1 ml du partage de 1,5 ml ci-dessous.

| Scénario | Résultat attendu |
| --- | --- |
| Recette vide avec une autre recette valide | Zéro mouvement, même pour la recette valide. |
| Ingrédient indisponible avec 40 ml de gin | Sans confirmation, aucun mouvement. Avec confirmation, seuls les 40 ml sont débités et l’ingrédient reste indisponible. |
| Dix traits de 0,6 ml sur 700 ml | 7 000 − 10 × 6 = 6 940 dixièmes. Il reste 694,0 ml. |
| Trois doses de 0,15 ml dans un service | Sur une même bouteille, le cumul de 0,45 ml donne un débit de 0,5 ml. Sur trois bouteilles distinctes, une dose par bouteille donne 3 × 0,2 ml, soit 0,6 ml. Les écarts respectifs de +0,05 ml et +0,15 ml exigent confirmation. |
| 0,44 ml sur 0,4 ml après répartition | Afficher 0,44 ml théorique et 0,4 ml prévu. Faisable, stock inchangé en simulation. |
| 0,45 ml sur 0,4 ml après répartition | Afficher 0,45 ml théorique et 0,5 ml prévu. Il manque 0,1 ml. |
| 0,22 ml et 0,23 ml sur deux bouteilles | Débits de 0,2 et 0,2 ml, soit 0,4 ml pour 0,45 ml théorique. Sur une seule bouteille, le cumul donnerait 0,5 ml. |
| Deux bouteilles de 0,2 ml chacune pour un besoin de 0,45 ml | Sans répartition, `feasible: false` et « Répartition à préciser ». Pour 0,22 et 0,23 ml, les débits tiennent dans le stock. Pour 0,20 et 0,25 ml, il manque 0,1 ml sur la seconde bouteille. |
| 0,04 ml cumulé sur une bouteille | Demander une mesure. Ne pas valider un débit nul par arrondi. |
| 1,5 ml à répartir, saisie de 0,8 et 0,8 ml | Refuser les parts saisies, qui totalisent 1,6 ml avant tout arrondi. Une saisie de 0,7 et 0,8 ml respecte le besoin. |
| 1,5 ml à répartir, saisie de 0,75 et 0,75 ml | Afficher « Besoin 1,5 ml · Débits 0,8 + 0,8 ml · Total 1,6 ml · Écart +0,1 ml ». Sans confirmation explicite de l’écart, aucun débit. Avec confirmation et au moins 0,8 ml dans chaque bouteille, débiter chacune de 0,8 ml. Si l’une contient 0,7 ml, refuser le service entier. |
| Débits direct et générique de 30 ml chacun | Une seule bouteille de 50 ml laisse 10 ml manquants. Une seconde bouteille de la catégorie peut couvrir les 10 ml génériques. |

### Écritures et conflits

| Scénario | Résultat attendu |
| --- | --- |
| Deux clics pour 40 ml sur 350 ml | Un seul mouvement, un seul reçu et 310,0 ml restants. |
| Réponse perdue après le débit, puis renvoi identique | Le reçu initial revient sans nouveau débit malgré la nouvelle version du stock. Une demande différente portant le même identifiant est refusée. |
| Annuler le premier de deux débits | 350 − 40 − 25 + 40 = 325 ml. Une deuxième annulation laisse 325 ml. |
| Correction manuelle après le service | De 350 à 310 ml, puis inventaire à 280 ml. L’annulation automatique est bloquée, le stock reste à 280 ml. |
| Capacité de 700 à 750 ml puis retour à 700 ml | Une correction motivée de capacité seule conserve les 350,0 ml mesurés. Les deux corrections sont tracées. La dernière séquence bloquante est postérieure au service et empêche son annulation. |
| Recette supprimée après service | Conserver son nom et ses débits. L’annulation reste possible si chaque bouteille respecte les conditions de restitution. |
| Passer de 750 à 700 ml avec 720,0 ml enregistrés dans l’application | Une mesure de 680,0 ml et un motif donnent un aperçu puis une correction unique. Sans mesure ou sans confirmation de l’aperçu, aucun changement. |
| Correction conjointe par API ou MCP | Sans aperçu, accepter en une seule écriture une demande explicite autorisée avec capacité, volume mesuré, version courante et motif. Vérifier le même résultat après aperçu facultatif. Refuser en lecture seule, sans motif, sans version ou avec une version devenue périmée depuis l’aperçu. Aucun accès à l’historique. |
| Deux aperçus sur 60 ml | Après un débit de 40 ml, l’autre demande 30 ml. Nouvel aperçu sur 20 ml, aucun débit supplémentaire. |
| Changement d’unité ou de catégorie entre aperçu et confirmation | Recalcul et nouvelle confirmation même si le niveau n’a pas bougé. |

### Conservation et reprise

| Scénario | Résultat attendu |
| --- | --- |
| Service de 40 ml purgé après un débit de 25 ml sur 350 ml | 285 ml avant et après purge. Le service supprimé ne peut plus être annulé ou redébité par renvoi de son ancienne confirmation. |
| Service avant la date limite, annulation après | Conserver ensemble le service et son annulation. |
| Purge annulée, échec en cours de purge ou perte de session avant confirmation | Aucun mouvement supprimé et aucun niveau modifié. |
| Appel par un invité, un jeton API ou MCP | Refuser la lecture détaillée, la création et l’annulation de services ainsi que la purge, sans divulguer les mouvements. |
| Restauration ou retour à une version antérieure | Les anciennes demandes sont refusées. Tester le retour sur une copie de la sauvegarde compatible avec la version antérieure. |

## Séquencement technique proposé

Ces choix de mise en œuvre sont à vérifier dans les tâches concernées. Sérialiser les migrations Prisma avec [C-102](./tasks/C-102-recipe-write-conflicts.md) et tout autre changement de schéma. Relire le schéma intégré et régénérer la migration si nécessaire avant de la tester.

**Préparation de F-29.** Inventorier les capacités sur une copie isolée autorisée et vérifier les bornes numériques. Si le stockage en dixièmes retient un entier signé sur 32 bits, la limite technique est de 214 748 364 ml de capacité. Tout dépassement bloque la conversion jusqu’au choix d’une représentation plus large. Les sommes intermédiaires doivent être calculées sans débordement. Valider la même borne à toutes les entrées.

Avant toute migration et dans `validateDatabase()` avant installation d’un ZIP, exécuter un contrôle en lecture seule sur les anciennes bases. En cas d’ambiguïté, laisser la base active intacte et permettre de corriger les mesures sur une copie de travail. Après `keepLiveAppState()`, attribuer à la base restaurée une génération neuve avant la reprise des écritures. Sur une ancienne sauvegarde, l’initialiser lors de sa conversion. Prévoir une commande de renouvellement dans le protocole de reprise à froid.

**F-29** introduit la version du stock, le journal minimal des corrections et des capacités et la dernière séquence bloquante par bouteille, conservée après purge. Convertir les lectures et écritures de stock ensemble, y compris les formulaires, la simulation, les pénuries, les groupes, les tris, les catégories et les doublons en import.

F-29 résout les affectations certaines, notamment une bouteille nommée ou une catégorie à une seule bouteille non vide. Quand plusieurs répartitions peuvent changer le résultat, conserver l’état « Répartition à préciser » jusqu’au choix des bouteilles en F‑30. Mutualiser côté serveur le calcul par bouteille entre `computeEvening` et le futur aperçu. `EveningResults` affiche les valeurs renvoyées, sans refaire les arrondis. Adapter les clés de regroupement et de version des exports (`recordKey`, `stockVersionOf`), les schémas, clients, exemples OpenAPI et outils MCP. Annoncer la rupture de contrat et l’adaptation des clients avant mise à niveau. Vérifier les niveaux individuels, les totaux et le retour arrière sur copie.

**F-30** ajoute le geste de service, la consultation de l’historique, l’annulation et la purge manuelle dans l’application. Tester les droits côté serveur et les parcours de confirmation, refus et annulation. Ajouter le choix de répartition et le recalcul en simulation avant tout aperçu de service. Partir de la liste de `CocktailsPage.tsx`.

Vérifier les migrations F‑29 et F‑30 avec les contrôles de C‑99 dans `restoreCopySchemas.ts`, le rejeu sous `node:sqlite` sur base vide et sur copies historiques, et `PRAGMA foreign_key_check`. Conserver les identifiants et libellés historiques par instantané avec des références facultatives mises à nul en cas de suppression. Tester la rotation avec des copies antérieures et postérieures aux deux migrations, y compris après suppression d’une bouteille. La purge des services ne doit pas déclencher la rotation des copies.

## Contrats après la fusion de F-27

L’étude initiale portait sur `2716c807`, la relecture préparatoire sur `eb6ac799` avec F-27 à `5001f33f`. Vérification documentaire du 29 décembre sur `70f932683119772d68df6378ab96bcdbed842022` après la PR #497. L’accord de [C-77](./tasks/C-77-stock-overlap.md) portait sur le cumul et celui de F-27 sur la simulation seule. Les douze décisions ci-dessus couvrent la suite.

### Simulation et accès

- [La route](../../backend/src/routes/availability.ts) `POST /api/availability/evening` exige une session via [app.ts](../../backend/src/app.ts). Elle figure dans les lectures de [maintenance](../../backend/src/middleware/maintenance.ts). Conserver ces deux protections et l’exclusion de [Code Mode](../agents/mcp.md#code-mode). Les futures écritures de service ne doivent jamais rejoindre les lectures.
- [EveningPlan et EveningSimulation](../../backend/src/validation/availability.ts) décrivent une liste non vide de couples `cocktailId` et `glasses` (entier de 1 à 999), puis `feasible`, `volumes` et `checks`. [simulateEvening](../../backend/src/services/availabilityService.ts) refuse les doublons (400). Une recette absente fait échouer le calcul entier (404). `computeEvening` multiplie les quantités avant cumul et refuse les dépassements non finis. Un contrôle en attente ou un manque mesuré empêche de conclure à la faisabilité.
- Aujourd’hui, `requiredMl`, `availableMl` et `missingMl` décrivent les ressources, sans répartition physique. Un besoin mesuré sans stock apparaît dans `missingMl`. Le motif `noStock` vise une ligne de volume sans dose convertible et sans stock. Un [facteur nul](../../backend/src/validation/units.ts) ou une [ancienne quantité nulle](../../backend/src/validation/cocktails.ts) avec stock donne `unmeasured`. Garder ces distinctions en ajoutant les débits et le motif de répartition incertaine.
- [CocktailsPage](../../frontend/src/pages/admin/CocktailsPage.tsx) ouvre le planificateur. [La requête admin](../../frontend/src/queries/evening.ts) relit le stock à chaque simulation. Réutiliser [EveningResults](../../frontend/src/components/admin/cocktails/EveningResults.tsx) et [eveningNames](../../frontend/src/components/admin/cocktails/eveningNames.ts) pour les résultats et les homonymes. Conserver les protections contre les réponses tardives.

### Inventaire et concurrence

- [Bottle](../../backend/prisma/schema.prisma) conserve `capacityMl` et `remainingPercent` entiers. [Le formulaire](../../frontend/src/components/admin/bottles/bottleForm.ts) renvoie les deux. [La route de mise à jour](../../backend/src/routes/bottles.ts) applique les champs présents et synchronise les menus dans la transaction. [Le catalogue MCP](../../backend/src/mcp/catalog.ts) illustre encore une écriture du pourcentage. Modifier ensemble validation, exemples et clients. Comparer les valeurs héritées à l’état relu dans la transaction.
- [Les pénuries](../../backend/src/routes/shortages.ts) additionnent les pourcentages et comparent au seuil `(desiredStock - 1) × 100 + minimumPercent`. Conserver séparément la cible [des achats](../../frontend/src/components/admin/shortages/missingBottles.ts) de `desiredStock` bouteilles. À 209,9 ml sur 700 ml, il manque 0,1 ml au seuil de 30 %, soit environ 0,0143 point. Vérifier aussi [la visibilité des menus](../../backend/src/services/menuVisibility.ts) et [le décompte par catégorie](../../backend/src/routes/categories.ts).
- Distinguer la version de correction d’une bouteille de [la version de la liste complète](../../backend/src/services/bottleExport.ts) destinée aux exports. Vérifier [le regroupement](../../backend/src/utils/bottlesExport.ts), [la lecture des anciens fichiers](../../backend/src/utils/bottlesImport.ts), [les doublons](../../backend/src/services/bottleImport.ts) et [les créations pendant un import de recettes](../../backend/src/services/cocktail/cocktailImport.ts).
- C-102 est encore au plan sur cette base. Tenir compte de son contrat de remplacement de recette lorsqu’il sera intégré, sans l’étendre aux modifications ciblées. Pour le service, revalider aussi les entrées indirectes du calcul, même à version de recette inchangée. Conserver les règles de [suppression](../../backend/src/services/deletionService.ts) et distinguer un lien courant détaché d’un identifiant historique.

### Restauration et rotation

[La restauration](../../backend/src/services/backupService.ts) valide le ZIP extrait avant le remplacement, conserve l’état de l’instance et peut recommander un redémarrage pour un ancien schéma. [Les paramètres](../../frontend/src/pages/admin/SettingsPage.tsx) demandent confirmation avant l’envoi. La génération des confirmations doit donc être indépendante de l’état conservé. Pour un ancien schéma, vérifier que ni la conversion ni le renouvellement ne restent en attente quand les écritures de stock redeviennent possibles.

[La rétention de C-99](./tasks/C-99-pre-restore-retention.md) commence après reconnexion. [RestoreCopySchemas](../../backend/src/services/restoreCopySchemas.ts) construit ses références à partir des migrations livrées. En présence d’un historique de migrations, vérifier qu’il décrit un préfixe continu des migrations livrées et concorde avec les objets présents. Sans historique, le contrôle se fonde sur le socle `0_init`. Préserver les copies douteuses hors quota. Un échec de rotation ne défait pas une restauration réussie. Distinguer la génération des confirmations, la session de l’administrateur et la preuve d’origine des [copies avant restauration](../operations.md#copies-avant-restauration).
