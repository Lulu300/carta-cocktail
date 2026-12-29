---
id: E-129
title: "Empêcher le double envoi du brouillon de création d’une section"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [E-128]
touches: [frontend/src/components/admin/menus/MenuSectionsManager.tsx, frontend/src/components/admin/menus/MenuSectionsManager.test.tsx, frontend/src/components/admin/menus/MenuSectionsManager.creation.test.tsx, frontend/src/hooks/unsavedDialogs.test.tsx, e2e/tests/section-create.spec.ts]
sources: []
branch: fix/E-129-section-draft-submit
pr: 480
---

## Contexte

[E-128](E-128-section-create-submissions.md) a confirmé deux créations pour un double clic ou deux appuis sur Entrée très rapprochés. Le 28 décembre 2026, le propriétaire a validé une correction séparée en précisant « Oui, protéger uniquement le brouillon en cours ».

## Problème constaté

Deux événements `submit` peuvent atteindre le formulaire avant que le bouton Créer ne soit désactivé. Chaque événement valide déclenche une mutation. La file de la carte exécute les deux écritures successivement et la relecture retrouve deux identifiants distincts.

## Ce qu'il faut faire

Dans le formulaire de création partagé par les éditeurs de carte, protéger le brouillon dès la première soumission valide, avant tout traitement asynchrone ou nouveau rendu. Ignorer un nouvel envoi de ce brouillon tant que le premier est en cours. Un nom vide après suppression des espaces ne doit ni lancer une mutation ni bloquer la prochaine saisie valide.

Associer le suivi de l’envoi au brouillon qui l’a lancé. Après refus, laisser la personne réessayer explicitement. Après abandon ou succès, une nouvelle ouverture crée un brouillon indépendant, même si le nom est identique. Un nouvel envoi valide peut rejoindre la file pendant que la réponse précédente est encore attendue.

## Critères d'acceptation

- [x] Pour deux `submit` valides du même brouillon dans le même tour, une seule mutation, un seul POST et, après succès, un seul identifiant relu. Le clic simple, le double clic et les deux Entrée rapprochées aboutissent chacun à une seule création.
- [x] Une saisie invalide ne bloque pas la suivante. Après refus, la saisie et le focus restent dans le dialogue, une seule erreur accessible apparaît et son acquittement ne ferme rien. Seul un nouvel envoi explicite crée une autre tentative, même sans changer le nom.
- [x] Deux créations volontaires, même homonymes, donnent deux identifiants distincts. L’abandon et la réouverture ne renvoient rien spontanément.
- [x] Un succès ou un refus tardif de l’ancien envoi ne ferme pas le nouveau dialogue, ne déplace pas son focus et ne remplace ni sa saisie ni son erreur. Si le nouveau brouillon a déjà été soumis, il reste protégé jusqu’à sa propre réponse.
- [x] Les confirmations d’abandon, le retour du focus, les invalidations et l’ordre des écritures restent conformes à [E-109](E-109-modal-save-errors.md) et [E-114](E-114-unsaved-dialogs.md).

## Tests à ajouter ou adapter

