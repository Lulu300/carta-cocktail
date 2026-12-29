---
id: E-143
title: "Empêcher un double clic sur Suivant de confirmer l’import d’une recette"
phase: E
lane: frontend
criticite: haute
effort: S
status: done
owner: agent
depends_on: [E-87]
touches: [frontend/src/components/import/ImportStepConfirm.tsx, frontend/src/components/import/ImportCocktailWizard.test.tsx, e2e/tests/recipe-import.spec.ts]
sources: []
branch: fix/E-143-recipe-import-double-click
pr: 501
---

## Contexte

Dans l’assistant d’import d’une recette sans dépendances, le centre du bouton « Suivant » de l’étape des ingrédients reste dans le rectangle de « Confirmer l’import » une fois le résumé affiché.

## Problème constaté

Sur les builds locaux de `37e0b4c0`, `4c53dfd1` et `72298d4b`, Playwright simule un double clic de souris dans Chromium 1255 sans interface. Le pointeur reste aux mêmes coordonnées, (302, 424) à 375 × 667 et (999, 541) à 1 440 × 900. Le premier clic atteint « Suivant » avec `detail === 1`. Le second atteint « Confirmer l’import » avec `detail === 2`.

Dans chacun des six essais, l’API simulée intercepte un POST vers `/api/cocktails/import/confirm` sans décision distincte sur le résumé. Dans les six témoins, un clic simple sur « Suivant » laisse le résumé affiché avec zéro POST de confirmation. Un clic volontaire sur « Confirmer l’import » avec `detail === 1` envoie alors exactement un POST.

Les essais utilisent une recette synthétique. Ils ne démontrent ni écriture réelle, ni comportement sur écran tactile ou dans un lot.

## Ce qu'il faut faire

Empêcher le second clic du même geste de valider la recette. Conserver la confirmation volontaire à la souris et au clavier, y compris dans un lot.

## Critères d'acceptation

- [x] Le double clic sur « Suivant » laisse le résumé actif sans POST de confirmation.
- [x] Une action volontaire sur « Confirmer l’import » envoie une seule fois les choix affichés, à la souris comme au clavier.
- [x] Ces garanties restent valables pour une recette simple et pour chaque recette d’un lot.

## Tests à ajouter ou adapter

Comparer le double clic aux mêmes coordonnées à un clic simple suivi d’une confirmation distincte, sur ordinateur et à 375 px. Pour une recette seule puis dans un lot, compter les POST de confirmation de la recette courante. Vérifier zéro avant et après le double clic, puis un seul avec les bons choix après confirmation volontaire. Couvrir aussi la navigation et la confirmation au clavier, y compris une touche Entrée répétée sur « Suivant ».

## Points d'attention

- [E-87](E-87-wizard-step-focus.md) traite le focus et la répétition clavier. Le second clic arrive même quand la section du résumé garde le focus. Attendre la fusion d’E-87 avant de modifier les mêmes tests.
- Comparer avec [E-112](E-112-bottle-import-recovery.md). Pour les bouteilles, le double clic sur « Suivant » laisse le focus au résumé sans envoi et le double clic sur l’action de confirmation volontaire ne déclenche qu’un seul envoi. Préserver la reprise après une réponse perdue.

## Journal

