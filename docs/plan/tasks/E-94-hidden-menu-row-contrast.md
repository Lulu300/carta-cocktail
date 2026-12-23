---
id: E-94
title: "Rendre lisible une ligne masquée de l’éditeur de menu"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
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

- [x] Tous les textes d’une ligne masquée ont un contraste d’au moins 4,5:1, mesuré dans un navigateur : nom, badge, alertes rouge et orange, section et bouton de visibilité.
  - Preuve : 6,00 au moins pour les cocktails et 6,28 pour les bouteilles, mesurés sur `72167d53`. Limite : Chromium à 375 px, sans les cartes système.
- [x] Les icônes de ses boutons actifs ont un contraste d’au moins 3:1.
  - Preuve : 7,00 au repos et 6,03 au survol. Limite : mesurées par ce seul relevé, pas par les parcours durables.
- [x] axe ne signale aucune violation sérieuse ou critique sur l’éditeur avec une ligne masquée, pour une carte de cocktails et une carte de bouteilles, en anglais et en français, sans filtrer `color-contrast`.
  - Preuve : aucune violation dans les quatre cas, et les deux parcours le vérifient à chaque lancement. Limite : un point d’axe reste indéterminé hors des lignes, voir le Journal.
- [x] Le même contrôle échoue sur le code d’avant la correction.
  - Preuve : avec l’ancien composant, les deux parcours échouent sur la ligne masquée, pour `color-contrast` seulement. Limite : ils s’arrêtent à ce premier échec.
- [x] Une ligne masquée se distingue d’une ligne visible autrement que par la couleur seule.
  - Preuve : bordure tiretée et mot « Masqué », visibles sur les captures en niveaux de gris.
- [x] Masquer, afficher, déplacer, retirer et changer de section fonctionnent comme avant, et l’état est conservé après rechargement.
  - Preuve : 27 étapes sur 27 dans l’état attendu, dont 8 rechargements. Limite : le contraste n’a pas été mesuré de nouveau après chaque étape.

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
- 2026-12-23 · Restent à faire, chacun sur accord du coordinateur : mesurer la correction dans un navigateur, vérifier que chacun des deux parcours refuse l’ancien composant, relever le quota de la suite complète, puis lancer `verify.mjs E-94 --full`. Au moment de ces contrôles légers, les deux parcours n’avaient **pas encore tourné** dans cette version et aucun critère n’était coché.
- 2026-12-23 · Limites : Chromium à 375 px seulement. Ni Firefox, ni WebKit, ni les cartes système (Apéritifs, Digestifs), qui utilisent la même ligne.
- 2026-12-23 · **Mesures après correction** sur `72167d53da33e2be341cb61872fde1f34a9d9148`, base `e493f7bc9f6cc08077f52768b5f56f88c278c7d3`, une seule exécution sur une pile isolée. Même méthode, même navigateur et même version d’axe que la référence : Chromium 159.0.8154.6 sans interface, 375 × 812 px, axe-core 4.14.1. Valeurs identiques en anglais et en français, plus faible valeur des cinq lignes masquées.

  | Élément | Minimum | Masquée avant | Masquée après |
  |---|---:|---:|---:|
  | Nom | 4,5 | 4,23 | 14,18 |
  | Liste des sections | 4,5 | 4,23 | 12,72 |
  | Bouton « Masqué » | 4,5 | 2,60 | 7,00 |
  | Badge « Indisponible », alerte rouge | 4,5 | 2,39 | 6,00 |
  | Alertes orange, badge « Vide » | 4,5 | 2,89 | 7,70 |
  | Niveau d’une bouteille à 10 % | 4,5 | 3,17 | 9,44 |
  | Autres textes d’une bouteille, dont « ×2 » | 4,5 | 2,60 | 6,28 |
  | Icônes actives au repos | 3 | 2,62 | 7,00 |
  | Icône « Retirer » au survol | 3 | 2,43 | 6,03 |
  | Contour de focus | 3 | 2,84 | 7,87 |
  | Contour de la liste des sections | 3 | 1,69 | 3,04 |
  | Contour du bouton « Masqué » | 3 | 1,09 | 3,39 |
  | Contour de la ligne | 3 | 1,09 | 3,39 |

