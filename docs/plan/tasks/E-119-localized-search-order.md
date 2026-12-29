---
id: E-119
title: "Rechercher sans accents et trier selon les noms affichés"
phase: E
lane: frontend
criticite: basse
effort: M
status: review
owner: agent
depends_on: [C-105]
touches: [frontend/src/utils/foldSearchText.ts, frontend/src/i18n/bundles.test.ts, frontend/src/hooks/useSort.ts, frontend/src/pages/admin/CategoriesPage.tsx, frontend/src/pages/admin/IngredientsPage.tsx, frontend/src/pages/admin/MenusPage.tsx, frontend/src/pages/admin/UnitsPage.tsx, frontend/src/components/admin/bottles/useBottleFilters.ts, frontend/src/components/ui/CategoryFilterInput.tsx, frontend/src/components/ui/LocationAutocomplete.tsx, frontend/src/components/ui/MultiSelectDropdown.tsx, e2e/tests/bottle-export.spec.ts]
sources: ["14-audit.md §S4"]
branch: fix/E-119-localized-search-order
pr:
---

## Contexte

La recherche des cocktails ignore déjà les accents. D’autres listes administratives utilisent le texte brut ou la langue du navigateur.

## Problème constaté

Une recherche de « creme » peut manquer « Crème ». Le tri des noms affichés en anglais peut rester celui des noms stockés.

## Ce qu'il faut faire

Réutiliser la normalisation existante pour les filtres et choix administratifs. Comparer les noms tels qu’affichés dans la langue active. Vérifier l’accord avec la sélection exportée de C-105.

## Critères d'acceptation

- [ ] Les graphies accentuées et décomposées donnent les mêmes résultats dans les listes et leurs sélecteurs.
- [ ] Deux traductions dont l’ordre s’inverse sont triées correctement dès le changement de langue. Le fichier exporté conserve la sélection.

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
