---
id: E-128
title: "Diagnostiquer deux soumissions rapprochées lors de la création d’une section"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: [E-114]
touches: [frontend/src/components/admin/menus/MenuSectionsManager.tsx, frontend/src/components/admin/menus/MenuSectionsManager.test.tsx, frontend/src/components/admin/menus/useMenuSections.ts, frontend/src/components/admin/menus/useMenuMutation.ts, frontend/src/hooks/unsavedDialogs.test.tsx, e2e/tests/modal-errors.spec.ts, docs/plan/tasks/E-129-section-draft-submit.md]
sources: []
branch: docs/E-128-section-create-submissions
pr: 472
---

## Contexte

Lors de la relecture de [E-114](E-114-unsaved-dialogs.md), un témoin jsdom sur `09f1221a` a déclenché deux événements `submit` synchrones sur la création d’une section, dans un même `act`, avant le rendu du bouton désactivé. Les deux événements précédaient toute demande d’abandon.

## Problème constaté

Le double HTTP a intercepté deux POST. Il renvoyait deux fois le même identifiant, ce qui explique aussi l’avertissement React de clé dupliquée. Cette expérience ne permet pas de conclure qu’un double clic ou deux appuis sur Entrée produisent ce résultat en navigateur, ni que le serveur accepte deux créations.

La lecture de `7cb974a6` suggérait que chaque événement avec un nom non vide appelait déjà une mutation avant E-114. Avec une soumission unique suivie d’un abandon et d’une réouverture, les tests E-114 ne constatent aucun renvoi automatique.

## Ce qu'il faut faire

Comparer la base antérieure à E-114 et la version intégrée avec un scénario identique. Distinguer les événements, les appels de mutation, les requêtes effectivement émises, les réponses et le contenu de la carte relue. Identifier les gestes qui permettent éventuellement de doubler une intention et conclure sur la nécessité d’une correction distincte.

## Critères d'acceptation

- [x] Le témoin à deux événements sans abandon est comparé sur les deux versions identifiées par SHA.
- [x] Le double clic, les appuis rapprochés sur Entrée et les deux créations volontaires sont documentés séparément avec leurs décomptes.
- [x] Les réponses HTTP et les sections réellement présentes après relecture sont distinguées des résultats simulés.
- [x] Le bilan précise le rôle de la file, les limites des mesures et les suites justifiées.

## Tests à ajouter ou adapter

Dans jsdom, retenir la première réponse et injecter deux événements de soumission dans le même tour, sans fermer la fenêtre. Utiliser des identifiants distincts pour deux succès simulés. Comparer à une soumission unique et à un second envoi volontaire après un refus. Sur une pile isolée autorisée, vérifier séparément le double clic et Entrée rapprochée. Relever les corps envoyés, les statuts, les identifiants retournés et l’état relu.

Conserver le témoin avec abandon, réouverture et nouveau nom. Après le 201 de la première création, refuser la fermeture du second brouillon puis le soumettre explicitement. Vérifier les deux noms et les deux identifiants. Contrôler aussi le 409 tardif.

### Comparaison jsdom du 28 décembre 2026

Même éditeur, même scénario et première réponse retenue sur `7cb974a693e9130caaeafbac822c55cef354bec6` (avant E-114) et `c9e25feb1402752a4b3225383d1c6958d2c4eaa0` (après E-114). Deux `submit` injectés dans le même `act`, sans abandon, déclenchent sur chaque version deux appels à `mutate` avant désactivation. Une mutation attend, un seul POST atteint MSW avant libération. Après le premier 201, le second POST part. Les deux 201 simulés ont les identifiants 41 et 42, tous deux présents dans l’unique relecture simulée.

Sur chaque version, le clic simple, le double clic de `user-event` et ses deux Entrée donnent chacun un seul `submit`, une mutation et un POST. Après un 409 simulé, seul un nouvel envoi explicite, avec ou sans correction du nom, produit le second POST et un 201. La comparaison établit la préexistence du cas synchrone. Elle ne mesure ni les gestes natifs avant E-114 ni le stockage serveur.

### Chromium sur la seule version après E-114

Sur `c9e25feb1402752a4b3225383d1c6958d2c4eaa0`, Playwright a piloté Chromium 159 en anglais à 1 280 × 720, une fois par cas sur carte vide. Sans injection de `submit` ni interception réseau, le double clic à coordonnées fixes vise deux fois Créer, avec le focus dans le champ puis sur le bouton. Les deux Entrée distinctes visent le champ focalisé. Dans chaque paire, le second geste et les deux soumissions ont lieu avant désactivation, fenêtre ouverte. Les intervalles entre pressions sont automatisés et ne renseignent pas sur la fréquence chez les utilisateurs.

F et N désignent les corps `{"name":"First"}` et `{"name":"Next"}`. Les identifiants sont propres à chaque pile. La flèche sépare deux cycles relus, la virgule deux lignes dans le même GET, par position à partir de zéro.

| Cas | Carte | submit | POST transmis | Réponses réelles | GET admin indépendant sans cache |
| --- | ---: | ---: | --- | --- | --- |
| Clic simple | 9 | 1 | F | 201 | First 1 |
| Double clic, 1,8 ms | 10 | 2 | F + F | 201, 201 | First 2, First 3 |
| Deux Entrée, 2,4 ms | 9 | 2 | F + F | 201, 201 | First 1, First 2 |
| Deux appels API directs, sans geste | 10 | 0 | F + F | 201, 201 | First 3, First 4 |
| Deux créations volontaires | 9 | 2 | F → N | 201, 201 | First 1 → First 1, Next 2 |
| Deux créations volontaires homonymes | 10 | 2 | F → F | 201, 201 | First 3 → First 3, First 4 |
| Réouverture avant le 201 retenu | 9 | 2 | F → N | 201, 201 | First 1 → First 1, Next 2 |
| Réouverture avant le 409 simulé | 10 | 2 | N seul | 201 | vide → Next 3 |
| Double clic, 1,7 ms, réponse retenue | 9 | 2 | F + F | 201, 201 | First 1, First 2 |
| Deux Entrée, 2,4 ms, réponse retenue | 10 | 2 | F + F | 201, 201 | First 3, First 4 |