- 2026-12-29 — Défaut reproduit pendant E-87, présent dès la base observée `37e0b4c0`. La coordination réserve une fiche séparée pour le double clic. La dépendance à E-87 évite deux modifications simultanées des tests.
- 2026-12-29 — Sur `44400145` après la fusion d’E-87, mesures locales avec données synthétiques, API simulée et Chromium 1255 sans interface à 375 × 667 et 1 440 × 900. Pour la recette seule et chacune des deux recettes du ZIP sans dépendances, le deuxième clic au même point atteint « Confirmer l’import » six fois et déclenche six POST prématurés. Avec les capacités modifiées, il atteint six fois le dialogue et ne déclenche aucun envoi. Un double clic commencé sur la confirmation envoie deux POST dans chacun des douze essais avec réponse retenue.
- 2026-12-29 — Sur `93607a24`, le bouton de confirmation ignore les clics de compteur supérieur à un, comme pour les bouteilles. Le focus reste sur la région nommée d’E-87. Les douze doubles clics sur « Suivant » laissent le résumé actif sans envoi. Sur les 60 passages au résumé, une seule confirmation par décision avec les choix attendus, y compris les capacités de 750 et 800 ml, le double clic volontaire, Entrée et Espace après répétition d’Entrée. Après une réponse perdue simulée, « Réessayer » ramène aux choix sans renvoi. La nouvelle confirmation volontaire envoie le même corps une fois. Le compteur dépend du navigateur et ne garantit pas l’idempotence du serveur.
- 2026-12-29 — Deux tests Vitest échouent avant correction et passent après. Sous Node 26.15.0, les 3 333 tests frontend passent à deux workers, avec 99,62 % des lignes, 96,32 % des branches, 99,14 % des fonctions, 99,18 % des instructions et 1/1 ligne modifiée couverte. Format et types des deux paquets, lint frontend, compilation, CSS et budget public vérifiés (139,87 ko gzip sur 140). Les deux parcours Playwright réutilisent le même aperçu aux deux largeurs. Leurs interactions rejouées en simulation donnent un POST pour la recette seule et trois pour le lot, dont un refus avant actualisation. Aucun appel serveur supplémentaire prévu. Restent la mesure sur piles isolées (au moins 100 requêtes libres sur chacune et aucun 429), les lectures persistées, la validation complète, la PR et la relecture indépendante.
- 2026-12-29 — **Ciblé après intégration de #365.** Sur `7e67ec76` face à `733a3632`, les 23 commandes passent, dont 557 tests Node, 3 333 tests frontend à deux workers, deux passages Smoke et 88 exécutions Playwright. La couverture et le budget ci-dessus datent d’avant cette intégration. Le complet sur la tête définitive et sa relecture restent à consigner dans la PR.
  - **Gestes.** Dans Chromium sur ordinateur, à 375 × 667 puis à la largeur initiale, le double clic sur « Suivant » laisse le résumé nommé visible et focalisé sans nouveau POST de confirmation pour le JSON et les deux recettes du ZIP. Les décisions ont lieu à la largeur initiale. Les cibles et compteurs de clic viennent des simulations à 375 et 1 440 px. Dans ces essais, après Entrée répétée sur « Suivant », Entrée ou Espace sur « Confirmer l’import » envoie une fois. La sélection native de texte observée lors d’E-87 n’a pas été remesurée.
  - **Recettes sur pile.** Un POST de confirmation pour le JSON (201), trois pour le ZIP (201, 400, 201). Après actualisation de la deuxième recette, Entrée répétée sur « Suivant » laisse le total à deux. Entrée sur « Confirmer l’import » le porte à trois. Les deux GET authentifiés répondent 200. Celui du JSON retrouve la bouteille, les catégories, les quantités 3, 1 et 2 et les deux préférences sur la seule deuxième ligne. Celui de la deuxième recette du ZIP retrouve le nouvel homonyme, la catégorie choisie et la réserve de 800 ml. Pour la première, seuls le corps envoyé, le 201 et la progression sont vérifiés, sans GET individuel.
  - **Bouteilles et marges.** À 375 × 812, E-112 vérifie un refus puis un double clic volontaire sur « Confirmer l’import ». Le relais reçoit le 201 avant de couper la réponse au navigateur. La reprise impose un nouvel aperçu. Quatre aperçus, trois confirmations et cinq lectures du stock terminées en 200, une avant le refus et quatre après la perte, dont la dernière après confirmation. Le JSON, le ZIP et E-112 coûtent 19, 32 et 27 appels. Sur les piles `chromium-main`, `chromium-menus`, `chromium-public` et `mobile`, il reste respectivement 134, 395, 255 et 255 appels sur 600. Les journaux nginx ne montrent aucun 429 ni aucune requête sans réponse ou hors fenêtre.
- 2026-12-29 — **PR #501 après intégration de #500.** Sur `18b6cd1b` face à `b1f210bc`, les 23 commandes du ciblé passent, dont 557 tests Node, 3 333 tests frontend, deux passages Smoke et 88 exécutions Playwright. Le JSON, le ZIP et la reprise E-112 passent avec respectivement 19, 32 et 27 appels. Les deux GET de recettes portent toujours sur le JSON et la deuxième entrée du ZIP. Les quatre profils ci-dessus gardent 134, 395, 253 et 256 appels libres sur 600, sans 429 ni requête hors fenêtre. Le total du profil public inclut un GET de menu sans réponse dans le parcours hors ligne. La PR accueillera les résultats du complet et la relecture indépendante de la tête définitive.
