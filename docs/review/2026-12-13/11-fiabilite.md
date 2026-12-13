# Fiabilité des données et des sauvegardes

Revue du 13 décembre 2026 sur `b6f210c` (v1.23.0). La numérotation Q1 à Q8 sert de référence aux fiches. Le calendrier du plan commence par la modernisation du workflow.

## Comment les résultats ont été obtenus

- Lecture des routes, services, schémas Zod et Prisma, tests associés, décisions documentées et code des éditeurs concernés.
- Essais ciblés avec Node 26.13.1, Supertest et l’application Express du dépôt. Chaque exécution a utilisé une base SQLite temporaire construite avec les migrations SQL du dépôt dans l’ordre, une liste de migrations terminées simulée pour le contrôle de version, un administrateur fictif et un dossier de photos jetable. Aucune donnée utilisateur utilisée. Répertoires d’essai supprimés. Les numéros de ligne désignent le commit indiqué ci-dessus.
- Les codes HTTP et mesures rapportés proviennent de ces essais. Les courses possibles entre opérations sont signalées séparément. Pas de test de charge en production ni de simulation d’attaque. Une revue défensive et les tests existants ne garantissent pas l’absence de faille.

## 1. La sauvegarde et la restauration

### Q1 · Haute · L’application peut refuser son propre ZIP

**Reproduit.** Dans un dossier de test contenant 5 000 petits JPEG valides, le téléchargement réussit en HTTP 200. Le ZIP de 1 384 443 octets contient 5 002 entrées avec les métadonnées et la base. Son réimport immédiat renvoie 400 et indique à tort que le fichier ne vient pas de Carta Cocktail.

L’export inclut tout le dossier hors sous-dossiers de restauration. L’import limite le ZIP à 200 Mio, son contenu extrait à 500 Mio et le nombre total d’entrées à 5 000. Chaque nouvelle photo produit quatre fichiers. **1 250 photos suffisent donc à dépasser le plafond**, même avec des fichiers minuscules. Le premier plafond atteint dépendra de la taille des images. Le guide d’exploitation signale la limite du fichier reçu mais omet les deux autres.

**Action proposée.** Conserver les protections de l’import décidées en C-05. N’archiver que les photos principales nécessaires, en protégeant les anciennes photos originales. Les copies dérivées sont déjà régénérables. Vérifier les trois plafonds avant de présenter l’export comme restaurable dans l’interface. En cas de dépassement, donner la cause exacte, un moyen de sauvegarder les volumes et une procédure de récupération vérifiée. Le script cron doit aussi détecter le cas avant de remplacer une sauvegarde saine.

**Test de réception.** Tester les trois limites au seuil et juste au-dessus avec des seuils réduits injectés dans les tests. Faire un aller-retour HTTP complet avec photos anciennes et récentes. Vérifier la lisibilité des photos, les références en base et la régénération des copies. Conserver un cas réel à 5 002 entrées hors des tests rapides. Les tests actuels vérifient déjà le refus d’une archive trop grande.

