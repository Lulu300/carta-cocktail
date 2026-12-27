---
id: D-74
title: "Mesurer les contrôles sur vingt PR pour éclairer D-63"
phase: D
lane: docs
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: [D-60, D-62]
touches: [docs/review/2026-12-24/15-observation.md]
sources: ["14-audit.md §Observation", "14-audit.md §Accords"]
branch: docs/D-74-observe-twenty-prs
pr: "#440"
---

## Contexte

Le propriétaire demande vingt observations avant des décisions séparées. La collecte est autonome et en lecture seule.

## Problème constaté

Les historiques de runs mêlent plusieurs révisions d’une même PR et des déclencheurs différents. Ils ne constituent pas les vingt PR demandées.

## Ce qu'il faut faire

Prendre pour borne la fusion de la PR qui introduit cette fiche sur `develop`. Consigner sa date et son SHA au Journal. Relever les vingt PR ouvertes ensuite dans l’ordre de création, sans choisir selon le résultat. Relever pour chacune cible, numéro, dernier SHA, noms et déclencheurs, durées et conclusions de Chromium, dépendances arm64 et CodeQL. Remplacer les observations périmées et conserver les absences explicites.

## Critères d'acceptation

- [x] Le relevé couvre vingt PR distinctes au dernier SHA, avec liens publics vérifiables, bornes, effectifs et méthode. Les relances ne gonflent pas l’échantillon.
- [x] Le bilan sépare absence, annulation, infrastructure, défaut avéré, intermittence et cause indéterminée. Il précise médiane et 95e centile par contrôle avec dénominateurs.
- [x] Trois conclusions indépendantes décrivent la disponibilité par branche et les limites pour D-63, sans modifier aucune règle.

## Tests à ajouter ou adapter

Recouper les SHA et résultats visibles sur les PR avec les runs. Vérifier le calcul sur un petit exemple avec relance, annulation, contrôle absent et nouvelle tête après avis.

## Points d'attention