1. **Régression déterministe, rouge puis verte.** Avec Vitest, le vrai client TanStack et MSW, retenir la première réponse. Déclencher deux `submit` dans le même `act` avant rendu. Compter séparément événements, mutations, POST et identifiants relus après libération et fin de la file. Avant correction, montrer que l’attente d’un seul envoi échoue avec deux mutations et deux POST successifs. Après correction, rejouer le même test et vérifier l’unique écriture. Un seul POST avant libération ne suffit pas.
2. **Gestes réels avant et après correction.** Sur pile isolée avec Playwright, tester séparément clic simple, double clic à coordonnées fixes et deux Entrée sans injection de `submit`. Relever cadence, cible réelle du second geste, focus et désactivation, même si la fenêtre a déjà fermé. Rapprocher les POST et les 201 livrés de la relecture automatique et d’un GET admin indépendant sans cache sur carte neuve. Vérifier la liste complète par identifiant, nom, position et carte. Conserver les échecs initiaux et les résultats après correction. Si la cadence ne reproduit pas le doublon initial, le signaler sans confondre ce cas avec le témoin synchrone.
3. **Contrôles.** Tester le nom blanc puis valide, le refus actif puis la nouvelle tentative avec et sans modification, deux cycles volontaires avec noms identiques ou différents et la confirmation au clavier. Vérifier une seule alerte et le retour du focus après acquittement ou Rester dans les deux langues.
4. **Réponses tardives.** Retenir la réponse du brouillon A, abandonner, rouvrir et saisir le brouillon B. Libérer le 201 de A ou un 409 explicitement simulé. Contrôler la relecture, la saisie de B, l’absence d’ancienne erreur, Échap puis Rester et l’envoi explicite de B.

   Refaire le scénario avec deux brouillons homonymes en soumettant B avant de libérer A. Constater dès lors une seule mutation de B en attente dans la file, sans attendre son POST. Libérer la réponse de A, puis observer le POST de B et retenir sa réponse. Dans le témoin déterministe, déclencher un nouvel événement `submit` sur le formulaire de B pour solliciter son gestionnaire même si le bouton est désactivé. Vérifier que B reste protégé jusqu’à sa propre réponse. Libérer celle-ci et vérifier, une fois la file vide, une seule mutation et un seul POST pour B au total. La relecture automatique finale peut être commune à A et B. Les deux créations volontaires successives du point 3 ont chacune leur propre cycle de relecture.

## Points d'attention