Sources — [`backend/src/routes/backup.ts:57-92,114-123`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/routes/backup.ts#L57-L92), [`backend/src/services/backupService.ts:24-29,173-185,572-575`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/backupService.ts#L24-L29), [`backend/src/services/cocktail/imageVariants.ts:24-35,138-155`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/cocktail/imageVariants.ts#L24-L35), [`backend/src/routes/backup.test.ts:1661-1676`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/routes/backup.test.ts#L1661-L1676), [`docs/operations.md:119-144`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/docs/operations.md#L119-L144).

### Q2 · Haute · Une photo principale manquante passe inaperçue avant le remplacement

**Reproduit.** Une recette en base désigne une photo absente du dossier. L’export renvoie 200 et le ZIP ne contient que la base et les métadonnées. Après avoir remis un JPEG valide au chemin attendu, j’ai restauré cette archive. Réponse 200, restauration annoncée réussie, `skippedFiles = 0`, `restartRecommended = false`. La photo remise en place a disparu et la recette restaurée pointe toujours sur le fichier absent.

Le remplacement de toutes les photos est annoncé dans le guide. Le problème est que l’archive est déjà incohérente en elle-même. La copie de secours automatique ne conserve que la base. Le nombre de fichiers ignorés concerne des entrées présentes dans le ZIP, pas les photos manquantes. Le contrôle `checkUploads` sait déjà compter les références absentes au démarrage.

**Action proposée.** Comparer les références de la copie SQLite aux fichiers principaux effectivement archivés. Avant la bascule de restauration, effectuer ce contrôle sur la base et le dossier extraits. Distinguer une miniature régénérable d’une photo principale absente. Proposer une récupération partielle explicite quand c’est la seule archive disponible, après avoir averti de ce qui manque.

**Risque complémentaire déduit du code.** Le cliché SQLite puis le parcours du dossier interviennent à deux moments différents. Le verrou protège les opérations de sauvegarde entre elles. Une photo remplacée ou supprimée pendant l’export peut disparaître entre ces deux moments. Pour le tester sans temporisation aléatoire, suspendre l’export après la copie SQLite, remplacer la photo puis le reprendre. Le résultat doit conserver l’ancienne photo référencée ou signaler une incohérence. Une solution consiste à différer l’effacement physique des anciennes photos tant qu’un export les utilise.

Sources — [`backend/src/services/uploadsCheck.ts:93-134,151-155`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/uploadsCheck.ts#L93-L134), [`backend/src/routes/backup.ts:62-92`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/routes/backup.ts#L62-L92), [`backend/src/services/backupService.ts:327-342,473-524,527-575`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/backupService.ts#L327-L342), [`backend/src/services/cocktail/cocktailImage.ts:68-83`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/cocktail/cocktailImage.ts#L68-L83), [`docs/operations.md:122`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/docs/operations.md#L122).

## 2. Les recettes et le stock

### Q3 · Haute · Deux bouteilles différentes peuvent devenir une seule à l’import

**Reproduit avec un vrai export de recette.** Deux bouteilles « Maison », l’une dans « Rhum », l’autre dans « Sirop ». Le JSON exporté distingue les deux catégories. L’aperçu ne propose qu’une résolution pour « Maison ». Il associe dans cet essai la référence « Sirop » à la bouteille de rhum. En acceptant la correspondance proposée, la confirmation renvoie 201 et les deux lignes pointent vers la première bouteille. Les identifiants passent de `[1, 2]` à `[1, 1]`. La recette source reste intacte, la recette importée est fausse.

**Autre cas reproduit.** Deux bouteilles de même nom dans la même catégorie, toutes deux préférées sur une ligne. L’export les conserve. L’aperçu les fusionne. La confirmation tente de créer la même préférence en double et échoue en 409 avec un message générique.

La collecte des références et l’assistant utilisent le nom en minuscules comme clé. La recherche d’une bouteille prend une première correspondance et le résolveur réemploie le même identifiant pour toutes les occurrences. Le modèle permet les homonymes, y compris via la création de plusieurs bouteilles identiques.

**Action proposée.** À court terme, détecter les ambiguïtés et demander une résolution par occurrence lorsque les noms ne suffisent pas. Utiliser la catégorie pour réduire les choix. À terme, un identifiant local au fichier peut distinguer deux bouteilles identiques et relier les usages répétés de la même bouteille sans exposer l’identifiant interne. Lire encore le format v1. Pour les anciennes données intrinsèquement ambiguës, ne jamais choisir silencieusement. Signaler les préférences redondantes avant écriture.

**Test de réception.** Export, aperçu, choix par défaut ou explicite, confirmation puis relecture de la composition. Deux catégories et un nom, deux bouteilles de même nom dans une catégorie, deux usages de la même bouteille, deux préférences, variations de casse. Vérifier quelles lignes puisent dans quel stock, au-delà du nombre de lignes.

Sources — [`backend/src/services/cocktail/importReferences.ts:68-90,101-110`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/cocktail/importReferences.ts#L68-L90), [`backend/src/services/cocktail/cocktailImport.ts:91-112,312-330`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/cocktail/cocktailImport.ts#L91-L112), [`backend/src/services/cocktail/cocktailExport.ts:73-82,118-122`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/cocktail/cocktailExport.ts#L73-L82), [`backend/prisma/schema.prisma:71-92,162-170`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/prisma/schema.prisma#L71-L92), [`frontend/src/components/import/importResolutions.ts:31-42,97-122`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/components/import/importResolutions.ts#L31-L42).

### Q4 · Moyenne · Trois écarts entre les contrats de lecture et d’écriture

| Cas reproduit | Conséquence | Correction et test |
|---|---|---|
| Quantité de −1 dans une recette JSON. Confirmation 201, valeur stockée −1. Réenvoi des lignes inchangées avec un autre nom en PUT, 400. | Une recette acceptée par l’import demande une correction avant une édition complète. Les valeurs non positives n’imposent aucun volume dans le calcul de stock. | Rendre la quantité négative visible dès l’aperçu et imposer sa correction avant confirmation. Garder le traitement historique de zéro documenté en C-21. |
| Ancienne ligne dont la source a été supprimée, simulée en base. Export 200, aperçu du même JSON 400 sur `sourceName`. | Le fichier exporté est inutilisable sans modification manuelle. | Permettre de réparer la ligne à l’aperçu ou prévenir avant export. Tester le chemin export → aperçu, au-delà des deux schémas séparés. |
| Fichier historique ou manuel avec `desiredStock: 0`. L’aperçu renvoie 1. | La valeur par défaut proposée pour une nouvelle catégorie modifie l’intention. Les exports actuels de recettes omettent ce champ. | Appliquer la valeur par défaut uniquement si le champ est absent avec `?? 1`. Tester le champ absent, zéro et une valeur positive jusqu’à la création. |

La souplesse de lecture des anciens fichiers a été voulue. Préserver la capacité de les ouvrir, puis guider la correction avant écriture.

Sources — [`backend/src/validation/cocktailImport.ts:27-47,149-157`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/validation/cocktailImport.ts#L27-L47), [`backend/src/validation/cocktails.ts:21-29,72-80`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/validation/cocktails.ts#L21-L29), [`backend/src/services/cocktail/cocktailImport.ts:351-387`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/cocktail/cocktailImport.ts#L351-L387), [`backend/src/services/cocktail/importReferences.ts:85-91`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/cocktail/importReferences.ts#L85-L91), [`backend/src/services/cocktail/cocktailExport.test.ts:157-168`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/cocktail/cocktailExport.test.ts#L157-L168), [`frontend/src/components/import/importResolutions.test.ts:123-126`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/components/import/importResolutions.test.ts#L123-L126).

### Q5 · Moyenne · Une même réserve peut couvrir deux fois le même verre

**Reproduit.** Une bouteille de 500 ml à 10 % donne 50 ml restants. Une recette demande 30 ml de cette bouteille et 30 ml de sa catégorie, qui ne contient aucune autre bouteille. Le calcul accorde un verre et la carte publique renvoie `available = true`. Il manque 10 ml.

**Décision à réexaminer.** C-08 a explicitement accepté cette approximation. Si la justesse du stock est prioritaire, conserver la borne de chaque bouteille imposée et calculer en plus, pour chaque catégorie, le volume total disponible divisé par la somme des demandes directes et génériques. Prendre le minimum des bornes arrondies à l’entier inférieur. Cette règle vaut pour les lignes convertibles en ml. Les unités non mesurées gardent leur convention. Vérifier les cas à 50, 60 et 120 ml, puis une deuxième bouteille qui compense uniquement la demande générique.

Sources — [`docs/plan/tasks/C-08-availability-rewrite.md:97`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/docs/plan/tasks/C-08-availability-rewrite.md#L97), [`backend/src/services/availabilityService.ts:167-202,249-263,385-393`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/availabilityService.ts#L167-L202), [`backend/src/services/availabilityService.test.ts:154-183`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/availabilityService.test.ts#L154-L183).

### Q6 · Moyenne · Une bouteille préférée reste signalée disponible après reclassement

**Reproduit.** Après avoir déplacé l’unique bouteille d’une catégorie vers une autre avec le PUT normal, le service de disponibilité renvoie sur la ligne de l’ancienne catégorie `missingReason = noBottle` et `preferredAvailable = true`. Le nombre de verres tient compte de la catégorie correcte, mais l’alerte sur les préférences peut disparaître.

À la création, à l’import et à l’édition, vérifier l’appartenance des préférences à la catégorie. Lors d’un reclassement, montrer les recettes concernées et choisir explicitement de retirer ou corriger les préférences devenues invalides. Pour les anciennes données, filtrer aussi sur la catégorie lors du calcul. Tester le reclassement avec et sans autre bouteille disponible.

Sources — [`backend/src/validation/cocktails.ts:57-65`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/validation/cocktails.ts#L57-L65), [`backend/src/services/cocktail/cocktailService.ts:68-112`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/cocktail/cocktailService.ts#L68-L112), [`backend/src/routes/bottles.ts:470-483`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/routes/bottles.ts#L470-L483), [`backend/src/services/availabilityService.ts:266-270,368-372`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/availabilityService.ts#L266-L270), [`frontend/src/components/admin/cocktails/AvailabilityWarnings.tsx:124`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/components/admin/cocktails/AvailabilityWarnings.tsx#L124).

## 3. Édition simultanée et publication

### Q7 · Haute si plusieurs clients écrivent · Une mise à jour périmée peut écraser un changement confirmé

**Reproduit avec deux lectures HTTP de la même carte.** Initialement la carte contient X. A ajoute Y et enregistre. B masque X à partir de sa lecture antérieure. Les deux PUT renvoient 200. La carte ne contient plus que X, masqué. Le client public voit zéro cocktail. Y existe toujours dans le catalogue. Le même mécanisme peut rendre visible un élément qu’un autre client vient de masquer.

Le serveur remplace volontairement toute la composition dans une transaction. La file d’attente du frontend ordonne les clics d’un éditeur, mais deux onglets ou l’éditeur et un script MCP ont des états indépendants. Un seul compte administrateur suffit.

**Action proposée.** Ajouter une révision de composition vérifiée et incrémentée dans la même transaction, ou utiliser des opérations ciblées par cocktail. En cas de conflit, actualiser la carte, montrer la différence et proposer de rejouer uniquement l’action de l’utilisateur. Tester les deux onglets dans Playwright et la concurrence via l’API. Ne réappliquer aucun changement d’affichage sans contrôle.

**Point lié.** Dans l’essai, ajouter une section renvoie 201 et laisse `Menu.updatedAt` inchangé, alors que la liste publique est triée sur ce champ. Ne pas s’en servir tel quel pour détecter les modifications. Définir précisément quels changements doivent modifier la révision et la date d’activité.

Sources — [`frontend/src/components/admin/menus/useSaveMenuCocktails.ts:50-70`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/components/admin/menus/useSaveMenuCocktails.ts#L50-L70), [`frontend/src/components/admin/menus/useMenuMutation.ts:42-61,145-161`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/components/admin/menus/useMenuMutation.ts#L42-L61), [`backend/src/validation/menus.ts:25-29`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/validation/menus.ts#L25-L29), [`backend/src/routes/menus.ts:203-226,241-251`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/routes/menus.ts#L203-L226), [`backend/src/routes/menuSections.ts:58-65`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/routes/menuSections.ts#L58-L65), [`backend/src/routes/public.ts:99-104`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/routes/public.ts#L99-L104).

## 4. Performances, maintenance et contrôles défensifs

### Q8 · Optimisation à mesurer selon la taille de l’inventaire

Même pour une seule recette, le calcul relit toutes les bouteilles, catégories et ingrédients libres. Les requêtes sont groupées et leur nombre est borné. Leur volume de données reste lié à la taille de l’inventaire. La route publique a déjà chargé les lignes de recette pour les afficher. Le service de disponibilité les recharge avec les données de calcul.

Essai local sur une carte inchangée d’un seul cocktail à deux lignes. Ajout de bouteilles dans une catégorie extérieure à la recette. Pour chaque cas, quatre requêtes de chauffe puis vingt requêtes séquentielles sur `GET /api/public/menus/samples`, chronométrées côté Supertest, sans nginx. Réponse identique de 1 273 octets.

| Bouteilles supplémentaires sans rapport avec la carte | Médiane locale |
|---:|---:|
| 0 | 4,0 ms |
| 2 000 | 6,2 ms |
| 10 000 | 22,6 ms |
| Retour à 0 | 5,2 ms |

Ces chiffres indiquent une tendance sur une machine partagée. Ils ne prédisent ni la latence réseau ni le débit en situation réelle. Pour une petite cave, je conserverais le fonctionnement actuel. Si les volumes augmentent, charger les ressources référencées par les recettes demandées et toutes les bouteilles des catégories nécessaires. Comparer les lignes SQL lues, la mémoire, les médianes et le 95e percentile sur un banc dédié. Garder un seul calcul métier et tester la parité entre le stock admin et la carte publique. Éviter un cache de disponibilité sans stratégie d’invalidation.

Sources — [`backend/src/routes/public.ts:75-85,119-150`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/routes/public.ts#L75-L85), [`backend/src/services/cocktail/includes.ts:50-73`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/cocktail/includes.ts#L50-L73), [`backend/src/services/availabilityService.ts:439-483,498-510`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/availabilityService.ts#L439-L483).

## Ce que je conserverais

- Transactions sur la composition, vérification de l’appartenance des sections, requêtes de stock groupées, contrats de réponse stricts et tests d’intégration sur SQLite réel. La distinction entre choix manuel et disponibilité en stock est partagée avec les pages publiques.
- Projections publiques explicites des recettes, contrôle des droits sur les routes sensibles, révocation des sessions au retour d’une sauvegarde, suppression des jetons de l’archive et désactivation du mode d’exécution de code après restauration. Les appels MCP passent par les routes HTTP de l’application. Maintenir une matrice de tests invité, session, jeton lecture et jeton écriture pour toute nouvelle opération.
- Le contrôle de conformité d’une sauvegarde et le calcul des limites devraient être partagés entre export, diagnostic et restauration. La duplication des clés de résolution d’import entre frontend et backend justifie des exemples contractuels exécutés des deux côtés. Les gros fichiers de services ne nécessitent pas une réécriture générale.

Sources — [`backend/src/app.ts:77-89,114-143`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/app.ts#L77-L89), [`backend/src/services/cocktail/includes.ts:61-93`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/cocktail/includes.ts#L61-L93), [`backend/src/services/backupService.ts:64-85,258-320`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/backupService.ts#L64-L85), [`backend/src/mcp/callOperation.ts:7-15`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/mcp/callOperation.ts#L7-L15).
