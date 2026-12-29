---
id: F-28
title: "Valider la précision nécessaire avant de débiter les verres servis"
phase: F
lane: docs
criticite: basse
effort: M
status: done
owner: agent
depends_on: [F-27]
touches: [docs/plan/README.md, docs/review/2026-12-13/13-produit.md, docs/plan/stock-service.md, docs/plan/tasks/F-29-precise-stock-model.md, docs/plan/tasks/F-30-record-servings.md, docs/plan/tasks/C-125-interrupted-restore-recovery.md]
sources: ["13-produit.md §7 · Enregistrer"]
branch: docs/F-28-stock-precision-study
pr: 500
---

## Contexte

Les niveaux actuels sont des pourcentages entiers. Un trait de 0,6 ml représente moins de 0,1 point sur 700 ml.

## Problème constaté

Une succession de petits débits arrondis perdrait la trace des quantités réellement utilisées.

## Ce qu'il faut faire

Consigner [les décisions du propriétaire et les exemples v7](../stock-service.md). Vérifier sur la base de F-27 la précision, la conversion des anciens niveaux, les imports, les conflits, l’annulation et la reprise. Distinguer les choix techniques des décisions produit. Requalifier [F-29](F-29-precise-stock-model.md) puis [F-30](F-30-record-servings.md) sans modifier leurs dépendances.

## Critères d'acceptation

- [x] Le choix de poursuivre ou de renoncer et ses motifs sont consignés.
- [x] Si retenu, dix traits donnent 6 ml de débit sans dérive. Les scénarios de conflit et de retour arrière sont spécifiés avant toute écriture.

## Tests à ajouter ou adapter

Vérifier sur papier dix débits successifs, un double clic, une annulation après un autre débit, une correction manuelle et une restauration de sauvegarde.

## Points d'attention

Décision reçue. Étude documentaire et vérification sur papier uniquement. Aucun changement de code ou de schéma, aucun essai de migration ni accès aux données. Les essais futurs sont limités aux copies isolées. Aucun accord pour migrer le stock réel ou publier une version.

## Journal

- 2026-12-13 — En attente de la décision indiquée dans les points d’attention.
- 2026-12-29 — Réponse du propriétaire sur la v7 « Valider ce périmètre et autoriser le développement après les prérequis, avec essais sur copie uniquement ». Poursuivre pour suivre les petites doses sans dérive et pouvoir annuler un service réel en conservant les autres mouvements. F-27 est intégrée par la PR #497. L’étude redevient autonome (`todo`, `owner: agent`).
- 2026-12-29 — Extension de `touches` à `docs/plan/stock-service.md` pour conserver ensemble les douze décisions et les exemples, et aux fiches F-29 et F-30 pour lever l’attente humaine et préciser les exigences et essais propres à chaque étape sans les lancer.
- 2026-12-29 — [Contrats relus après fusion](../stock-service.md#contrats-après-la-fusion-de-f-27) sur `70f93268`. La simulation reste en lecture seule. La v7 distingue l’estimation de la carte, le débit après répartition et la correction d’inventaire. [Sur papier](../stock-service.md#cas-à-vérifier-exclusivement-sur-copie-isolée), dix traits retirent 60 dixièmes de ml sur 7 000. Le double clic laisse 310 ml sur 350 ml. Après un second débit de 25 ml, annuler le premier rend 40 ml et laisse 325 ml. Une correction à 280 ml bloque cette restitution. [Restaurer la sauvegarde](../stock-service.md#retour-à-la-sauvegarde-et-retour-de-version) prise à 310 ml invalide les demandes antérieures et nécessite un rapprochement manuel.
- 2026-12-29 — Ciblé réel réussi sur `b2157c7a18c67940a70088c34a2635369bd61f9d` propre, base `70f93268`. Les 11 commandes passent, dont neuf commandes `node --test` avec 545 tests réussis, aucun saut et 14 suites au compteur interne de Node. Aucun chemin hors périmètre. Le rapport compte cinq exclusions. L’installation et les tests de `scripts/quality` et les builds Docker multiplateformes sont réservés au mode complet. Le backend et le frontend sont exclus séparément faute de changement de paquet. Smoke et Playwright sont exclus ensemble faute de changement de l’application ou des piles. Aucune couverture mesurée, `complete: false`.
- 2026-12-29 — Après relecture, précisions sur l’arrondi par bouteille, les sources retrouvées et le refus des corrections préparées avant restauration ou purge non vide. Les douze décisions restent inchangées. Le ciblé précédent ne couvre pas ce nouveau commit. Seules les simulations du workflow sont prévues à ce stade, sans validation réelle de la nouvelle tête. F-28 reste en relecture.
- 2026-12-29 — Extension de `touches` à la seule fiche [C-125](C-125-interrupted-restore-recovery.md) pour isoler un risque préexistant relevé à la lecture de `211c4470`. Un arrêt brutal entre le remplacement de la base et celui des photos pourrait laisser des données dépareillées au redémarrage. Aucun incident observé. Suivi distinct, sans démarrage ni modification de la v7 ou des dépendances de F-29 et F-30.
- 2026-12-29 — Après intégration de #498, le ciblé de F-28 a réussi sur `971504c02ccfe78eff73a24b30788063f657e33e` contre `b22366532ace18132f3d401e0a43fe39a327af0d` (`status: passed`, `dirty: false`, `outside: []`, `complete: false`). Ce résultat ne vaut que pour cette paire.
  - Les 11 commandes ont renvoyé le code 0. Le contrôle du diff et la validation de 394 fiches précèdent neuf commandes `node --test`. Les 545 tests d’outillage ont réussi sans saut. Node compte 14 suites dans la première commande de tests et aucune dans les huit autres.
  - Le rapport recense cinq exclusions. L’installation et les tests de `scripts/quality` et les builds Docker multiplateformes nécessitent le mode complet. Le backend et le frontend sont exclus séparément car identiques à la base. Smoke et Playwright sont exclus ensemble faute de changement de l’application ou des piles.
  - La parité Compose vérifie uniquement la configuration. Aucune couverture mesurée, aucun essai de migration, de restauration ou de reprise après interruption.
- 2026-12-29 — Après #499 et #365, ciblé réussi sur `ea476db6de1f9cd9ff67935a9587325355afa517` contre `733a36323858d8a1f3a591c9cbacf3c742af9d82` (`status: passed`, `dirty: false`, `outside: []`, `complete: false`). Les 11 commandes passent, dont le contrôle du diff, la validation de 395 fiches et neuf commandes `node --test`. Les 545 tests d’outillage réussissent sans saut. Node indique 14 suites pour la première commande de tests et zéro pour les huit autres.
  - Les cinq exclusions restent inchangées. Le mode complet inclut l’installation et les tests de `scripts/quality` ainsi que les builds Docker multiplateformes. Le ciblé exclut séparément le backend et le frontend, identiques à la base, et ensemble Smoke et Playwright, faute de changement de l’application ou des piles. Aucune couverture mesurée sur ce ciblé.
  - Les douze décisions et les exemples ont été vérifiés sur papier. Dix traits de 0,6 ml retirent 6,0 ml et laissent 694,0 ml sur 700 ml. L’étude ne change aucun comportement et ne réalise ni migration ni restauration de stock. La PR #500 portera la validation complète de la révision de clôture.
