---
id: E-111
title: "Ouvrir la carte même quand le stockage du navigateur est refusé"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: done
owner: agent
depends_on: [E-108]
touches: [frontend/src/contexts/AuthContext.tsx, frontend/src/services/api.ts, frontend/src/services/http.ts, frontend/src/services/sessionToken.ts, frontend/src/queries/settings.ts, frontend/src/i18n/index.ts, frontend/src/test/setup.ts, e2e/tests/storage.public.spec.ts, e2e/tests/expired-token.spec.ts]
sources: ["14-audit.md §V3", "14-audit.md §S7", "14-audit.md §S1"]
branch: feature/E-111-guest-storage-denied
pr: 432
---

## Contexte

Le contexte de session est monté avant les pages publiques. Le client HTTP consulte aussi le jeton à chaque requête.

## Problème constaté

Dans Chromium, bloquer la lecture de `localStorage` vide la page avant tout appel à l’API. Un refus limité à l’écriture n’a pas suffi à reproduire cette panne.

## Ce qu'il faut faire

Centraliser lecture, écriture et suppression du jeton, y compris l’accès à la propriété du navigateur. Si le stockage est indisponible, garder la session en mémoire uniquement. Partager cette logique entre le contexte, les requêtes et le traitement des 401.

## Critères d'acceptation

- [x] L’accueil, une carte et une recette se chargent en invité sans stockage. Aucune requête invitée n’envoie de jeton résiduel.
- [x] Connexion, déconnexion et expiration restent cohérentes entre contexte et client. Le budget public reste respecté.

## Tests à ajouter ou adapter

Dans Playwright, provoquer une exception dès l’accès à `window.localStorage` avant le rendu, puis isoler les échecs de chaque méthode. Couvrir navigation, requêtes, 401, retrait refusé et stockage normal. Vérifier le double réellement installé dans les tests unitaires.

## Points d'attention