- 2026-12-23 · axe ne signale aucune violation sur les deux éditeurs avec des lignes masquées, dans les deux langues. Il en signalait 26 pour les cocktails et 15 pour les bouteilles. Une ligne visible pâlie à la main est toujours refusée, avec les mêmes valeurs qu’à la référence. Les lignes visibles n’ont pas changé.
- 2026-12-23 · **Les 27 étapes donnent l’état attendu**, 14 pour les cocktails et 13 pour les bouteilles : 2 ouvertures, 17 actions (masquer, afficher, monter, descendre, changer de section, retirer) et 8 rechargements. Aucun débordement à 375 px. Les 16 captures, en couleur et en niveaux de gris, ont été relues : le tireté et le mot « Masqué » suffisent à reconnaître la ligne.
- 2026-12-23 · **Contrôle négatif** sur le même commit, avec le seul `MenuItemRow.tsx` de `e493f7bc`. Chacun des deux parcours accepte la ligne visible dans les deux langues, puis échoue au premier contrôle de la ligne masquée, pour `color-contrast` seulement : 18 éléments dans `availability-warnings.spec.ts`, 5 dans `personal-bottle-menu.spec.ts`. Un parcours s’arrête à son premier échec : la suite n’est donc pas éprouvée contre l’ancien composant.
- 2026-12-23 · **Quota de la suite complète**, CI de `72167d53` : 488 requêtes en Chromium, dont une sans réponse, pour 30 parcours, et 203 en mobile pour 14 parcours. Il reste donc 112 requêtes libres sur 600 en Chromium, 12 de plus que la réserve de 100. L’estimation était de 489 ou 490. À ne pas confondre avec les essais partiels de cette fiche : 124 requêtes pour chaque relevé, 52 pour le contrôle négatif arrêté aux refus.
- 2026-12-23 · Limites : Chromium à 375 px seulement. Contrastes mesurés une fois les lignes masquées, pas de nouveau après les déplacements ni les rechargements. Les menus déroulants du système et les cartes système (Apéritifs, Digestifs) ne sont pas mesurés. Les parcours durables contrôlent les textes et le style tireté, pas le contraste des icônes ni des contours, que seul ce relevé mesure.
- 2026-12-23 · `develop` à `5d976fbedf1c9bef0e7237fe89c9b97d689021aa` (#408 et #410) intégré par le commit de fusion `c81ba0755bfaa90213b1bdaee65a2e90de3ac224`, sans conflit ni fichier en commun. Les éditeurs, leurs composants, `index.css`, `e2e` et le lanceur sont identiques à ceux de `72167d53`. Seul `generated.ts` change, pour des types de l’import. Les textes existants des deux langues ne changent pas non plus : les mesures restent valables. CI de ce commit : 486 requêtes en Chromium et 200 en mobile, aucune sans réponse, aucun 429.
- 2026-12-23 · `verify.mjs E-94 --targeted` sur `c81ba0755bfaa90213b1bdaee65a2e90de3ac224`, arbre propre : 23 commandes réussies, 2 329 tests du frontend, 384 tests Node, Smoke, 30 parcours en Chromium et 14 en mobile, aucun test ignoré. Requêtes : 493 en Chromium et 200 en mobile, aucune sans réponse, aucun 429. Les deux parcours de cette fiche en envoient 38 (cocktails) et 29 (bouteilles). Le total de Chromium varie d’un lancement à l’autre : 486 en CI sur le même commit. La marge sous la limite de 500 n’est donc que de 7 dans cet essai.
- 2026-12-23 · Clôture : ce commit ne change que cette fiche. `verify.mjs E-94 --full` sera lancé sur ce commit, qui sera aussi relu de façon indépendante. Les deux bilans seront consignés dans la PR.
