---
id: E-123
title: "Fiabiliser le test du menu en cache avant la réponse tardive"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: [E-115, E-120]
touches: [e2e/tests/offline.public.spec.ts]
sources: []
branch: fix/E-123-slow-menu-fallback-test
pr: 446
---

## Contexte

Le parcours Playwright d’[E-115](E-115-slow-menu-refresh.md) vérifie que le service worker affiche la carte en cache après 3 secondes, puis la met à jour. Si la personne a changé de carte entre-temps, la réponse tardive doit rafraîchir le cache de la première sans remplacer la seconde à l’écran.

## Problème constaté

Pendant la validation ciblée de [C-105](C-105-filtered-bottle-export.md) sur `8f343919` (PR #444), le profil mobile a échoué à la seconde ouverture de la carte, ligne 173 de `offline.public.spec.ts`. La relecture de #444 a relevé dans la trace, pour cette ouverture :

| Heure | Fait |
| --- | --- |
| 20:16:33,24 | la page reçoit du cache la carte avec `SlowFresh` |
| 20:16:33,75 | l’image enregistrée montre encore le chargement |
| 20:16:33,76 | la réponse tardive arrive avec `SlowOld` |
| 20:16:34,24 | l’image suivante montre `SlowOld` |

Environ 0,52 s séparent les deux réponses et aucune image ne montre `SlowFresh`. On ne sait donc pas si ce texte a été rendu. La charge de la machine est une explication possible, non prouvée. La première ouverture et la 404 tardive reposaient sur le même délai fixe de 3,5 s. Le second passage ciblé sur le même commit et le complet sur `2b8d1be6` ont réussi. La fréquence est inconnue.

## Ce qu'il faut faire

Piloter l’arrivée de la réponse depuis le test, avec le vrai service worker. Réutiliser les mécanismes de ce parcours quand ils conviennent. Préserver la preuve du délai de secours et la chronologie de la navigation. Pas de changement de l’application.

## Critères d'acceptation

- [x] Le premier affichage en cache est constaté avant la réponse tardive, puis la nouvelle carte apparaît sans deuxième requête.
- [x] À la seconde ouverture, l’autre carte est affichée avant de libérer la réponse de la première. Le cache de la première change et la seconde reste à l’écran.
- [x] L’ordre est garanti même avec une observation volontairement retardée. Les routes et attentes sont libérées aussi en cas d’échec.
- [x] Les autres cas hors ligne, erreurs, reconnexion et réponses concurrentes restent couverts. Les profils ordinateur et mobile passent dans leurs quotas.

## Tests à ajouter ou adapter

Dans `offline.public.spec.ts`, comparer avant et après sur pile isolée avec une observation retardée au-delà de l’ancienne fenêtre, puis répéter sans cet artifice sur les deux profils. Montrer que des régressions du secours ou de la mise à jour font encore échouer le test.

## Points d'attention

- Garder le vrai délai du service worker, les contrôles du contenu et du nombre de requêtes et la lecture de version de C-76. Ne pas assouplir les assertions, augmenter les délais, ajouter de relance ou masquer l’échec.
- Respecter les règles de quota et de nettoyage. Ne pas utiliser une pile déjà en marche.

## Journal

### 2026-12-26 · Découverte pendant C-105

Fiche distincte ouverte après lecture de la trace mobile. Le fichier du test est inchangé par C-105.

### 2026-12-26 · Correction et essais locaux

- Base `1a7df2eedabfdb818df56ae7f77702ffc5e93651`, test dans `55ec67b3ff7fc057c4d0fe75153a635c0d072a33`. La chronologie ci-dessus remplace celle de l’ouverture de la fiche, qui donnait le contenu du cache pour affiché.
- **Changement**, limité à `offline.public.spec.ts`. Le test retient la réponse destinée au service worker et la libère après avoir constaté le secours. Le délai réel de 3 s, les assertions de contenu et de nombre de requêtes et la lecture de version de C-76 sont gardés. La fixture `workerRequests` ouvre ce qui reste retenu et retire les routes, même après un échec. Le parcours de réouverture utilise le même mécanisme à la place de sa copie. À la seconde ouverture, le test attend que la page ait reçu la mise à jour avant de vérifier que l’autre carte est restée à l’écran.
- **Témoins provoqués**, sur piles isolées, retirés ensuite. Les retards et les captures ne sont pas dans le test livré.
  - Ancien test avec chaque observation retardée de 4 s, ordinateur et Pixel 7 : échec à la première ouverture, à la seconde et à la 404 tardive (assertions souples pour voir les trois). Les captures montrent la réponse tardive déjà affichée.
  - Nouveau test avec le même retard, ordinateur et Pixel 7 : réussite. Des captures montrent chaque état rendu, ancienne carte, nouvelle carte, autre carte après libération et « Menu not found ».
  - Secours à 3 s retiré : échec au premier affichage, et échec du parcours de réouverture. Les réponses retenues ont été libérées et les tests suivants ont réussi.
  - Mise à jour tardive ignorée par la page : échec à l’affichage de la nouvelle carte.
  - Mise à jour appliquée à toutes les cartes : échec sur l’autre carte restée à l’écran.
  - Les trois régressions n’ont été jouées que sur `chromium-public`.
- **Essais sans artifice**, trois lancements entiers par profil, 22 tests sur 22 à chaque fois, aucun HTTP 429 (ni sur les 13 lancements de la série). Charge moyenne sur une minute de 19 à 34 aux deux derniers passages.

| Profil | Requêtes sur 600, sans réponse comprises | Libres au pire |
| --- | ---: | ---: |
| `chromium-public` | 343, 344, 344 | 257, 256, 256 |
| `mobile` | 347 (dont 1 sans réponse), 344, 349 | 253, 256, 251 |

- **Contrôles hors moteur** : format, types de `e2e/` et `support/stack.test.mjs` (12 sur 12). Aucun code de l’application modifié, donc pas de couverture à mesurer.
- **Limites** : Chromium seulement, la charge de l’échec initial (107) n’a pas été reproduite et le rendu de cet essai reste inconnu. `verify --full` n’a pas été lancé.
- Journaux, captures et inventaires avant et après conservés hors dépôt. Inventaire `carta*` vide à la fin.

### 2026-12-26 · Reprise après la relecture intermédiaire, sans moteur

- **Chemin local** : le chemin temporaire est retiré de la fiche. Le dernier commit documentaire `c281ccbd`, jamais publié, est remplacé par `12d18134`, avec une sauvegarde vérifiée hors dépôt. `pr:` sera rempli à l’ouverture de la PR.
- **Correction** dans `46ceb79cded9461b7f2845c3409abfdaab526f46` :
  - Une erreur de `route.fetch` ou `route.fulfill` termine `asked` et `release` avec sa cause et abandonne la requête du service worker. Le nettoyage la relance, même si aucune attente ne l’a reçue. La cause peut alors apparaître deux fois dans le rapport.
  - L’écoute résout à la réception du message et ne dit rien du rendu. Pour l’autre carte, le test laisse ensuite passer deux `requestAnimationFrame` avant de lire le DOM. C’est une occasion de rendre, un rendu différé plus loin échapperait. Les deux courses directes libèrent la seconde réponse dès le message.
  - Un message absent échoue au bout de 5 s en nommant le chemin, sans allonger le délai du test.
- **Essais exécutés, hors pile** : un banc hors dépôt extrait la fixture et l’écoute du fichier de test et les joue avec le vrai Playwright, un Chromium sans interface, un service worker et un serveur synthétiques sur `127.0.0.1`.
  - Avant : une erreur de `fetch` ou `fulfill` faisait déjà échouer le test avec sa cause, par le rejet non observé du gestionnaire. Le blocage de 30 s envisagé en relecture n’a pas été observé. À la lecture du code, les attentes restaient pendantes et la requête sans réponse. Un message absent épuisait le délai du test (20 s dans le banc).
  - Après, huit cas conformes : réponse libérée, erreur de `fetch` avec chacune des deux attentes et sans attente, erreur de `fulfill`, échec d’assertion pendant la retenue, message reçu, message absent nommé à 5 s.
  - Sans la relance au nettoyage, une erreur que rien n’attend passe en silence.
  - Format, types de `e2e/` et `support/stack.test.mjs` (12 sur 12).
- **Non essayé** : aucun lancement sur pile depuis `55ec67b3`. Les résultats sur pile ci-dessus ne couvrent pas le code corrigé, d’où les critères décochés.
- **Plan des témoins**, revu après la relecture du delta : 12 lancements au lieu de toutes les mutations sur les deux profils. Ce qui dépend du rendu (passage normal, observation retardée, mauvaise carte une image plus tard) est joué sur ordinateur et mobile. Les autres mutations le sont sur `chromium-public` seulement : même moteur et même service worker, et les erreurs de `fetch` et `fulfill` relèvent du test, pas de la page. Un témoin de l’ordre des réponses à la réouverture est ajouté.
- **Contrôle des témoins** : un code de sortie 1 ne prouve rien. Chaque lancement doit montrer une pile prête, ses propres résultats, les parcours exacts, la cause attendue, le quota et le nettoyage. Ce contrôle et le script restent hors dépôt, avec des essais hors pile de leurs refus et de la restauration.
- **Non traité** : les attentes fixes de 200 et 250 ms avant des contrôles négatifs, et les doublons, existaient avant cette tâche. L’ordre garanti ne couvre pas ces attentes : sur une machine très chargée, le contrôle peut passer avant le traitement du service worker.

### 2026-12-26 · Intégration et témoins sur pile

- `develop` `69c3ee69d6861eeeb2a3373abb6387b95ea34966` est intégré par merge, sans réécriture, dans `8c8e0b66f4764c5ea08324e8a404448a40ff213d`. Les specs publiques, la configuration Playwright et les lockfiles n’ont pas changé, `e2e/support` reçoit seulement les ajouts de C-105. La lecture de version de C-76 et les parcours de reconnexion d’E-120 sont identiques à ceux de `develop`.
- **Échec de #444** : la page avait reçu la réponse du cache avec `SlowFresh`, mais rien ne montre qu’elle l’a rendue avant la réponse tardive. Le test ne dépend plus de ce délai.
- **12 témoins** sur `8c8e0b66`, tous conformes au premier lancement, sans relance. Ils couvrent le code corrigé, contrairement aux essais sur pile précédents.
  - Passages normaux, ordinateur et mobile : 22 sur 22.
  - Observation retardée de 4 s, ordinateur et mobile : réussite. Les captures montrent l’ancienne carte, la nouvelle, la seconde ouverture, l’autre carte après libération, la 404 tardive et « Menu not found ».
  - Mauvaise carte rendue une image plus tard, ordinateur et mobile : échec sur l’autre carte, remplacée à l’écran par la première.
- **Sur `chromium-public` seulement**, chaque mutation isolée puis retirée :
  - secours retiré : échec au premier affichage et à la réouverture, les 20 autres tests réussissent ;
  - mise à jour ignorée : la nouvelle carte n’apparaît pas ;
  - mise à jour appliquée à toutes les cartes : échec sur l’autre carte ;
  - ancienne mise à jour préférée au 404 direct : l’ancienne carte reste affichée au lieu de « Menu not found » ;
  - erreur de `fetch` : échec sur le délai de secours (57 ms au lieu d’au moins 2 800), puis la cause `ECONNREFUSED` au nettoyage ;
  - erreur de `fulfill` : échec avec la cause `ENOENT`, rapportée par `release` et au nettoyage.
- **Quotas** : au pire 255 requêtes libres sur 600 par lancement, sans réponse comprises, aucun HTTP 429. Inventaire `carta*` vide avant et après chaque lancement, arbre propre après chaque mutation, aucun `test.only` restant.
- **Limites** : Chromium seulement, et la charge de l’échec initial n’a pas été reproduite. L’abandon de la requête après une erreur de `fulfill` n’est vérifié que sur le banc hors pile : le service worker reçoit son statut 599 avant la fin du test, alors que sans l’abandon la requête reste ouverte jusqu’au nettoyage. Le témoin sur pile ne lit pas ce statut. Un rendu différé au-delà des deux images d’attente échapperait au test. Les attentes fixes de 200 et 250 ms restent hors de l’ordre garanti.
- Le résultat de `verify --full` sur le commit final est reporté dans la PR.
