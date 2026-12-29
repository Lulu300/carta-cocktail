---
id: E-119
title: "Rechercher sans accents et trier selon les noms affichés"
phase: E
lane: frontend
criticite: basse
effort: M
status: done
owner: agent
depends_on: [C-105]
touches: [frontend/src/utils/foldSearchText.ts, frontend/src/i18n/bundles.test.ts, frontend/src/hooks/useSort.ts, frontend/src/pages/admin/CategoriesPage.tsx, frontend/src/pages/admin/IngredientsPage.tsx, frontend/src/pages/admin/MenusPage.tsx, frontend/src/pages/admin/UnitsPage.tsx, frontend/src/components/admin/bottles/useBottleFilters.ts, frontend/src/components/ui/CategoryFilterInput.tsx, frontend/src/components/ui/LocationAutocomplete.tsx, frontend/src/components/ui/MultiSelectDropdown.tsx, e2e/tests/bottle-export.spec.ts]
sources: ["14-audit.md §S4"]
branch: fix/E-119-localized-search-order
pr: 495
---

## Contexte

La recherche des cocktails ignore déjà les accents. D’autres listes administratives utilisent le texte brut ou la langue du navigateur.

## Problème constaté

Une recherche de « creme » peut manquer « Crème ». Le tri des noms affichés en anglais peut rester celui des noms stockés.

## Ce qu'il faut faire

Réutiliser la normalisation existante pour les filtres et choix administratifs. Comparer les noms tels qu’affichés dans la langue active. Vérifier l’accord avec la sélection exportée de C-105.

## Critères d'acceptation

- [x] Les graphies accentuées et décomposées donnent les mêmes résultats dans les listes et leurs sélecteurs.
- [x] Deux traductions dont l’ordre s’inverse sont triées correctement dès le changement de langue. Le fichier exporté conserve la sélection.

## Tests à ajouter ou adapter

Tester recherche partielle et vide, accents, casse, changement FR/EN avec navigateur dans une autre langue, tri ascendant et descendant, valeurs absentes et ordre numérique.

## Points d'attention

La recherche ne change ni les valeurs persistées ni l’unicité ni les règles de résolution d’import.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (S4).

### 2026-12-29 · Correction locale

Sur `5966eeb1`, 15 témoins échouent. « CrEm » manque « Crème », les colonnes affichent « Whipped cream » avant « Peel » et le filtre combiné ne laisse aucune bouteille à exporter au lieu de trois.

Les listes et sélecteurs partagent la décomposition Unicode, le retrait des accents et la mise en minuscules de la recherche des cocktails. Le filtre reste une recherche partielle dans chaque champ affiché. Les points des abréviations et les tirets des adresses restent significatifs. Les suggestions gardent leurs valeurs et une catégorie choisie filtre toujours par identifiant.

Le tri utilise la langue active et les libellés affichés. Les égalités conservent l’ordre initial, les valeurs absentes restent à la fin dans les deux sens et les nombres gardent leur comparaison numérique. L’ordre sans tri choisi, le regroupement et l’historique des bouteilles sont inchangés. Aucun changement de stockage, d’unicité, de résolution d’import ou de contrat.

Contrôle de C-105 avec l’API simulée. Pour « CAFE », « cReM » et « ÉTA » décomposé, le compteur indique trois bouteilles. L’écran et les requêtes JSON et CSV donnent les identifiants 32, 31, 33 en anglais, puis 31, 32, 33 en français et 32, 31, 33 en ordre décroissant. La bouteille vide reste la dernière.

Node 26.15.0, locale système suédoise, un seul processus de test à la fois. Les 78 cas ciblés passent dans huit fichiers, ainsi que le formatage, ESLint et les diagnostics TypeScript ciblés sur les 17 fichiers frontend modifiés. Les autres fichiers de tests de pages en cours de modification restent intacts.

Reprise au créneau autorisé pour mesurer le JavaScript initial public au seuil inchangé, vérifier les fichiers exportés sur pile isolée, lancer les validations réelles puis ouvrir la PR et demander la relecture. Le chargement de l’administration reste différé.

### 2026-12-29 · Deux corrections après relecture de `2fb18dd5`

