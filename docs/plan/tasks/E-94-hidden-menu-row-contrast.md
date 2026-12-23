---
id: E-94
title: "Rendre lisible une ligne masquée de l’éditeur de menu"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-89]
touches: [frontend/src/components/admin/menus/MenuItemRow.tsx, frontend/src/components/admin/menus/MenuItemRow.test.tsx, e2e/tests/availability-warnings.spec.ts, e2e/support/]
sources: []
branch:
pr:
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