Dans les quatre paires rapides, Playwright observe le départ du second POST après les en-têtes du premier 201 côté page, avant la fin de la lecture instrumentée de son corps. Une seule relecture automatique suit les deux POST. Dans les deux paires avec réponse retenue, un seul POST est parti à la libération. La réponse amont de `route.fetch` et sa livraison à la page concernent le même envoi. Cet ordre concorde avec la file par carte de `useMenuMutation`, qui sérialise les demandes sans les dédupliquer. Seul jsdom mesure directement les appels de mutation.

Les deux créations volontaires passent par deux ouvertures et un POST par cycle. Pour les deux réouvertures pendant l’envoi, Next est déjà saisi quand la page reçoit la première réponse. Avant le second Échap, First est relu seul après le 201, la liste reste vide après le 409 injecté sans transmission. Ce 409 teste le client, hors du contrat de création (201 ou 400). Rester reçoit le focus puis le rend au champ, Next reste intact sans ancienne alerte. Un seul départ côté page précède le clic explicite sur Créer.

Les neuf parcours de l’éditeur totalisent 17 soumissions, 17 départs côté page dont un simulé, 16 transmissions et 16 réponses réelles 201. Les deux POST directs donnent deux autres 201 et confirment séparément l’acceptation des homonymes. Les 14 GET indépendants de contrôle ont répondu 200. Les listes complètes concordent avec les créations confirmées par identifiant, carte, nom et position. Les 13 relectures automatiques de l’éditeur ont aussi répondu 200 et les noms affichés concordent. Ces relevés établissent le stockage au moment du GET, sur ce seul moteur et à ces cadences.

## Points d'attention

Préserver les garanties de [E-109](E-109-modal-save-errors.md) et d’E-114. Ce diagnostic ne modifie ni les règles d’écriture, ni la file partagée, ni les contrats. Une éventuelle décision produit revient au propriétaire.

## Journal

- 2026-12-27 — Constat autonome de la relecture E-114. Deux requêtes interceptées dans jsdom, sans mesure comparative exécutée sur la base, sans geste réel ni vérification des données du serveur.
- 2026-12-28 — La relecture indépendante des mesures confirme les quatre critères du diagnostic. Les dix mesures Chromium sur `c9e25feb` sont complètes, y compris les quatre doublons observés à des intervalles automatisés de 1,7 à 2,4 ms. Profil initial 32/32, puis 34/34 dans chacun des cinq groupes, au plus 472 appels sur 600, sans 429. Les sept demandes sans réponse sur les six lancements sont hors des cas privés selon les décomptes.
- 2026-12-28 — Les identifiants proviennent des réponses 201 et des GET. Les agrégats nginx recoupent les volumes et statuts. Les fichiers bruts `quota.log` et `journeys.json` ne figurent pas dans les pièces remises pour relecture. Aucune attribution indépendante des lignes nginx aux identifiants.
- 2026-12-28 — À la proposition de bloquer le second envoi du même brouillon pendant le premier, tout en permettant de réessayer après refus et de créer volontairement deux sections homonymes, le propriétaire a répondu « Oui, protéger uniquement le brouillon en cours ». Extension de `touches` à [E-129](E-129-section-draft-submit.md) pour confier cette correction à un autre auteur, sur une branche et une PR distinctes après fusion du diagnostic. Aucun changement de comportement dans E-128.
- 2026-12-28 — Avance rapide vers `96d34a5a305227885696d02569d222f19cb0bedf`. [E-127](E-127-location-button-accessible-name.md) modifie sa fiche, la ligne publique `BottleGroupRow.tsx`, ses traductions française et anglaise et `MenuPublicPage.test.tsx`. Aucun changement de l’éditeur, de la file ou de l’API étudiés. La conclusion reste valable pour les versions mesurées. Aucun nouvel essai applicatif sur cette base pendant la phase de documentation du 28 décembre 2026. Diagnostic en relecture.
- 2026-12-28 — Intégration de `3471f631bf289aa3775f41d385bffa090c16d403` dans `cade2a5523a00fa8d3baedd300827d6611f57287`. [C-113](C-113-write-lock-waits.md) conserve les réponses propres à la création de section (201 et 400). Le 503 commun peut désormais signaler une écriture refusée sous verrou SQLite externe, sans renvoi automatique. Aucun refus réel de création dans les dix mesures Chromium antérieures sur `c9e25feb`. Le 409 injecté reste un contrôle du client. Les nouvelles fiches C-121 et E-130 portent sur la restauration et l’affichage public.
- 2026-12-28 — Ciblé documentaire réussi sur `cade2a55`, 11 commandes et 545 tests, sans chemin hors périmètre. Ce contrôle partiel exclut les paquets applicatifs, l’outillage qualité, les constructions multiplateformes, Smoke et Playwright. [PR 472](https://github.com/Lulu300/carta-cocktail/pull/472) ouverte vers `develop`. Clôture du diagnostic seul. La vérification complète du commit final et la CI sont à consigner dans la PR, séparément des mesures historiques. E-129 reste à faire après fusion.