Onze des 17 cas ciblés échouent avant correction. Pour « ^ », les deux demandes d’export portent sur 41 et 42 (« A^B » et « AB »). Après le passage en français et la reprise du focus, Entrée valide la catégorie 9 à la place de la catégorie 8 surlignée en anglais.

Les filtres littéraux retirent désormais les accents combinés à une lettre. Un signe autonome reste significatif, y compris un accent combinant isolé. La fonction `normalize` des cocktails retrouve son implémentation d’origine. Le filtre de catégorie annule le surlignage au changement de langue, sans déplacer le focus ni effacer un choix validé. Le clavier commun reste inchangé.

Les 17 cas passent après correction. Pour le nom, la catégorie et l’emplacement, l’écran et les demandes JSON et CSV retiennent 41 pour « ^ », 42 pour « AB » et les deux après effacement. Le simulateur de C-105 fournit le témoin `v1` et contrôle son retour. Ces essais ne téléchargent ni ne décodent de fichier réel. La mesure du JS public et les essais sur pile isolée restent à faire au créneau autorisé, puis la nouvelle tête doit être relue.

### 2026-12-29 · Préparation des contrôles sur pile après relecture de `fb4f0991`

La capture des demandes JSON et CSV peut précéder l’enregistrement des témoins par le gestionnaire simulé. Aucun échec observé. Les quatre assertions concernées attendent désormais que le gestionnaire ait enregistré deux ou six témoins selon le scénario. Les contrôles de format et d’identifiants restent inchangés.

Extension de `touches` à `e2e/tests/bottle-export.spec.ts` pour contrôler les fichiers au prochain créneau autorisé. Le parcours de C-105 crée « Crème de cacao » et saisit « Creme de cacao » avec le même suffixe unique, sans choisir de suggestion. Il conserve le contrôle de l’URL sans identifiant, des cinq bouteilles dans l’ordre affiché et du nom accentué dans les deux fichiers décodés. Aucun parcours ni appel ajouté. Ce parcours n’a pas été exécuté pendant cette phase locale.

### 2026-12-29 · Chargement initial après intégration de `75ecfa17`

Sur la fusion `2ef8a42e`, la carte de sources relie 116 octets de code généré dans l’entrée publique à `foldSearchText`. Seuls les filtres administratifs l’utilisent. Dans `touches`, `frontend/src/utils/foldSearchText.ts` remplace `frontend/src/utils/cocktailSearch.ts` pour séparer ces filtres de la recherche publique. Les huit utilisateurs importent directement le nouveau module. Le fichier des cocktails redevient identique à la base. L’ajout de `frontend/src/i18n/bundles.test.ts` permet de vérifier cette séparation avec le graphe existant des imports statiques.

Les deux builds de production avec cartes masquées passent le contrôle du précache et du budget. Les six fichiers JavaScript initiaux passent de 139 899 à 139 857 octets gzip sur 140 000. Les cinq préchargements et le CSS public sont identiques. Le précache garde 20 entrées. La fonction est désormais dans un morceau différé absent du précache. Les noms générés changent aussi, donc la différence de poids ne mesure pas la fonction seule.

Les 239 tests ciblés de 13 fichiers passent, ainsi que TypeScript, ESLint et le formatage. Les requêtes attendues sont vérifiées sur les fichiers générés. Les essais précédents au navigateur et sur pile isolée portent sur `286a685f`. La nouvelle tête reste à valider et à relire.

### 2026-12-29 · Ciblé après intégration de `d3f03db0`

Sur `0b9bceda026fc6992bd548f93d550ec7ea0de91e`, les 23 commandes du ciblé passent contre `d3f03db010894dfe879069ccef54d64d3a721d5a` avec deux workers frontend. Les 557 tests Node, 3 271 tests frontend, deux passages Smoke dont celui avec l’UID 4321 et 88 exécutions Playwright dont quatre préparations passent. Le refus 401 sur les unités ramène au formulaire de connexion sans erreur d’identifiants. Les profils principal, menus, public et mobile comptent respectivement 466, 205, 345 et 346 départs sur 600, réponses 304 et quatre appels sans réponse compris. Aucun 429 ni départ hors fenêtre. La révision testée n’intégrait pas encore D-85. À l’installation frontend, npm signalait une alerte de sévérité modérée.

