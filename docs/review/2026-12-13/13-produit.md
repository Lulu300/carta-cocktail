# Ergonomie et pistes produit

**Je commencerais par le parcours d’un invité qui choisit, puis celui de la personne qui prépare.** L’invité devrait pouvoir réduire la carte aux cocktails disponibles, comparer deux recettes et retrouver sa sélection. La personne qui prépare devrait pouvoir passer de la recette pour un verre à une tournée, puis voir ce qui manque pour la soirée. La première étape tient dans l’interface et se teste sans migration.

Le projet couvre déjà les cartes personnelles et les cartes système, la prévisualisation privée, les alertes et les liens vers les bouteilles, les unités traduites, la recherche sans accents, les vues mobile et grille, l’impression d’une recette, les aperçus de liens, l’intégration sur un autre site et la consultation hors ligne de contenus déjà visités. Les pistes ci-dessous s’appuient sur ces acquis. Elles restent des hypothèses produit, sans entretiens ni mesure d’usage. Ces observations datent du 13 décembre 2026, sur `b6f210c`. Voir `12-mesures.md` pour les essais sur navigateur.

## Corriger avant d’ajouter

### Le résumé de pénurie annonce un mauvais objectif

Dans l’exemple déjà testé, il reste **1 bouteille** de vodka. Le stock souhaité est de **3 bouteilles** et l’alerte se déclenche sous **2,3 bouteilles**. L’interface dit qu’il manque 1,3 bouteille pour atteindre 3. Il manque 1,3 pour sortir de l’alerte et **2 pour atteindre la cible**. En anglais comme en français, les deux notions se confondent.