Commencer par le protocole. Si moins de vingt PR sont disponibles, consigner le décompte et la condition de reprise sans conclure ni attendre en boucle. Ne publier aucun journal brut. Ne pas confondre dépendances sous émulation et images natives de D-78.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (Observation, Accords).
- 2026-12-25 — Borne exclusive vérifiée sur [#417](https://github.com/Lulu300/carta-cocktail/pull/417), fusionnée dans `develop` à `2026-12-25T13:53:02Z` au SHA `55d4f3d73f4bb66e69557e510699e8e4f29bf5ab`.
- 2026-12-25 — [Protocole et premier relevé](../../review/2026-12-24/15-observation.md). Essai synthétique hors dépôt avant la collecte. À 14:20:43 UTC, 3 PR sur 20 (#418 à #420). Résultats recoupés sur les dernières têtes, anciennes révisions exclues et absences de CodeQL consignées.
- 2026-12-25 — À 15:08:16 UTC, [relevé actualisé](../../review/2026-12-24/15-observation.md) de 5 PR sur 20. #418 à #420 fusionnées, têtes de #419 et #420 remplacées. #421 et #422 ouvertes, têtes provisoires. Les contrôles ont été recoupés sur les cinq SHA. Les annulations sur les anciennes révisions restent hors décompte.
- 2026-12-25 — À 15:36:09 UTC, [relevé actualisé](../../review/2026-12-24/15-observation.md) de 6 PR sur 20. #418 à #421 fusionnées, nouvelle tête retenue pour #421 (`1fa68d77` → `6bd71179`). #422 et #423 ouvertes, têtes provisoires. Les contrôles ont été recoupés sur les six SHA. Sur la première révision de #423, Chromium a été annulé et les dépendances arm64 ont réussi. Ces deux résultats restent hors décompte.
- 2026-12-25 — À 15:48:50 UTC, [relevé actualisé](../../review/2026-12-24/15-observation.md) de 7 PR sur 20. Contrôles recoupés sur les sept têtes, dont la nouvelle tête de #422 (`9ce7480e` → `5836518e`). #418 à #421 fusionnées, #422 à #424 ouvertes avec têtes provisoires. Sur #424, le job Chromium de la première tête a été annulé et celui de la dernière tête est en cours.
- 2026-12-25 — À 16:26:47 UTC, [relevé actualisé](../../review/2026-12-24/15-observation.md) de 8 PR sur 20. Contrôles recoupés sur les huit têtes. #418 à #423 fusionnées, #424 et #425 provisoires. Les nouvelles têtes de #423 et #424 remplacent les précédentes. Sur #425, les parcours Chromium se répartissent sur trois profils au lieu de deux, toujours dans un seul job. Les anciennes révisions restent hors décompte.
- 2026-12-25 — À 16:55:11 UTC, [relevé actualisé](../../review/2026-12-24/15-observation.md) de 9 PR sur 20. Contrôles recoupés sur les neuf têtes. #418 à #424 fusionnées, #425 et #426 provisoires. La nouvelle tête de #425 (`872d55f4`) conserve trois profils, #426 (`45b362cd`) en utilise deux. Les 255 s retenues sur #425 incluent les 194 s du lanceur. Seule la durée du job entier entre dans les mesures.
- 2026-12-25 — À 17:07:54 UTC, [relevé actualisé](../../review/2026-12-24/15-observation.md) de 10 PR sur 20. Contrôles recoupés sur les dix têtes. #418 à #424 fusionnées, #425 à #427 provisoires. Sur #427 (`cd474ddf`), les dépendances arm64 ont réussi en 24 s et Chromium est en cours. Les deux annulations de la tête précédente restent hors décompte. #425 utilise trois profils, #426 et #427 deux. La durée du job entier inclut celle du lanceur.
- 2026-12-25 — À 18:21:13 UTC, [relevé actualisé](../../review/2026-12-24/15-observation.md) de 11 PR sur 20. Contrôles recoupés sur les onze têtes. #418 à #427 fusionnées, #428 provisoire (`493f7fd2`). Les nouvelles têtes de #426 et #427 utilisent les trois profils de #425, comme #428. Seul le job entier est retenu, lanceur compris. Les 28 s du contrôle arm64 de #428 mesurent les dépendances sous QEMU. L’essai natif de D-78 reste hors décompte.
- 2026-12-25 — À 18:52:58 UTC, [relevé actualisé](../../review/2026-12-24/15-observation.md) de 13 PR sur 20. #418 à #427 fusionnées, #428 à #430 provisoires. #429 ajoute sept parcours au profil principal (50 parcours au total). #430 conserve les 43 parcours de #425 sur trois profils et son job Chromium est en cours. Seule la durée du job entier est retenue, lanceur compris. Les contrôles arm64 portent sur les dépendances sous QEMU.
- 2026-12-25 — À 19:45:35 UTC, [relevé actualisé](../../review/2026-12-24/15-observation.md) de 14 PR sur 20. #418 à #429 fusionnées, #430 et #431 provisoires. La tête fusionnée de #428 reprend les sept ajouts de #429 (50 parcours). #430 conserve 43 parcours et Chromium a réussi en 214 s, dont 153 s pour le lanceur. #431 prévoit 51 parcours sur les trois profils, avec un ajout au profil principal. Chromium y a réussi en 262 s, dont 207 s pour le lanceur. Le contrôle arm64 sous QEMU reste distinct de l’essai natif.
- 2026-12-25 — À 20:51:30 UTC, [relevé actualisé](../../review/2026-12-24/15-observation.md) de 16 PR sur 20. #418 à #430 fusionnées, #431 à #433 provisoires. #430 et #433 reprennent les 50 parcours de #429. #431 en prévoit 51 et #432 en prévoit 66 sur la tête publiée `dd291014`, hors connexions. Les deux jobs ont été annulés sur les premières têtes de #432 et #433. Sur #432, Chromium a réussi en 243 s, dont 196 s de lanceur. Seul le job entier est retenu. Sur #433, Chromium a réussi en 230 s, dont 183 s de lanceur. Le contrôle des dépendances arm64 sous QEMU reste distinct de l’essai natif. Aucun résultat CodeQL visible sur ces têtes.
- 2026-12-25 — À 22:46:19 UTC, [relevé actualisé](../../review/2026-12-24/15-observation.md) de 18 PR sur 20. #418 à #434 fusionnées, #435 provisoire (`bd26ae32`). Les nouvelles têtes de #432 et #433 et celle de #434 prévoient 67 parcours hors connexions. Les deux tests publics ajoutés sur #435 portent ce nombre à 71 sur les trois profils. Sur #434, le job Chromium de référence a duré 279 s, dont 221 s de lanceur. Sur #435, Chromium a réussi en 279 s, dont 236 s de lanceur, et les dépendances arm64 sous QEMU en 24 s. L’essai natif reste hors décompte. Aucun résultat CodeQL visible sur ces têtes.
- 2026-12-25 — Attente technique de 2 PR supplémentaires. Dès la prochaine ouverture, reprendre depuis la borne, revérifier les têtes et les profils, puis remplacer les résultats périmés ou provisoires. Aucun bilan avant vingt PR distinctes. La collecte reste autonome.
- 2026-12-26 — Condition de reprise remplie, reprise par un nouvel auteur sur la même branche. Vingt PR distinctes ouvertes après la borne, [#418](https://github.com/Lulu300/carta-cocktail/pull/418) à [#437](https://github.com/Lulu300/carta-cocktail/pull/437), sans trou dans l’ordre de création et sans choix selon le résultat. #437 ouverte le 26 à 13:14:20 UTC. Statut repassé à `in-progress`.
- 2026-12-26 — [Vingt observations et bilan provisoire](../../review/2026-12-24/15-observation.md), relevé à 13:22:10 UTC, têtes relues à 13:29:52 UTC. Sur `develop`, Chromium et dépendances arm64 réussissent sur 20 têtes sur 20 (médianes 229 s et 23,5 s, 95es centiles 327 s et 28 s). CodeQL est absent sur les 20. `main` non observée. Essai synthétique rejoué avec Node 26 avant le calcul. Points d’attention vérifiés : protocole suivi, aucun journal brut publié, QEMU distinct de l’essai natif de D-78.
- 2026-12-26 — Reste à faire : dernière actualisation après la fusion de #435, #436 et #437, dont les têtes sont provisoires, puis critères, statut `done` et vérification complète. Aucune décision de D-63, aucune protection modifiée.
- 2026-12-26 — À 15:03:46 UTC, [relevé actualisé](../../review/2026-12-24/15-observation.md). #418 à #435 fusionnées, #435 à la tête `f7ae12b2` (73 parcours). #436 (`28b0450f`, 74 parcours sur quatre profils) et #437 (`55eb0ee1`) provisoires. Chromium 19 succès et 1 échec sur 20 (médiane 229 s, 95e centile 333 s), dépendances arm64 20 succès sur 20 (23,5 s, 30 s), CodeQL absent sur 20.
- 2026-12-26 — [Échec Chromium sur #436](https://github.com/Lulu300/carta-cocktail/actions/runs/51962156762/job/160657630820), profil `mobile`, reconnexion après coupure. La trace publiée sur la PR montre une carte redemandée avant que le service worker soit revenu en ligne. Cause à confirmer (étude confiée à E-120), fréquence inconnue, classé en cause indéterminée. L’échec restera documenté après le remplacement de la tête, hors échantillon.
- 2026-12-26 — Reste à faire : actualisation après la fusion de #436 et #437, puis critères, statut `done` et vérification complète.
- 2026-12-26 — Les vingt PR sont fusionnées. `develop` (`61505cffb758af817d5b040098c9b269ecd5ed11`) intégré par fusion. [Relevé final](../../review/2026-12-24/15-observation.md) à 17:29:04 UTC, limité à #418 à #437. Têtes finales de #436 (`00e561dd`) et #437 (`1c228818`), 76 parcours chacune. Chromium 20 succès sur 20 (médiane 230,5 s, 95e centile 333 s), dépendances arm64 20 sur 20 (23 s, 30 s), CodeQL absent sur 20, `main` non observée.
- 2026-12-26 — L’échec Chromium de `28b0450f` reste dans l’historique, hors échantillon. [E-120](E-120-reconnect-fallback.md) (#439) a reproduit et corrigé la cause, il est classé en défaut avéré.
- 2026-12-26 — PR [#440](https://github.com/Lulu300/carta-cocktail/pull/440) ouverte vers `develop`. La vérification ciblée passe sur `ca3af6c7eb3aa0610ded7b74ac01309b13297788` (11 commandes, 534 tests Node, ni build Docker ni pile). La vérification complète sur la tête finale attend que le moteur partagé soit libre, puis viennent la relecture indépendante et la fusion par le coordinateur.
- 2026-12-26 — [Relecture intermédiaire](https://github.com/Lulu300/carta-cocktail/pull/440#issuecomment-8099389567) de `8409eb227bf2e949af4a832a3e248c5e935c4721` : approuvée à titre intermédiaire, trois remarques mineures. Le coordinateur a fixé les deux liens de la description sur ce SHA. Les deux autres remarques sont traitées : le relevé sépare les cinq contrôles exigés sur `develop` de la surveillance de Chromium et d’arm64, et perd ses répétitions. Observations et calculs inchangés. Fiche en `review`.
- 2026-12-26 — Reste à faire, au signal du coordinateur après C-109 : intégrer la base, clore la fiche, pousser, vérifier en complet et faire relire. Les liens de la description devront alors viser la nouvelle tête et l’avis intermédiaire être marqué caduc.
- 2026-12-26 — Signal de validation finale après C-109. `develop` (`8897327e5d2b649af4ece06a15dca0533630068b`) intégré par fusion, relevé et fiche inchangés par cette fusion. Chiffres, liens, plan et guides recontrôlés, vérification ciblée verte sur `851b3755b5ff2a911c10781318d0f5cb1cf17cc6` (11 commandes, 534 tests Node). L’avis intermédiaire sur `8409eb22` est caduc. La vérification complète de la tête finale, la CI et la relecture finale sont consignées sur [#440](https://github.com/Lulu300/carta-cocktail/pull/440) pour ne pas créer une nouvelle tête.