Ne pas journaliser de jeton ni contourner les choix du navigateur. Distinguer les moteurs essayés et les résultats en iframe d’une simple hypothèse.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V3, S7, S1).
- 2026-12-25 — Extension à `queries/settings.ts` pour comparer la session avant et après la lecture des réglages même en mémoire (E-107). Extension à `i18n/index.ts` car, sous jsdom, un refus limité à `getItem` interrompt aussi la détection de langue avant le montage de React. Le détecteur d’origine teste l’écriture et la suppression puis lit sans protection.
- 2026-12-25 — La session de secours reste dans le document courant. Si la suppression échoue, la déconnexion et le 401 tentent de vider la même clé. Une valeur vide équivaut à une absence. Si le stockage est en lecture seule, l’ancienne valeur reste masquée dans le document. Un rechargement perd cette mémoire et peut retrouver cette valeur, que l’application soumet alors à la validation habituelle. Aucun autre stockage ne prend le relais.
- 2026-12-25 — Après le ciblé de `b0325ac8`, cinq tests reproduisent le risque de retirer la session d’un autre onglet ou une valeur invérifiable. La déconnexion, le 401 et le nettoyage après renouvellement refusé comparent la valeur persistée à la session concernée avant le retrait, puis avant toute écriture vide. Si la lecture échoue ou diffère, aucun effacement et les requêtes invitées restent anonymes dans le document. Web Storage ne garantit pas l’atomicité entre comparaison et mutation. Le témoin E-107 couvre deux sessions en mémoire avec stockage inchangé et échoue avec l’ancien lecteur direct.
- 2026-12-25 — Sur `9cce7c1e` (base `6701ecc4`), 2 438 tests frontend réussis, dont 274 rejoués dans un ordre aléatoire. Le double de stockage de Vitest est commun à `window` et `globalThis`, distinct de `Storage.prototype`. Couverture mesurée séparément de 99,64 % des lignes, 96,04 % des branches, 98,64 % des fonctions et 99,18 % des instructions. Les 42 lignes modifiées mesurées sont couvertes (seuil 80 %, hors tests, initialisation des tests et i18n). Le JS initial passe de 137 806 à 138 041 octets gzip pour 140 000 autorisés. Huit scripts, 22 entrées précachées (617,51 à 618,01 Kio), polices latines incluses et administration exclue.
- 2026-12-25 — Playwright simule les refus avant le rendu, pour la propriété puis chaque méthode séparément. Accueil, carte et recette en anglais et en français, retour de la lecture, absence d’en-tête invité, connexion et réglages en mémoire, déconnexion et 401 suivis d’un rechargement. Sur deux onglets Chromium, la réponse 401 différée laisse le premier en invité et le second connecté après rechargement. Aucune conclusion sur les restrictions natives, les iframes, un appareil physique ou Safari 16.
- 2026-12-25 — Avant le ciblé, six piles isolées et 126 tests réussis sans 429. Pics sur 60 s de 466/600 sur le principal, 243 sur le public et 244 sur le mobile émulé. À 375 px en français, 235 sur Chromium, 237 sur Firefox et 238 sur WebKit. Chaque nouveau parcours public coûte 10 à 12 appels. Sur le principal, connexion 10, deux onglets 17, déconnexion et 401 respectivement 10 et 6 pour chaque refus isolé, 11 et 7 en lecture seule. Le ciblé sur le même commit propre réussit les 23 commandes, dont Smoke et 69 tests Playwright, avec des pics de 467, 239 et 243, sans 429. Il reste au pire 133 appels sur 600 et 120 en anticipant les 13 appels d’E-110. Les dix piles ont été retirées. La vérification complète reste à effectuer après intégration d’E-110.
- 2026-12-25 — Sur `dd291014`, six témoins reproduisent la perte de persistance après une déconnexion dans un autre onglet. Dans `a1006d2e`, une clé absente ou vide, dès la première lecture ou après un refus du retrait, vaut retrait réussi sans autre mutation. Déconnexion et nouvel essai laissent la requête invitée anonyme, puis la connexion suivante est enregistrée et relue au remontage du contexte. Une valeur différente non vide ou invérifiable reste protégée.
- 2026-12-25 — Contrôle local du correctif avec Vitest et jsdom. Les 106 tests témoins passent après correction, puis 154 tests dans un autre ordre, dont E-107. Sur 2 444 tests frontend réussis, couverture de 99,65 % des lignes, 96,05 % des branches, 98,64 % des fonctions et 99,18 % des instructions. Delta de 8/8 depuis la relecture et 46/46 sur la base `6701ecc4`. JS initial de 138 056 octets gzip (+15 depuis la relecture), 22 entrées précachées (618,07 Kio). Aucun nouvel essai navigateur à cette étape.
- 2026-12-25 — Clôture après intégration de #431. Sur `d6c66dcc` (base `6817b160`), les 231 tests ciblés mélangés couvrent notamment E-107 et E-110. Huit scripts invités pour 138 057 octets gzip, contre 137 798 sur #431 et 140 000 autorisés. Précache de 22 entrées (618,07 Kio). Le service de session compte 60 lignes et atteint une complexité de 7. Aucun changement de contrat, de migration ou d’action à prévoir à la mise à niveau.
- 2026-12-25 — Sur piles isolées Chromium, 34, 18 et 18 tests réussis, avec des pics de 482, 244 et 244 sur 600. Une sonde temporaire à 375 px en français passe les quatre cas de reconnexion sur deux onglets. B supprime la clé ou la laisse vide après refus simulé du retrait. A se déconnecte ou réessaie après un 500 simulé. Sans mutation supplémentaire, A consulte la carte sans en-tête d’autorisation, se reconnecte et reçoit un 200 à la validation après rechargement. Pile de la sonde, 23 tests et pic de 314. Sonde retirée avant le ciblé.
- 2026-12-25 — Ciblé réussi sur `d6c66dcc` propre, 23 commandes dont 545 tests Node, 2 468 tests frontend, Smoke avec les deux UID et 70 tests Playwright. Pics de 484, 240 et 244. Sur les essais séparés et ciblés, réserves minimales de 116, 356 et 356 en comptant les quatre appels sans réponse du premier principal et les deux du mobile ciblé. Aucun 429. Les huit piles sont retirées. Les sept fichiers hors liste sont des tests associés. Rapport complet et nouvelle relecture à consigner sur #432.