Aucun délai arbitraire, verrou par nom, carte ou session, changement du serveur, du contrat ou de la file partagée. Conserver les règles de fermeture et les retours des autres opérations. Respecter les [conventions Playwright](../../agents/frontend.md#playwright) et mesurer la marge du profil complet avant d’ajouter un parcours. Un 409 injecté ne constitue pas un refus réel du serveur de création.

## Journal

- 2026-12-28 — Fiche ouverte à la suite de la décision consignée dans E-128. Correction à confier à un autre auteur après fusion du diagnostic, avec sa propre branche et sa propre PR.
- 2026-12-28 — Phase locale sur `2ce1718774231c2faa25a214f77bc957dd112469`, après fusion de la PR 472. Le témoin `faef96d2a768ad3df92ce59138a107a257f1e472` ne change que les tests. Sur `5375baf9ff0cc4731204ce8eeb37c90ff77a0063`, le formulaire prend un verrou synchrone après validation du nom et le libère sur erreur. La fermeture démonte ce formulaire et détache son observateur. Chaque ouverture a donc son propre verrou. Aucun changement de la file, de l’API ou du serveur.
- 2026-12-28 — Dans les deux suites ciblées, trois échecs sur 68 avant correction, puis 68 réussites. Le tableau distingue les événements du formulaire, les mutations TanStack, les POST reçus par MSW et les identifiants du GET automatique après drainage. Les réponses et le stockage sont simulés. Pour les deux derniers cas, B porte le même nom que A et rejoint la file avant la réponse de A. La troisième soumission atteint le gestionnaire de B pendant que sa propre réponse est retenue.

| Cas | Événements | Mutations avant → après | POST avant → après | Identifiants relus avant → après |
| --- | ---: | ---: | ---: | --- |
| Deux soumissions dans le même tour | 2 | 2 → 1 | 2 → 1 | 41, 42 → 41 |
| A répond 201, B est sollicité deux fois | 3 | 3 → 2 | 3 → 2 | 41, 42, 43 → 41, 42 |
| A répond 409 simulé, B est sollicité deux fois | 3 | 3 → 2 | 3 → 2 | 41, 42 → 41 |

- 2026-12-28 — Un seul POST part avant la première libération dans les trois cas, y compris sur le témoin. Après correction, B peut toujours rejoindre la file derrière A. En français et en anglais, si B est encore en cours de saisie, le 201 ou 409 tardif de A préserve le champ, son focus et l’absence d’erreur. Après Échap puis Rester, le focus revient dans le dialogue. Le nom blanc ne lance rien. Après refus actif, l’alerte unique s’acquitte au clavier et rend le focus à Créer. Seul un envoi explicite relance la création, à nom identique ou modifié. Deux créations volontaires, homonymes ou non, donnent deux cycles de relecture et deux identifiants distincts.
- 2026-12-28 — Avec Node 26.15.0 et deux workers Vitest, les 3 027 tests frontend passent dans 181 fichiers. Couverture des lignes 99,53 %, branches 96,02 %, fonctions 98,93 %, instructions 99,01 % et lignes exécutables modifiées 6/6. Typage, lint, formatage, build standard, build avec cartes de sources cachées, contrôles CSS et budget réussis. Le JS initial passe de 139 973 à 139 980 octets gzip niveau 9, soit 20 octets de marge sur 140 000. Les cinq préchargements sont inchangés. Le précache garde 20 fichiers sans code d’administration. Les 17 tests du plan passent et l’aperçu ciblé ne signale aucun chemin hors périmètre.
- 2026-12-28 — Le clic, le double clic et les deux Entrée de `user-event` produisent chacun un seul événement sur les deux versions. La restitution native du focus et les gestes réels restent à mesurer. Après signal, mesurer d’abord le profil complet `chromium-main` sans ajout et conserver au moins 100 requêtes libres sur 600 par pile en comptant les requêtes sans réponse. Rejouer ensuite sur piles isolées les trois gestes du point 2 sur le témoin et la correction, à instrumentation identique. Conserver les échecs, les cibles et les cadences, les GET automatiques et indépendants et les coûts par parcours. Aucun parcours Playwright ajouté à ce stade. Les vérifications ciblée et complète restent à exécuter.
- 2026-12-28 — Reprise après relecture de `55d056e8`. Extension de `touches` à `MenuSectionsManager.creation.test.tsx` pour réunir les scénarios de création et leurs aides près du gestionnaire. Les contrôles d’abandon, d’historique et de renommage communs restent dans `unsavedDialogs.test.tsx`. Le champ de création est à nouveau recherché par son nom accessible dans les deux langues.
- 2026-12-28 — Sur `be0718801486d69d4878ccc11bb1b86d9d3528b9` à 15 h 15 UTC, deux échecs sur 74 tests ciblés. Après un premier refus non acquitté, le témoin impose dans le même `act` un réessai puis un clic sur l’ancienne croix encore connectée. Le focus passe du champ à Créer et le clic détache l’observateur de la deuxième mutation. Après 201, le GET retrouve la section 41 mais le dialogue reste ouvert. Après un nouveau 409 simulé, l’alerte reste vide. La sonde qui poursuit alors le troisième envoi observe trois soumissions, deux mutations et deux POST. Sans le clic, les deux témoins réussissent.
- 2026-12-28 — Sur `2b4ef89eb2dc2e100acb158287d22b1b02bfa262` à 15 h 16 UTC, 74/74. L’acquittement du formulaire de section ne réinitialise plus l’observateur pendant l’envoi. Le démontage conserve le rappel stable de détachement. Avec ou sans le clic, le 201 ferme le dialogue et rend le focus au déclencheur. Le second refus affiche sa propre alerte unique, focalise sa croix et permet un troisième envoi explicite. Après drainage, trois POST et une seule section relue. Si B homonyme en file reçoit son propre refus après le 201 ou le 409 de A, la relecture commune retrouve A seul ou aucune ligne. Après réessai de B, elle retrouve respectivement 41 et 42 ou 41 seul.
- 2026-12-28 — Sur ce même commit, les 3 033 tests frontend passent dans 182 fichiers avec deux workers. Couverture des lignes 99,54 %, branches 96,02 %, fonctions 98,93 %, instructions 99,01 % et lignes exécutables modifiées 9/9 contre `2ce17187`. Typage, lint, formatage, builds standard et avec cartes cachées, budget et CSS passent. JS initial de 139 988 octets gzip niveau 9, marge de 12 octets sur 140 000, précache de 20 fichiers sans administration.
- 2026-12-28 — Limite du double clic simulé sur les deux versions de cette reprise. La seconde pression de `user-event` vise le bouton déjà désactivé et place le focus sur `main` avant la libération de la réponse. Le double de dialogue ne garantit pas l’inertie native. La sonde exigeant le retour au déclencheur échoue dans ce cas. Vérifier précisément la cible et le focus en navigateur après mesure du quota. Aucun parcours ajouté, aucune pile lancée. Les critères restent ouverts.
- 2026-12-28 — Chromium en anglais sur piles neuves, témoin `faef96d2a768ad3df92ce59138a107a257f1e472` puis corrigé `d6c9168c8c829bd73c4bc53787620342cd0e4368`, avant intégration d’E-95. Premier arrêt du témoin avant disponibilité, sans geste ni mesure, cause indéterminée. Après reprise des droits d’extraction, contrôle du commit de l’archive, des chemins, contenus, modes et du gestionnaire exporté. Même sonde privée, un worker, aucune relance.
- 2026-12-28 — Sur chaque bras, le clic simple soumet une fois. Le double clic à coordonnées fixes (1,4 puis 1,5 ms entre descentes) et les deux Entrée (2,8 puis 2,9 ms) soumettent chacun deux fois le même formulaire avant réponse, sans injection. Pressions et relâchements sur Créer encore actif au pointeur, sur le champ au clavier avec clics implicites sur Créer. Le focus reste sur la cible puis revient au déclencheur après succès, sans fuite ni réouverture. Sur cartes neuves, le nombre de POST transmis et de 201 livrés reste à un pour le clic simple et passe de deux à un pour le double clic comme pour les deux Entrée. Le GET automatique puis le GET admin indépendant sans cache confirment les identifiants distincts, noms, positions et cartes. L’affichage concorde. Ces cadences automatisées ne mesurent ni la fréquence humaine ni les mutations internes.
- 2026-12-28 — Profil complet sans ajout sur `d6c9168c` à 442 appels. Pour les deux bras dans le même ordre, total et pic sur 60 s au pointeur de 465 puis 464 (23 puis 22 privés), au clavier de 453 puis 452 (12 puis 11 privés). Respectivement 0, 1, 0 et 3 sans réponse inclus, aucun 429, au moins 135 libres sur 600. Sur la fusion locale `63653c4e` avec `00eabcfc`, 141 tests ciblés réussis. JS initial de 139 987 octets gzip niveau 9, marge de 13 sur 140 000, précache de 20 fichiers sans administration. Reprendre le profil sans ajout sur la base intégrée avant les contrôles Chromium des points 3 et 4. Aucun parcours ajouté au dépôt.
- 2026-12-28 — Points 3 et 4 sur `cbba0d7bd36cdaa46587678c0d78e9be9cdc7a41`, base `00eabcfc`, avant C-114. Après la référence sans ajout, chaque groupe de la sonde V dispose d’une pile neuve avec les 32 titres de `chromium-main` dans le même ordre puis ses deux cas privés. Un worker, zéro relance automatique. Deux arrêts restent hors tableau, le premier essai de `retry-en` avec la sonde précédente et le premier lancement de `cycles`. Leur coût et leur cause exacte restent inconnus. La veille de l’hôte couvre 1 294 des 1 312 secondes de ce dernier lancement.

| Profil réussi | Socle + privés | Total et pic sur 60 s | Sans réponse incluses | Libres sur 600 |
| --- | ---: | ---: | ---: | ---: |
| Référence sans ajout | 442 + 0 | 442 | 0 | 158 |
| retry-en | 441 + 26 | 467 | 3 | 133 |
| retry-fr | 442 + 26 | 468 | 3 | 132 |
| cycles | 441 + 28 | 469 | 2 | 131 |
| typing-en | 442 + 27 | 469 | 0 | 131 |
| typing-fr | 441 + 27 | 468 | 3 | 132 |
| queued-201 | 441 + 23 | 464 | 4 | 136 |
| queued-409 | 441 + 27 | 468 | 0 | 132 |

- Un client et une fenêtre par pile réussie, aucun 429. Les six connexions dont un échec, l’export et l’import de sauvegarde sont inclus. Les groupes restent sous 35 appels privés et 477 au total. Sur les quatorze cartes neuves, 30 POST de section émis par les pages, dont 10 refus 409 simulés sans transmission et 20 écritures réelles en 201. À chaque cycle, le GET automatique puis le GET indépendant sans cache confirment les identifiants, cartes, noms et positions des écritures acquises. L’affichage confirme le nombre et l’ordre des noms.
- En anglais et en français, le blanc ne part pas. Après refus, saisie conservée et focus sur la croix de l’unique alerte. L’acquittement rend le focus à Créer sans fermer. Seul un réessai volontaire, inchangé ou modifié, écrit. En anglais, après abandon sans envoi, deux ouvertures volontaires donnent deux cycles et deux identifiants distincts, même à nom identique.
- Après abandon volontaire de A pendant la retenue de sa réponse, une nouvelle ouverture permet de saisir B. Un 201 retenu correspond déjà à une écriture. Dans les deux langues, sa livraison ou celle du refus simulé préserve la saisie et le focus de B, sans ancienne erreur. Échap puis Rester rend le focus au champ avant l’envoi explicite.
- En anglais, B homonyme soumis avant la livraison de A reste occupé, focus sur Annuler. Son POST part après cette livraison. Les contrôles retrouvent B protégé pendant la retenue de sa propre réponse. La première relecture est commune. Si B reçoit son propre refus, seule sa nouvelle alerte apparaît, y compris après relecture. L’acquittement et le réessai volontaire donnent un second cycle. La surveillance continue du focus et des attributs cesse avant livraison de B. Les mutations en attente, la soumission forcée de B désactivé, le clic périmé et le drainage interne restent couverts par Vitest.
- 2026-12-28 — Fusion locale `24d89053146c5730799f60e3449f0b755d1396ae` avec `83f27f3337780de4de7f13ce350ab8873782927a`. C-114 change la lecture du ZIP lors de la restauration du profil ordinaire. C-122 apporte des tests de diagnostic et E-130 sa fiche. Les résultats Chromium précédents restent historiques. Sur la fusion, 141 tests ciblés réussis, build avec cartes cachées à 139 987 octets de JS initial gzip niveau 9 sur 140 000, précache de 20 fichiers sans administration et contrôle CSS réussi. Aucun parcours permanent ajouté. Restent les validations ciblée et complète sur la tête à jour puis la relecture indépendante.
- Le gestionnaire (249 lignes) garde le verrou au plus près du cycle de vie du formulaire. La suite de création (384 lignes) partage les aides MSW et les compteurs entre scénarios. La suite transversale (761 lignes, 33 de moins) conserve les témoins communs de fermeture, de navigation et de renommage.
- 2026-12-28 — PR 480. Après intégration d’E-121, les 23 commandes de validation ciblée passent sur `fad138c06584d24f856b7dd4b6fe025a78a26a76` propre, base `0d73b41f5417acfa21c2d18aea0d5fd7c2465428`. Les sources et tests de création sont inchangés. Les 3 041 tests frontend, les deux passages Smoke et les 86 tests Playwright, préparations comprises, réussissent. La restauration ordinaire après C-114 confirme les données et la photo après reconnexion. Les profils principal, cartes, public et mobile comptent respectivement 442, 188, 347 et 346 appels, dont 0, 2, 3 et 0 sans réponse. Au moins 158 libres sur 600 et aucun 429. Contrôle séparé du build avec cartes cachées sur cette tête, 139 985 octets de JS initial gzip niveau 9, marge de 15 sur 140 000. Précache de 20 fichiers sans administration, deux feuilles CSS conformes. La PR portera les résultats de validation complète du commit de clôture.
