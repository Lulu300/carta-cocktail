---
id: E-94
title: "Rendre lisible une ligne masquée de l’éditeur de menu"
phase: E
lane: frontend
criticite: basse
effort: S
status: in-progress
owner: agent
depends_on: [E-89]
touches: [frontend/src/components/admin/menus/MenuItemRow.tsx, frontend/src/components/admin/menus/MenuItemRow.test.tsx, e2e/tests/availability-warnings.spec.ts, e2e/tests/personal-bottle-menu.spec.ts, e2e/support/]
sources: []
branch: fix/E-94-hidden-menu-row-contrast
pr: 409
---

## Contexte

Constat fait pendant [E-89](E-89-availability-warning-contrast.md), en mesurant l’éditeur de menu avant sa correction. Une ligne masquée reste dans l’éditeur : l’admin y lit son nom et ses alertes, change sa section ou l’affiche de nouveau.

E-89 corrige les opacités des alertes et le nom du bouton de visibilité. Elle ne touche pas à l’opacité de la ligne, qui est indépendante.

## Problème constaté

Une ligne masquée porte `opacity-50` (`MenuItemRow.tsx:57` après E-89). Tous ses textes pâlissent et passent sous le minimum de 4,5:1 demandé par WCAG AA.

### Mesuré dans le navigateur

Sur `develop` au commit `4a4508f0`, avant E-89 : Chromium 159.0.8154.6 sans interface, 375 × 812 px, axe-core 4.14.1, éditeur d’une carte de cocktails, en anglais et en français avec les mêmes résultats.

| Texte de la ligne masquée | Contraste |
|---|---:|
| Nom du cocktail | 4,23 |
| Liste des sections | 4,23 |
| Bouton « Masqué » | 2,60 |
| Badge « Indisponible » | 2,39 |

| Texte des alertes | Rouge | Orange |
|---|---:|---:|
| Titre et noms | 2,39 | 2,89 |
| Raisons | 1,97 | 2,30 |
| « +N autres » | 1,62 | 1,83 |

### Déduit, à vérifier après la fusion d’E-89

- Sans leurs propres opacités, les raisons et « +N autres » prennent la valeur des noms : 2,39 en rouge et 2,89 en orange. La ligne reste donc en échec.
- `MenuItemRow` sert aussi aux cartes de bouteilles. Une ligne masquée y pâlit de la même façon, mais elle n’a pas été mesurée.
- Les icônes des boutons (monter, descendre, retirer) pâlissent aussi. Leur contraste, 3:1 au minimum pour un élément graphique, n’a pas été mesuré.

## Ce qu'il faut faire

- Refaire d’abord la mesure sur `develop` après la fusion d’E-89 et noter les résultats au Journal, avec les cartes de bouteilles et les icônes.
- Donner à tous les textes d’une ligne masquée au moins 4,5:1, et 3:1 aux icônes et aux contours utiles. Piste conseillée : retirer l’opacité de la ligne et marquer l’état avec les couleurs et bordures existantes de `index.css`.
- Garder une ligne masquée facile à distinguer d’une ligne visible, sans compter sur la seule couleur. Le texte « Masqué » du bouton reste affiché.
- Ne changer ni les textes, ni les noms accessibles, ni les actions.

## Critères d'acceptation

- [ ] Tous les textes d’une ligne masquée ont un contraste d’au moins 4,5:1, mesuré dans un navigateur : nom, badge, alertes rouge et orange, section et bouton de visibilité.
- [ ] Les icônes de ses boutons actifs ont un contraste d’au moins 3:1.
- [ ] axe ne signale aucune violation sérieuse ou critique sur l’éditeur avec une ligne masquée, pour une carte de cocktails et une carte de bouteilles, en anglais et en français, sans filtrer `color-contrast`.
- [ ] Le même contrôle échoue sur le code d’avant la correction.
- [ ] Une ligne masquée se distingue d’une ligne visible autrement que par la couleur seule.
- [ ] Masquer, afficher, déplacer, retirer et changer de section fonctionnent comme avant, et l’état est conservé après rechargement.

## Tests à ajouter ou adapter

- Compléter le parcours `availability-warnings.spec.ts` d’E-89, à 375 px, sans en créer un second. Il ouvre déjà l’éditeur de menu avec des alertes rouge et orange, dans les deux langues. Y masquer la ligne, la contrôler en entier avec `expectAccessible` (`e2e/support/a11y.ts`), puis l’afficher de nouveau.
- Ses fonctions d’aide sont privées. Si un autre parcours en a besoin, par exemple pour une carte de bouteilles, les déplacer dans `e2e/support/` au lieu de les copier.
- Vérifier que chaque texte attendu est visible et que son contraste a bien été mesuré. axe classe à part un contraste indéterminé et `expectAccessible` ne le signale pas. Le parcours d’E-89 fait déjà ce contrôle pour les alertes.
- `MenuItemRow.test.tsx` : garder les cas existants, dont les noms du bouton dans les deux états.

## Points d'attention

