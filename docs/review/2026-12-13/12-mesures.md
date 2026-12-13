# Mesures sur la version 1.23.0

Revue du 13 décembre 2026 sur `b6f210c`. Observations ponctuelles, à comparer avec les mesures sur le commit traité.

## Résultats sur la révision auditée

Installation à partir des fichiers de verrouillage avec Node 26.13.1. Copie Git détachée, base SQLite éphémère, pile Compose dédiée accessible uniquement en local, deux démarrages à neuf. Aucun test sur un service déployé.

| Suite | Résultat | Couverture des lignes | Branches | Fonctions | Instructions |
|---|---|---:|---:|---:|---:|
| Backend · 89 fichiers | 2 285 sur 2 285 | 99,66 % | 96,00 % | 99,49 % | 99,14 % |
| Frontend · 151 fichiers | 1 959 sur 1 959 | 99,56 % | 95,72 % | 98,42 % | 99,07 % |
| Scripts CI, plan et banc | 80 + 7 + 69 réussis | — | — | — | — |
| Playwright · 24,2 s | 18 parcours Chromium, 5 reprises sur Pixel 7 émulé et 1 préparation réussis | — | — | — | — |
| Smoke · 21 étapes par passage | Réussi sous UID 1000 puis 4321, dont la vérification du refus préalable sur les anciens droits | — | — | — | — |