Avec MSW, le tri par catégorie réordonne les trois mêmes bouteilles. L’écran et les demandes JSON et CSV donnent 32, 31, 33 en anglais, puis 31, 32, 33 en français et 32, 31, 33 après inversion du tri. Ces six demandes simulées portent la version de stock `v1`.

Sur la même révision, C-105 produit quatre fichiers réels à 375 px en anglais, sans traduction de catégorie. La saisie « Creme de cacao » avec suffixe, sans choix de suggestion, conserve le nom accentué original et les cinq bouteilles dans l’ordre affiché en JSON et en CSV. Après déplacement dans un autre onglet et refus 409, aucun téléchargement avant une nouvelle demande. Les deux fichiers suivants contiennent les onze bouteilles restantes. La relecture des quatre fichiers confirme les noms, les niveaux et les quantités.

Sur `bafea15c`, la sonde clavier sous Chromium en suédois vérifie la bascule anglais, français, anglais et sept demandes simulées. La mesure de 139 857 octets gzip et le précache de 20 entrées portent sur cette révision. Les huit fichiers réels de `286a685f` proviennent de deux sessions à langue fixe, en français et en anglais. À ce stade, aucun essai n’avait encore combiné bascule de langue et décodage réel.

### 2026-12-29 · Bascule de langue et téléchargements réels dans la même session

Sur `069fd8cbbf7163f5646a180248ccf54a9d239395`, un diagnostic temporaire sous Chromium à 375 px filtre deux catégories traduites avec « creme » et un suffixe commun unique, sans sélection par identifiant. Le tri croissant par catégorie affiche Zinnia à 70 % puis Aster à 40 % en anglais. Le passage au français par le sélecteur inverse ces lignes sans recharger la page. Le filtre, le tri et le compteur de deux bouteilles restent actifs.

Les quatre fichiers JSON et CSV téléchargés avant et après la bascule suivent l’ordre affiché. Ils conservent une unité de chaque bouteille, son niveau et le nom enregistré de sa catégorie. Les deux catalogues JSON contiennent aussi les traductions. L’archive du diagnostic comprend les relevés anonymisés et les empreintes des fichiers. Les téléchargements bruts n’y sont pas joints.

Les 34 exécutions du profil `chromium-main`, préparation et sonde comprises, réussissent. La sonde représente 15 des 480 départs sur 600. Aucun 429 ni appel sans réponse ou hors fenêtre. Ce profil est distinct des 88 exécutions du ciblé sur le parent `0b9bceda`. Le seul fichier temporaire a été retiré. Ce diagnostic ne valide pas une tête propre. La vérification complète, les couvertures et la relecture restent à établir sur la tête définitive.

### 2026-12-29 · Intégration de C-99 et PR #495

Sur `a5846282` après D-85, les deux audits du verrou frontend ne signalent aucune vulnérabilité. Le contrôle statique du build mesure 139 863 octets gzip pour les six fichiers JavaScript initiaux. Le module de recherche administrative reste hors de ces fichiers et des 20 entrées du précache.

Après fusion locale de `291172eebb3db4d4499c0cb2acf747a0d0651bc3`, les 23 commandes du ciblé passent sur `4637cbb6eba1e8ffa6d9a6c099c9a375adc5b8f5` propre. Les 557 tests Node, 3 271 tests frontend, deux passages Smoke et 88 exécutions Playwright réussissent. Les profils principal, menus, public et mobile consomment 465, 205, 347 et 346 requêtes sur 600, appel sans réponse inclus, sans 429.

Les deux parcours C-105 en anglais produisent quatre fichiers cohérents entre JSON et CSV, y compris après le refus pour stock modifié et la nouvelle demande. La bascule avec téléchargements réels reste étayée par le diagnostic distinct sur `069fd8cb`. Les résultats de la vérification complète et de la CI du dernier commit seront consignés dans la [PR #495](https://github.com/Lulu300/carta-cocktail/pull/495).
