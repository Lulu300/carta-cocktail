---
id: E-138
title: "Écarter les clés de cache administratives du chargement public initial"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: []
touches: [frontend/src/queries/keys.ts, frontend/src/queries/public.ts, frontend/src/queries/keys.test.ts, frontend/src/queries/publicKeys.ts, frontend/src/pwa/menuRefresh.ts, frontend/src/queries/availability.ts, frontend/src/i18n/bundles.test.ts]
sources: []
branch: fix/E-138-public-query-keys
pr: "#488"
---

## Contexte

La validation locale complète de la PR #487 (E-90, `e95eb2a2`) s’arrête au contrôle du poids public. Le site des invités doit charger au plus 140 000 octets de JavaScript gzip au démarrage.

## Problème constaté

Deux builds sur le même arbre frontend (`a357e26d` puis `e95eb2a2`) donnent 139 981 et 140 003 octets. Les cinq scripts préchargés ont les mêmes empreintes. Le fichier d’entrée change à taille brute égale. Ses 64 références à 48 noms de ressources modifiés expliquent les 22 octets gzip d’écart. L’origine des changements de noms reste indéterminée. La base `31359821` ne laissait elle-même que huit octets de marge lors de la comparaison.

Les lectures publiques et le rafraîchissement hors ligne utilisent le même objet de clés que les écrans d’administration. Vérifier dans le build si cette organisation embarque les clés privées et isoler la partie utile aux invités.

## Ce qu'il faut faire

Définir une seule fois les clés publiques et conserver le contrat de `qk` pour les autres consommateurs. Donner aux lectures publiques et au service de rafraîchissement accès aux seules clés nécessaires, sans nouvelle requête ni changement des règles du cache. Contrôler le contenu des ressources effectivement chargées.

## Critères d'acceptation

- [x] Le chargement initial exclut les définitions de clés réservées à l’administration. Une comparaison avant et après sur la même base établit le gain gzip et la marge sous 140 000 octets avec le contrôle habituel.
- [x] Les clés publiques et les entrées administratives existantes gardent leurs valeurs, notamment les variantes invité et administrateur des cartes et cocktails. Les rafraîchissements du service worker ne ciblent toujours que les données invitées.
- [x] Le précache, les parcours publics et les invalidations administratives restent conformes.

## Tests à ajouter ou adapter

Vérifier la correspondance des clés et les variantes des lecteurs. Contrôler les tests de rafraîchissement et de lecture publique, les parcours isolés et le budget sur les builds de production.

## Points d'attention

Conserver la limite, le calcul gzip, les noms de ressources avec empreinte et les vérifications du précache. Préserver les données hors ligne existantes. Ne pas modifier le rendu ni le comportement des pages pour gagner de la place.

## Journal

- 2026-12-29 — Sur la base `31359821`, les positions du JavaScript préchargé dans `keys-DgKRVm7o.js` renvoient notamment aux définitions de `menuExclusions`, `upgradeNotice`, `openApiDocument` et `apiTokens` dans `queries/keys.ts`.
- 2026-12-29 — Extension à `frontend/src/queries/publicKeys.ts` et à l’import de `frontend/src/pwa/menuRefresh.ts`. Un essai isolé avec Rolldown montre que deux objets dans le même module restent groupés, y compris si les lecteurs passent par un réexport du module complet. Les lectures publiques et le rafraîchissement invité importent donc directement les quatre clés et le routage réunis dans le module public. `keys.ts` conserve ses exports et `qk` reprend les mêmes tableaux et fonctions.
- 2026-12-29 — Le premier essai `659effed` dépasse le plafond de 23 octets (140 023 octets gzip). Le module complet reste préchargé par `queries/availability.ts`. La carte publique monte cette requête même pour un invité, avec la lecture du stock désactivée. Extension à `frontend/src/queries/availability.ts` pour importer sa clé séparément des quatre clés publiques, sans changer l’activation de la requête ni les cibles du service worker.
- 2026-12-29 — Avec Node 26.15.0, `npm run build -- --sourcemap hidden` puis `node ../.github/scripts/bundle-budget.mjs dist 140` dans `frontend` passent sur la base et sur `224529ab`. Six scripts initiaux, 139 991 puis 139 869 octets gzip, soit 122 octets gagnés et 131 octets de marge sur cette mesure. Le précache conserve 20 fichiers dont les polices latines. Les cartes de sources et le code émis situent désormais les définitions administratives dans `keys-vTtH-SlV.js`, hors chargement initial et précache. Les noms de routes et de ressources différées restent visibles dans l’entrée. Le diagnostic indépendant de la PR #487 reproduit les 22 octets gzip d’écart en remplaçant seulement 64 références à 48 noms de ressources, sans déterminer l’origine de ces noms. Le poids évitable des clés administratives est indépendant de cette variation.
- 2026-12-29 — Formatage, lint, typage et 518 tests ciblés réussis dans 25 fichiers, dont les lectures publiques, la PWA, les invalidations administratives et les pages publiques. Reprise sur créneau autorisé pour les validations réelles sur piles isolées, la publication, la CI et la relecture indépendante.
- 2026-12-29 — Validation ciblée réelle sur `1da2df33` contre `31359821`, 23 commandes réussies, 3 198 tests frontend, Smoke avec les deux UID et 32, 10, 22 et 22 tests Playwright réussis. Les quatre piles ont enregistré respectivement 450, 186, 347 et 346 départs, dont une requête sans réponse sur Chromium public, aucun hors fenêtre et aucun 429. Au moins 150 requêtes libres sur 600 par pile.
- 2026-12-29 — Après le ciblé, extension à `frontend/src/i18n/bundles.test.ts` dans `d872c8a6` pour imposer la présence de `publicKeys.ts` et exclure `keys.ts` du parcours existant des imports statiques, même sous le plafond. Les 34 tests du fichier passent avec un worker, puis le formatage du paquet. PR #488 ouverte vers `develop`. La validation complète et la relecture porteront sur la tête finale.