Le calcul du seuil est cohérent dans [`backend/src/routes/shortages.ts:13-21`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/routes/shortages.ts#L13-L21). Le problème apparaît dans [`frontend/src/components/admin/shortages/ShortageCard.tsx:109-110,132-138`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/components/admin/shortages/ShortageCard.tsx#L109-L110) et dans le libellé de [`frontend/src/i18n/locales/admin/fr.json:603-604`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/i18n/locales/admin/fr.json#L603-L604). Le test [`frontend/src/pages/admin/ShortagesPage.test.tsx:15-18,151-175`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/pages/admin/ShortagesPage.test.tsx#L15-L18) exige précisément le résultat erroné.

**Correction proposée · S.** Conserver la règle de déclenchement. Afficher « Il manque 2 bouteilles pour atteindre le stock souhaité de 3 » et rappeler le seuil séparément. Tester aussi le gin déjà présent dans le jeu d’essai, avec 20 % restants, une alerte à 30 % et une cible d’une bouteille. L’écart à la cible vaut 0,8 et l’écart au seuil 0,1. Vérifier la distinction en français et en anglais, avec des seuils de 0 et 100 % et une catégorie sans alerte.

### Une recherche se perd après la lecture d’une recette

La page de la carte et la fiche sont deux routes sœurs. La recherche est un état local initialisé à vide. Le retour par l’historique restaure la position verticale seule. Cette position s’applique donc à la liste entière, qui peut avoir une tout autre longueur. Ce comportement a été reproduit dans Chromium en français à 375 px.

**Correction proposée · S à M.** Conserver la recherche par entrée d’historique et par carte, restaurer les résultats avant la position. Dans [`e2e/tests/search.public.spec.ts:12-28`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/e2e/tests/search.public.spec.ts#L12-L28), prolonger la recherche « creme brulee » par l’ouverture de la fiche et le retour. Le terme, le nombre de résultats et le bon cocktail doivent rester visibles, avec le bouton de la fiche et le retour natif du navigateur. Une autre carte ouverte directement démarre sans filtre. Vérifier sur mobile également.

Repères dans `frontend/src/` · [`App.tsx:108-112`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/App.tsx#L108-L112), [`pages/public/MenuPublicPage.tsx:40,55-62`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/pages/public/MenuPublicPage.tsx#L40), [`pages/public/CocktailPublicPage.tsx:85-98`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/pages/public/CocktailPublicPage.tsx#L85-L98), [`pages/public/useScrollRestoration.ts:55-74`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/pages/public/useScrollRestoration.ts#L55-L74).

### Une dose positive peut devenir « 0 tasse »

Vérifié en exécutant les fonctions de conversion du projet avec les unités par défaut. **Un trait de 0,6 ml devient 0 tasse**, tout comme 1 ml. Une tasse vaut 250 ml. La valeur de 0,0024 tasse est arrondie à deux décimales puis proposée au choix et à l’impression.

**Correction proposée · S.** Masquer les conversions inutilisables ou afficher une précision adaptée sans jamais proposer zéro pour une quantité positive. Tester la quantité avant et après sélection, la version imprimée et le retour à l’unité d’origine. Sources dans [`backend/src/bootstrap/defaultUnits.ts:50-56,153-159`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/bootstrap/defaultUnits.ts#L50-L56) et [`frontend/src/utils/unitConverter.ts:44-54,129-144`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/utils/unitConverter.ts#L44-L54).

### Trois autres cas à couvrir

- **Carte retirée après une première consultation.** Une actualisation qui répond 404 laisse les anciennes données dans TanStack Query 5.108.4, comportement reproduit isolément. L’interface donne priorité à ces données avant l’erreur dans [`frontend/src/pages/public/MenuPublicPage.tsx:36-42`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/pages/public/MenuPublicPage.tsx#L36-L42) et [`CocktailPublicPage.tsx:48-55`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/pages/public/CocktailPublicPage.tsx#L48-L55). Après une réponse 404 effective, afficher la page introuvable. En cas de panne réseau, conserver la lecture hors ligne et indiquer que la disponibilité peut avoir changé. Tester le cycle 200, dépublication, nouvelle requête, 404, puis retour hors ligne en vérifiant aussi le cache du service worker. Un invité qui vient de consulter la carte peut déjà la retrouver pendant cinq minutes sans requête, conformément à [`frontend/src/queries/public.ts:7-9,32-34`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/queries/public.ts#L7-L9). La stratégie réseau est définie dans [`frontend/vite.config.ts:119-138`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/vite.config.ts#L119-L138). Le retour sur la carte après dépublication a été reproduit dans Chromium. Le détail de la séquence se trouve dans `12-mesures.md`.
- **Stock mesurable affiché comme illimité.** Une bouteille de 700 ml pour une recette dont le seul liquide demande un trait permet 1 166 doses. La fonction de présentation exécutée sur cette valeur répond « Sans limite de stock ». Le serveur utilise 999 quand aucun volume ne limite la recette et retourne un entier sans plafond dans les autres cas. Distinguer ces cas par un indicateur explicite en gardant la compatibilité des clients. Tester 998, 999 et 1 166 doses réelles et un ingrédient non mesuré. Voir [`backend/src/services/availabilityService.ts:9-10,258-262,385-392`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/availabilityService.ts#L9-L10), [`frontend/src/utils/servings.ts:17-22`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/utils/servings.ts#L17-L22) et [`frontend/src/components/ui/ServingsBadge.tsx:14-22`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/components/ui/ServingsBadge.tsx#L14-L22).
- **Import historique.** Un ancien fichier de recette qui demande explicitement un stock souhaité de 0 pour une catégorie propose 1 à la création. Vérifié sur `collectImportReferences` dans [`backend/src/services/cocktail/importReferences.ts:85-91`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/cocktail/importReferences.ts#L85-L91). Le schéma accepte 0, qui désactive l’alerte. Réserver la valeur 1 au champ absent et tester 0, absence et 2 de la prévisualisation à la création. Les exports actuels omettent ce champ par décision C-09. L’impact porte sur les anciens fichiers et les fichiers écrits à la main.

## Évolutions à essayer dans cet ordre

Les efforts reprennent l’échelle du plan. S représente moins d’une demi-journée, M un à deux jours, L plus de deux jours. Ce sont des ordres de grandeur avec tests et relecture. Les sujets L demandent un découpage.

| Ordre | Fonction | Première version utile | Effort |
| --- | --- | --- | --- |
| 1 | Choix rapide sur la carte | Filtre « Disponibles » combiné à la recherche, retour conservé | S à M |
| 2 | Préparation de plusieurs verres | Multiplier les ingrédients et imprimer la tournée | M |
| 3 | Liste de courses | Transformer les pénuries en liste modifiable à emporter | M |
| 4 | Partage sur table | QR code imprimable, adresse lisible et avertissement en cas de changement | M |
| 5 | Nouvelle carte à partir d’une ancienne | Dupliquer une carte de cocktails en brouillon | M |
| 6 | Préparation d’une soirée | Vérifier les besoins cumulés de plusieurs recettes | L |
| 7 | Service et inventaire | Déduire les volumes réellement servis, avec confirmation et annulation | L |

### 1 · Afficher les cocktails disponibles

Laisser la carte complète par défaut et proposer « Disponibles » près de la recherche. Les invités peuvent déjà consulter une recette indisponible, décision à conserver. Utiliser le champ public `available` sans télécharger les niveaux de stock. Réutiliser le filtrage des sections et le compteur de [`frontend/src/pages/public/useMenuFilter.ts:169-204`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/pages/public/useMenuFilter.ts#L169-L204).

**À vérifier.** Sur six cocktails dont deux indisponibles, le filtre en conserve quatre. Une recherche peut réduire ce nombre à zéro. L’écran explique alors comment enlever un filtre. Les sections vides disparaissent et l’ordre reste celui de l’admin. Le contrôle reste utilisable au clavier et à 375 px. Une deuxième itération peut proposer les étiquettes déjà saisies avec [`frontend/src/utils/parseTags.ts`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/utils/parseTags.ts), si les cartes en contiennent assez pour que ce soit utile.

### 2 · Préparer une tournée

Ajouter sur la fiche un sélecteur de nombre de verres, initialement à 1, et afficher le nombre sur la version imprimée. Multiplier avant la conversion et l’arrondi. Conserver les étapes libres telles qu’elles ont été écrites avec un rappel si elles mentionnent des quantités. Cette opération ne touche ni la recette, ni le stock, ni le JSON exporté.

**À vérifier.** Quatre fois 2 cl donnent 8 cl ou 80 ml. Un demi-citron devient deux citrons. Le retour à un verre restitue les valeurs initiales. Le convertisseur mémorise aujourd’hui la quantité dès son montage et chaque ligne convertible appelle la liste des unités. Dériver la quantité des propriétés et partager une requête par fiche. Contrôler le nombre d’appels côté client, une conversion avant puis après multiplication, les décimales françaises et l’impression. Voir [`frontend/src/pages/public/CocktailPublicPage.tsx:169-193,216-229`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/pages/public/CocktailPublicPage.tsx#L169-L193), [`frontend/src/components/ui/UnitConverter.tsx:20-54`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/components/ui/UnitConverter.tsx#L20-L54) et [`frontend/src/services/api.ts:561`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/services/api.ts#L561).

### 3 · Emporter une liste de courses

Après correction du résumé, permettre de sélectionner les pénuries et de copier ou imprimer une liste simple, organisée par catégorie. Proposer le nombre entier de bouteilles nécessaire pour atteindre la cible, ajustable avant copie. Les capacités peuvent différer et l’alerte additionne des pourcentages. Expliquer l’estimation en équivalents de bouteilles. L’achat réel reste à enregistrer par l’admin.

**À vérifier.** Une catégorie donne une ligne même si plusieurs recettes la citent. Une catégorie désactivée ne revient pas. Le texte copié exclut les emplacements et les notes privées. Tester aussi l’absence de presse-papiers, la modification manuelle et le stock inchangé après impression. Les données sont déjà dans [`backend/src/routes/shortages.ts:85-128`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/routes/shortages.ts#L85-L128). L’écran [`frontend/src/pages/admin/ShortagesPage.tsx:8-55`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/pages/admin/ShortagesPage.tsx#L8-L55) peut déclencher l’action sans nouvelle table.

### 4 · Imprimer un QR code pour la table

Proposer à l’admin une petite affiche avec nom, QR code généré localement et URL lisible de la carte publiée. Afficher l’adresse absolue à confirmer avant impression, en particulier si l’administration passe par un nom local. Avertir lors du changement de l’adresse d’une carte publiée. Le catalogue MCP mentionne déjà cette rupture de liens dans [`backend/src/mcp/catalog.ts:141`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/mcp/catalog.ts#L141).

**À vérifier.** Décoder le fichier produit et ouvrir l’URL comme invité déconnecté. Une carte privée ne propose que la prévisualisation. Aucun jeton ni paramètre de session ne figure sur le support. Charger le générateur côté admin à la demande. Repères dans [`frontend/src/pages/admin/MenusPage.tsx:161-176,196-219`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/pages/admin/MenusPage.tsx#L161-L176) et [`frontend/src/components/admin/menus/MenuInfoForm.tsx:75-85,95-112`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/components/admin/menus/MenuInfoForm.tsx#L75-L85).

### 5 · Repartir d’une carte précédente

Créer une copie privée d’une carte de cocktails, sous un nouveau nom et une adresse unique. Recopier les sections, leur ordre, les éléments masqués et les références aux recettes. Préciser que les recettes restent partagées. Commencer par les cartes de cocktails pour conserver les règles propres aux cartes système.

**À vérifier.** Modifier l’ordre ou retirer une recette de la copie laisse l’original intact. Les nouvelles sections ont leurs propres identifiants. Une adresse déjà prise entraîne un refus sans copie partielle. L’invité ne peut pas ouvrir le brouillon. Voir [`backend/prisma/schema.prisma:183-214,245-250`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/prisma/schema.prisma#L183-L214) et [`frontend/src/pages/admin/MenusPage.tsx:109-119`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/frontend/src/pages/admin/MenusPage.tsx#L109-L119).

### 6 · Vérifier une soirée entière

L’admin saisit les quantités souhaitées de deux ou trois cocktails. Une simulation sans écriture additionne les besoins en ml, distingue les ingrédients à vérifier et propose les achats manquants. Commencer par des bouteilles nommées, puis gérer les catégories en réservant d’abord les volumes explicitement demandés sur chaque bouteille. Les préférences continuent à guider le choix sans bloquer la recette.

**À vérifier.** Avec 300 ml au total, quatre verres à 50 ml et trois à 40 ml passent chacun séparément. Ensemble il manque 20 ml. Vérifier aussi une bouteille citée à la fois directement et par catégorie. Le calcul actuel par recette accepte explicitement ce recouvrement pour simplifier le calcul, voir [`backend/src/services/availabilityService.ts:187-204,244-264,354-395`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/src/services/availabilityService.ts#L187-L204). Cette limite mérite une règle dédiée avant toute réservation effective.

### 7 · Enregistrer les verres réellement servis

Uniquement si la mise à jour manuelle du stock s’avère pénible. Commencer par une simulation affichant les bouteilles retenues et les volumes avant et après. L’admin confirme le choix réel. Prévoir une opération atomique, une protection contre les doubles validations et une annulation traçable. Les lignes sans mesure restent à vérifier à la main.

**Condition préalable.** Le modèle conserve le niveau en pourcentage entier dans [`backend/prisma/schema.prisma:71-84`](https://github.com/Lulu300/carta-cocktail/blob/b6f210c010fa1dd2fe3cb2007457b1cae0d11e62/backend/prisma/schema.prisma#L71-L84). Un trait de 0,6 ml sur 700 ml vaut moins de 0,1 point. Arrondir après chaque verre perdrait rapidement la trace des petites doses. Choisir et tester une représentation précise, sa migration et sa restauration avant toute écriture. Tester dix petits débits successifs, un double clic, un stock modifié entre aperçu et validation et l’annulation après un autre débit.

**Suivi du 29 décembre 2026.** La simulation [F-27](../../plan/tasks/F-27-evening-simulation.md) est intégrée sans écriture. Le propriétaire a validé séparément [le modèle v7 et les exemples de F-28](../../plan/stock-service.md). La précision du stock précède le service. Les essais se feront uniquement sur copie isolée.

## Comment décider après le premier lot

Observer trois usages avec une carte et un stock de démonstration. Un invité retrouve sa sélection après avoir comparé deux fiches. Une personne prépare quatre verres sans calcul mental. L’admin explique ce qu’il doit acheter et pourquoi. Relever les erreurs et les retours en arrière. Si l’essentiel du temps est ensuite passé à composer des cartes, avancer la duplication et le QR code. Si l’inventaire est le point de friction, tester la simulation de soirée avant d’investir dans un journal de service.