- Un bouton désactivé (premier « monter », dernier « descendre ») n’est pas soumis au minimum de contraste.
- **Quota : 5 requêtes de marge.** Avec le parcours d’E-89, le profil Chromium a utilisé 495 requêtes sur 600 par minute en CI (`9bc715e3`). Il en reste 105, pour 100 à garder libres. Masquer et afficher une ligne envoie des requêtes, et recharger une page en coûte environ 7. Mesurer le coût dans la suite complète. C’est le total du lancement qui compte, même au-delà d’une minute. S’il dépasse la marge, retirer d’abord les requêtes inutiles, puis scinder le profil si nécessaire, selon le [guide du lanceur](../../../scripts/test-stack/README.md#adding-a-journey). Ne pas baisser la réserve de 100.
- Firefox, WebKit et les autres largeurs n’ont pas été mesurés.

## Journal

- 2026-12-23 — Créée pendant E-89, identifiant réservé par le coordinateur. Mesures faites avant la correction d’E-89, sur une carte de cocktails seulement.
- 2026-12-23 · **Référence avant correction** sur `692e9c20097b88c589e789277eb962b88596775a`, une seule exécution sur une pile Docker isolée : Chromium 159.0.8154.6 sans interface, 375 × 812 px, axe-core 4.14.1. Cartes de cocktails et de bouteilles, en anglais et en français. Les textes viennent d’axe, les icônes et les contours des pixels de captures à l’échelle 4. Le défaut est confirmé sur les cinq lignes masquées, avec les mêmes valeurs dans les deux langues.

  | Élément, plus faible valeur | Minimum | Ligne visible | Ligne masquée |
  |---|---:|---:|---:|
  | Nom et liste des sections | 4,5 | 12,72 | **4,23** |
  | Bouton « Masqué » | 4,5 | sans objet | **2,60** |
  | Badge « Indisponible », alerte rouge | 4,5 | 5,34 | **2,39** |
  | Alertes orange, badge « Vide » | 4,5 | 6,83 | **2,89** |
  | Niveau d’une bouteille à 10 % | 4,5 | 8,47 | **3,17** |
  | Icônes actives au repos | 3 | 6,28 | **2,62** |
  | Icône « Retirer » au survol | 3 | 5,37 | **2,43** |
  | Contour de focus | 3 | 7,06 | **2,84** |
  | Contour de la liste des sections | 3 | 3,04 | **1,69** |
  | Contour du bouton « Masqué » | 3 | sans objet | **1,09** |

- 2026-12-23 · Contrôles de cette référence : une ligne visible pâlie à la main est refusée avec les mêmes valeurs. axe ne refuse que `color-contrast`, et seulement dans les lignes pâlies. Les 27 actions (monter, descendre, changer de section, masquer, afficher, retirer) et leurs rechargements donnent l’état attendu. 124 requêtes, aucun HTTP 429.
- 2026-12-23 · `develop` intégré en avance rapide jusqu’à `e493f7bc9f6cc08077f52768b5f56f88c278c7d3`. Il n’apporte que C-85, sans effet sur les éditeurs, `e2e` ou les scripts : la référence reste valable.
- 2026-12-23 · **Correction** (`575bb942`), dans `MenuItemRow` seulement. La ligne masquée perd son opacité. Elle prend le fond `surface` et une bordure pointillée `line-strong`, de même épaisseur. Le contour du bouton « Masqué » passe de `line` à `line-strong`, sinon il resterait sous 3:1. La ligne visible, les textes, les noms accessibles et les actions ne changent pas.
- 2026-12-23 · Valeurs **calculées** après correction, à mesurer : texte 6,00 au moins, icônes 7,00, contours 3,04.
- 2026-12-23 · Tests unitaires : les trois nouveaux échouent sur l’ancien composant, les sept autres passent. Les dix passent après la correction. jsdom ne calcule aucune couleur, ils ne prouvent donc pas le contraste.
- 2026-12-23 · `availability-warnings.spec.ts` complété, sans nouveau parcours ni assertion retirée. La troisième alerte, « Aucune bouteille préférée disponible », est contrôlée partout où passait E-89. Dans l’éditeur, toute la ligne est contrôlée, visible puis masquée, dans les deux langues. Elle est ensuite déplacée, relue après rechargement et affichée de nouveau.
- 2026-12-23 · **`touches` étendu** à `personal-bottle-menu.spec.ts` : ce parcours recharge déjà l’éditeur de bouteilles. L’état masqué s’y vérifie pour environ 4 requêtes, au lieu d’un nouveau parcours. Sa bouteille est maintenant à 10 %, pour contrôler le texte orange du niveau bas. L’invité la voit toujours.
- 2026-12-23 · Aides communes aux deux parcours dans `e2e/support/` : `contrast.ts`, `languages.ts` et `menuEditor.ts`.
- 2026-12-23 · **Quota observé avant changement** : 497 requêtes au plus en Chromium (E-89, `4bdd286c`), soit 3 de marge sous le maximum de 500. Les cocktails créés par une même instance d’`AdminApi` partagent désormais un ingrédient libre. Rien n’est partagé entre tests, et le préfixe « Lime » reste, car `search.public.spec.ts` cherche « lime ».
- 2026-12-23 · **Quota projeté, non mesuré** : 26 requêtes en moins, comptées en exécutant `api.ts` avant et après face à un faux client, et 18 ou 19 en plus, lues dans le code. Total estimé : 489 ou 490. Seule la suite complète le confirmera.
- 2026-12-23 · **Observations hors de cette fiche**, laissées telles quelles. axe ne tranche pas `aria-valid-attr-value` sur un bouton de la page qui porte `aria-controls`. Le contour de la liste des sections d’une ligne visible n’a que 0,04 de marge. En niveaux de gris, le symbole ❌ de « Manquant » se voit à peine, même sur une ligne visible, mais le mot reste lisible.
- 2026-12-23 · Restent à faire, chacun sur accord du coordinateur : mesurer la correction dans un navigateur, vérifier que chacun des deux parcours refuse l’ancien composant, relever le quota de la suite complète, puis lancer `verify.mjs E-94 --full`. Les deux parcours n’ont **pas encore tourné** dans cette version. Aucun critère n’est coché avant.
- 2026-12-23 · Limites : Chromium à 375 px seulement. Ni Firefox, ni WebKit, ni les cartes système (Apéritifs, Digestifs), qui utilisent la même ligne.