- Installation, TypeScript et formatage dans les trois paquets, lint et compilation dans les deux applications, contrôle de cohérence des migrations, budget du bundle, précache PWA et compatibilité des requêtes CSS avec Safari 16 réussis. Les seuils globaux portent sur le périmètre instrumenté par Vitest. Le seuil de 80 % des lignes modifiées ne se mesure que sur un diff pertinent. Aucun changement de code à évaluer ici.
- Au premier passage backend, un double séparateur dans le chemin temporaire choisi pour l’audit a fait échouer la comparaison textuelle dans [`backend/src/routes/cocktails.test.ts:1557`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/routes/cocktails.test.ts#L1557). Le préfixe normalisé n’était pas identique à la chaîne brute. La suite intégrale passe après normalisation du chemin, sans modification du code. Pour fiabiliser le test, comparer les chemins normalisés en tenant compte des frontières entre dossiers.
- Le passage frontend émet 22 avertissements Vue, notamment sur les propriétés du composant de documentation de l’API. Les isoler par origine et suivre leur évolution. Le parcours de cette page sous la politique de sécurité de nginx réussit.
- La vérification locale ne comprend ni le banc complet entre anciennes versions avec la fixture privée, ni une nouvelle construction multiplateforme de release, ni des essais sur appareils physiques. Le test de CSS ne reproduit pas l’exécution dans Safari.

## Des tests qui distinguent le bon résultat du mauvais

**Sauvegarde.** Dans une copie temporaire de [`e2e/tests/backup.spec.ts`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/e2e/tests/backup.spec.ts), création de B après avoir exporté A, contrôle de la présence de B, restauration depuis le navigateur, reconnexion, puis vérification de A présent et B absent. Ce parcours renforcé passe sur une nouvelle pile. Il démontre la remise à l’état antérieur dans le cas nominal. Il reste à y intégrer les vérifications de photos et à conserver les tests de limites au niveau API.

**Mutation ciblée.** Deux modifications artificielles appliquées séparément à une copie de [`frontend/src/utils/servings.ts`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/utils/servings.ts), avec les 11 tests associés. Passer de `<= 3` à `< 3` fait échouer trois tests. Remplacer `>= 999` par `=== 999` laisse les onze tests verts. La suite vérifie précisément la première limite, mais ne spécifie pas le traitement des volumes mesurés dépassant 999. Tester les deux situations réelles, un ingrédient non mesuré et un stock fini permettant 1 166 doses. Une égalité seule laisse encore le cas ambigu de 999 doses réelles.

**Calcul métier.** Le test de pénurie exige aujourd’hui le texte correspondant au mauvais objectif. Un test complémentaire peut construire des exemples en quantités connues avant toute lecture de la formule applicative. La revue doit confronter la phrase affichée à l’achat qu’elle entraînerait.

## Observations dans Chromium en français

Tests complémentaires sur la pile réelle, largeur de 375 px. Les données ont été créées par l’API admin et la navigation s’est faite dans un contexte invité distinct.

| Scénario | Observation | Test de non-régression proposé |
|---|---|---|
| Filtrer « pamplemousse », ouvrir la recette puis utiliser son lien de retour | Champ vide et retour du Spritz qui était exclu | Vérifier le texte, le nombre de résultats et la position après les deux types de retour |
| Fiche à six ingrédients convertibles | Six réponses 200 de `/api/public/units` à l’ouverture, encore six à la seconde consultation | Une requête partagée à froid et réutilisée tant qu’elle reste valide, aucune pour une fiche non convertible |
| Ouvrir les conversions pour 1 ml | Le menu propose « 0 tasse » | Une valeur positive ne peut jamais devenir une dose nulle dans la liste ou à l’impression |
| Dépublier pendant la consultation d’une fiche, avancer l’horloge du navigateur de six minutes puis revenir | La requête répond 404. La liste reste visible dans la même navigation. Une recharge complète en ligne donne « Carte introuvable » | Traiter un 404 confirmé avant l’ancienne donnée et tester séparément la dernière copie réellement disponible hors ligne |
| Nom de carte avec un mot artificiel de 63 lettres | Le document atteint 701 px pour une fenêtre de 375 px. Les titres ordinaires restent à 375 px. | Ajouter un titre sans espaces dans [`e2e/tests/public-layout.spec.ts`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/e2e/tests/public-layout.spec.ts) et autoriser la coupure des mots longs |

Le cas 404 a été rejoué deux fois. Il concerne une ancienne donnée déjà reçue par le navigateur, sans nouvel accès autorisé par le serveur. Dans cet essai, après la recharge en ligne puis une autre hors ligne, l’écran affiche une erreur de chargement. La persistance hors ligne d’une carte retirée n’est donc pas démontrée par cette séquence.

## Taille des cartes et coût du chargement

**JavaScript initial public** · 137,91 kB gzip pour un plafond de 140 kB. La marge de 2,09 kB invite à charger un éventuel générateur de QR code uniquement côté administration. Le précache de 22 fichiers ne contient pas de code admin. Le bloc `ApiReference` pèse à lui seul 550,18 kB gzip dans ce build et se charge séparément. Évaluer sa première ouverture dans l’administration avant de décider de l’optimiser.

**Mesure indépendante du volume de stock étudié en Q8.** Trois cartes de recettes sans photo, avec six ingrédients et deux étapes répétitifs par recette. Un appel de chauffe puis dix lectures séquentielles par taille, via nginx sur la machine locale, corps entièrement lu. Taille gzip recalculée sur le JSON et arrondis en millisecondes. Le HTML est rendu par le navigateur.

| Recettes | JSON brut | Gzip indicatif | Médiane HTTP | Éléments DOM à 375 px |
|---:|---:|---:|---:|---:|
| 10 | 32 861 o | 1 227 o | 5 ms | 155 |
| 60 | 196 472 o | 3 892 o | 11 ms | 555 |
| 120 | 393 143 o | 7 088 o | 16 ms | 1 035 |

La répétition rend la compression particulièrement efficace. Ces chiffres ne prédisent ni le débit en salle ni la vitesse d’un téléphone. La liste publique charge les étapes et unités détaillées, puis le client recharge la recette à l’ouverture. Avant de modifier le contrat, mesurer sur des descriptions et photos variées. Comparer une projection légère et la réutilisation de la fiche en cache. Préserver la recherche, la disponibilité, les données hors ligne et la distinction invité/admin. Voir [`backend/src/routes/public.ts:125-150`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/routes/public.ts#L125-L150), [`backend/src/services/cocktail/includes.ts:50-73`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/cocktail/includes.ts#L50-L73) et [`frontend/src/queries/public.ts:50-78`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/queries/public.ts#L50-L78).

## Duplication, code mort et maintenabilité

- **jscpd 5.4.3** · Analyse séparée de chaque dossier src en TypeScript et TSX, minimum 10 lignes et 80 jetons, hors tests, déclarations, Prisma et types générés. Zéro clone exact signalé sur 105 sources backend. Un bloc de 21 lignes sur 225 sources frontend, 0,10 % selon l’outil. Voir [`frontend/src/pages/admin/CocktailsPage.tsx:142`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/pages/admin/CocktailsPage.tsx#L142) et [`frontend/src/pages/admin/IngredientsPage.tsx:212`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/pages/admin/IngredientsPage.tsx#L212). Il s’agit surtout de pagination et de structure de liste. Extraire un composant seulement si les évolutions restent communes. Ce scan ne détecte pas les règles métier équivalentes écrites différemment, comme le seuil des pénuries côté client et serveur.
- **Knip 6.55.0** · Passage exploratoire sans configuration dédiée, sur chaque paquet. Cinq fichiers côté serveur et deux côté client à examiner. Les scripts Docker, le worker, les points d’entrée de maintenance, le script du service worker et le substitut Vitest expliquent ces signaux. Les 13 exports de valeurs signalés au backend et les six au frontend sont des pistes de réduction de l’interface des modules. Par exemple, `buildAutoBottleResolutions` est appelé dans son propre fichier. Retirer éventuellement le mot-clé export, conserver la fonction. Aucun fichier mort démontré par ces alertes. Déclarer les points d’entrée et surveiller les nouveaux écarts avant tout blocage.
- **TypeScript et ESLint** · Essai des options `noUnusedLocals` et `noUnusedParameters` au backend sans diagnostic. Un essai complémentaire des règles typées `no-floating-promises` et `no-misused-promises` donne deux signaux. Examiner le traitement de l’initialisation dans [`backend/src/i18n/index.ts:32`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/i18n/index.ts#L32) et d’une déconnexion de Prisma rejetée dans [`backend/src/index.ts:43`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/index.ts#L43). Pas d’incident de démarrage ou d’arrêt observé. Le faible nombre de cas rend un déploiement ciblé réaliste.

## Sécurité et dépendances

**Une alerte de niveau faible, deux fichiers de verrouillage.** Les audits npm complets et limités à la production, complétés par la lecture de Dependabot, identifient minimatch 11.0.8 dans les dépendances d’exécution du backend via archiver et readdir-glob, ainsi que dans les outils frontend. Aucun signal pour le paquet E2E ou le frontend de production. Aucune alerte npm haute ou critique dans les trois paquets. La [fiche GitHub GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w) indique 11.0.10 comme version corrigée. La présence d’une dépendance concernée n’établit pas qu’un chemin de l’application soit exploitable.

La [PR 338](https://github.com/Lulu300/carta-cocktail/pull/338) vise le frontend sur main. Les diffs des [PR 339](https://github.com/Lulu300/carta-cocktail/pull/339) et [340](https://github.com/Lulu300/carta-cocktail/pull/340) sur develop ne contenaient pas ce passage à 11.0.10 lors de la consultation. Préparer une mise à jour ciblée des deux lockfiles selon le circuit develop, en coordonnant les PR ouvertes. Vérifier `npm ls minimatch`, les audits, un aller-retour du ZIP et le précache du service worker. Dissocier cette correction du retrait des surcharges suivi par B-22.

**Contrôles GitHub observés.** Mises à jour de sécurité Dependabot, recherche de secrets et protection au push activées. CodeQL par défaut configuré avec analyse planifiée hebdomadaire. Aucune alerte ouverte renvoyée par les API de code scanning et secret scanning au moment de la lecture. La configuration ne couvre pas toutes les erreurs fonctionnelles de droits ou de restauration. Conserver des tests de refus et d’absence d’effet de bord par rôle, en particulier lors des évolutions MCP. Les images et l’infrastructure de déploiement personnelle n’ont pas fait l’objet d’un audit spécialisé.
