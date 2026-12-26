---
id: E-123
title: "Fiabiliser le test du menu en cache avant la réponse tardive"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: review
owner: agent
depends_on: [E-115, E-120]
touches: [e2e/tests/offline.public.spec.ts]
sources: []
branch: fix/E-123-slow-menu-fallback-test
pr:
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

- [ ] Le premier affichage en cache est constaté avant la réponse tardive, puis la nouvelle carte apparaît sans deuxième requête.
- [ ] À la seconde ouverture, l’autre carte est affichée avant de libérer la réponse de la première. Le cache de la première change et la seconde reste à l’écran.
- [ ] L’ordre est garanti même avec une observation volontairement retardée. Les routes et attentes sont libérées aussi en cas d’échec.
- [ ] Les autres cas hors ligne, erreurs, reconnexion et réponses concurrentes restent couverts. Les profils ordinateur et mobile passent dans leurs quotas.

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
- **À exécuter au prochain créneau**, sur `chromium-public` et `mobile`. Les scripts sont prêts hors dépôt. Leur syntaxe, leur application et les types de `e2e/` sont vérifiés, pas les types du frontend muté.
  - Trois lancements sans artifice, puis l’observation retardée de 4 s.
  - Secours retiré, mise à jour ignorée, mise à jour appliquée à toutes les cartes.
  - Mauvaise carte rendue avec retard : la même mise à jour une image plus tard. Échec attendu sur l’autre carte.
  - Erreur de `fetch` : échec attendu sur le délai de secours, car la requête abandonnée fait servir le cache aussitôt, puis la cause au nettoyage.
  - Erreur de `fulfill` : échec attendu de `release` avec sa cause.
  - Ensuite, intégration de `develop`, `verify --full` et PR.
- **Non traité** : les attentes fixes de 200 et 250 ms avant des contrôles négatifs, et les doublons, existaient avant cette tâche. L’ordre garanti ne couvre pas ces attentes : sur une machine très chargée, le contrôle peut passer avant le traitement du service worker.
