---
id: E-140
title: "Préserver le nom et les octets des fichiers multipart dans les tests frontend"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: []
touches: [frontend/src/test/setup.ts, frontend/src/test/msw/utils.ts, frontend/src/test/msw/utils.test.ts, frontend/src/components/import/ImportBottlesWizard.test.tsx, frontend/src/pages/admin/SettingsPage.test.tsx]
sources: []
branch: chore/E-140-multipart-file-content
pr: 512
---

## Contexte

Les journaux de [E-13](E-13-frontend-tests-msw.md) et [E-112](E-112-bottle-import-recovery.md) signalent la perte du contenu des fichiers jsdom. Dans [D-87](D-87-frontend-msw.md), les 369 tests de neuf fichiers passent avec jsdom 31.0.1 et MSW 3.0.8 ou 3.0.13. Le témoin ZIP vérifie le champ et le type. Le test CSV vérifie aussi l’objet ajouté au formulaire.

## Problème constaté

Sur `841ee28d`, sous Node 26.15.0 et Vitest 5.1.2, le fichier ajouté à FormData contient les bons octets. Vitest reconstruit un Blob Node sans nom et l’ajoute au FormData natif sans troisième argument à `append`. Le nom par défaut devient `blob` avec les deux constructeurs File. À Blob identique, File de Node conserve les octets et seul File de jsdom les remplace par les 13 octets de `[object Blob]`. Un témoin Node sans MSW distingue ces deux effets. Rétablir les octets seuls laisserait le nom incorrect.

La perte survient avant l’entrée dans le gestionnaire MSW. Pour le ZIP, le CSV et l’image, la sonde de D-87 donne trois contrôles positifs au formulaire et six comparaisons négatives dans Request puis MSW, hors des 369 tests suivis. Champ et type MIME restent corrects.

## Ce qu'il faut faire

1. Reproduire la perte dans Request puis dans MSW avec les vrais services. Capturer les octets d’une copie de la requête avant tout décodage. Préserver le contrat de `captureRequest` (texte multipart, JSON et passage au gestionnaire suivant) et comparer les octets après la réponse normale.
2. Corriger le harnais avec le verrou de référence. Préserver la sélection utilisateur, les services, le traitement JSON et la réinitialisation de MSW. Vérifier si le complément conditionnel de `Blob.stream` reste nécessaire.
3. Adapter les commentaires et les tests pour distinguer la sélection du fichier de sa transmission.

## Critères d'acceptation

- [x] Pour `backup`, `file` et `image`, nom original, champ, type et octets reçus correspondent au fichier choisi. Le ZIP témoin donne `7a6970`. La marque `efbbbf` du CSV, le zéro et les valeurs non UTF-8 d’une image restent intacts.
- [x] Le contrôle échoue si le contenu devient `[object Blob]`, si la marque est retirée ou si deux fichiers homonymes de contenus différents sont confondus.
- [x] La capture laisse fonctionner les gestionnaires suivants. Les tests JSON, refus, erreurs réseau, réponses différées et réinitialisations passent sans assouplir les assertions, les délais ou le traitement des avertissements.
- [x] Les neuf fichiers de [D-88](D-88-jsdom-vitest-multipart.md) passent. Le code produit et les parcours navigateur restent inchangés.

## Tests à ajouter ou adapter

Dans les tests MSW, couvrir les trois champs avec des fichiers indépendants et comparer les octets exacts sur le chemin du vrai service. Conserver le contrôle de l’objet ajouté au formulaire dans l’assistant de bouteilles et vérifier également le contenu après transmission.

## Points d'attention

Une lecture de texte peut transformer les données binaires. Ne pas reconstruire le contenu reçu à partir du fichier source, simuler les services ou dépendre de l’organisation interne de jsdom. Ce défaut du harnais ne permet aucune conclusion sur les navigateurs réels. D-88 suit séparément une exception avant construction de la requête.

## Journal

- 2026-12-29 — Perte reproduite dès la référence de D-87 avec jsdom 31.0.1. La comparaison des octets reste distincte des assertions suivies.
- 2026-12-31 — Sur `c9d1b0e3`, quatre contrôles échouent et 81 tests passent dans les deux fichiers modifiés. Le formulaire de l’assistant contient le CSV choisi. MSW reçoit le nom `blob` et les 13 octets de `[object Blob]` pour les cinq envois. Le témoin privé de construction directe de Request reproduit la perte avant MSW.
- 2026-12-31 — Sur `c371638c`, le harnais convertit les fichiers du formulaire DOM à l’appel de fetch. Les neuf fichiers de D-88 passent (374 tests, un worker, Node 26.15.0, Vitest 5.1.2, jsdom 31.0.1 et MSW 3.0.13), ainsi que le typage et le lint frontend. Sans complément de `Blob.stream`, le ZIP garde `7a6970`, le CSV sa marque `efbbbf` et chaque image homonyme ses octets. Une sonde privée relit les quatre clones et les corps des répondants et vérifie les réponses lors d’arrivées inversées.
- 2026-12-31 — Limite du harnais : les quatre Request construites directement à partir des formulaires DOM, hors conversion par fetch, gardent le nom `blob` avec un contenu désormais vide. Aucun usage multipart direct relevé dans les sources frontend. D-88 et le comportement des navigateurs restent hors de cet essai. Préparation locale, validation complète et relecture indépendante en attente.
- 2026-12-31 — La relecture de `d7f250b0` a relevé un commentaire de restauration qui décrivait encore la perte du nom et des octets. Ajout de `SettingsPage.test.tsx` au périmètre pour préciser que la page vérifie le champ et le type, et le test du service le nom et les octets. Aucune assertion modifiée.
- 2026-12-31 — PR #512 vers `develop` à `73fe2718`. Après fusion locale, les 23 commandes du ciblé sur `d7f250b0` propre ont réussi sans chemin hors périmètre. Les 3 497 tests frontend de 196 fichiers à deux workers comprennent les 374 tests des neuf fichiers de D-88. Les quatre contrôles de transmission passent avec les répondants MSW, y compris les deux images homonymes et la sélection du CSV dans l’assistant. Les messages jsdom de défilement, canevas et navigation restent visibles.
- 2026-12-31 — Les deux passages Smoke et les 88 exécutions Playwright ont réussi. Les quatre piles comptent 467, 207, 345 et 348 départs, dont neuf connexions, 285 réponses 304 et un départ sans réponse. Au moins 133 places libres par pile, aucun 429 réel ni départ hors fenêtre. Les cinq piles ont été libérées. Sur `4e5c272b`, les 65 tests de la page des réglages passent à un worker après correction du commentaire. Le rapport complet du commit de clôture sera consigné dans la PR. La limite de Request directe et le blocage distinct de D-88 demeurent.
