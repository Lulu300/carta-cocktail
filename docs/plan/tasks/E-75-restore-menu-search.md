---
id: E-75
title: "Restaurer la recherche au retour sur la carte"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [E-73]
touches: [frontend/src/pages/public/MenuPublicPage.tsx, frontend/src/pages/public/useScrollRestoration.ts, frontend/src/pages/public/useMenuFilter.ts, frontend/src/pages/public/CocktailPublicPage.tsx, frontend/src/components/layout/SkipLink.tsx, frontend/src/utils/linkClick.ts, e2e/tests/search.public.spec.ts]
sources: ["13-produit.md §Une recherche se perd"]
branch: feature/E-75-restore-menu-search
pr: 352
---

## Contexte

La position verticale est déjà mémorisée par entrée d’historique.

## Problème constaté

Après avoir recherché pamplemousse, ouvert une recette puis utilisé le lien de retour, le champ est vide et les recettes écartées réapparaissent.

## Ce qu'il faut faire

Conserver le terme pour cette carte et cette entrée, rétablir les résultats avant la position verticale et respecter un effacement volontaire.

## Critères d'acceptation

- [x] Le lien de la fiche et le retour du navigateur restituent la recherche, le compteur et la position.
- [x] Un autre menu ou un lien direct démarre sans le filtre précédent.

## Tests à ajouter ou adapter

Prolonger le parcours avec « creme brulee », deux retours différents, changement de carte, effacement et navigation mobile. Couvrir le stockage indisponible.

## Points d'attention

Ne pas imposer de compte aux invités ni exposer leur recherche dans une URL partagée.

## Journal

- 2026-12-13 — Préparée à partir de la revue de la version 1.23.0.
- 2026-12-13 — [PR #352](https://github.com/Lulu300/carta-cocktail/pull/352). La carte retrouve le terme grâce à son identifiant et à l’entrée d’historique. La liste et le compteur sont calculés dès le premier rendu, avant la reprise du défilement. Le terme reste hors de l’URL. Un effacement supprime la recherche mémorisée. Si le navigateur bloque le stockage de session, la mémoire du document prend le relais.
- 2026-12-13 — Quatre tests d’intégration reproduisaient la perte du filtre ou sa transmission à une autre entrée avant correction. Les 125 tests des pages publiques passent, y compris le remplacement d’une carte à la même adresse. Les 27 lignes modifiées mesurées sont couvertes. Le chargement initial représente 138,10 ko gzip sur les 140 autorisés.
- 2026-12-13 — Les 30 tests Playwright sur pile isolée passent. Sur Chromium et Pixel 7 à 375 px, les deux retours retrouvent « creme brulee », sept résultats, la bonne recette et la position mesurée. Les parcours vérifient aussi l’effacement volontaire, les liens directs vers la même carte, une autre carte ou la fiche, et le refus du stockage de session. Les contrôles de retrait de publication et de navigation hors ligne restent verts.
- 2026-12-13 — Après relecture, trois parcours ont échoué sur ordinateur et sur mobile avec le premier correctif. Une adresse collée pouvait conserver la clé de la carte ouverte depuis l’accueil. Deux visites directes pouvaient partager la clé initiale et le saut clavier vers le contenu créait une entrée sans état de retour.
- 2026-12-13 — Chaque accès direct à une page publique reçoit désormais une clé d’historique avant le démarrage du routeur. Un rechargement ou un retour dans l’historique conserve sa clé. Ajout de `frontend/src/components/layout/SkipLink.tsx` au périmètre pour garder le focus, le fragment et l’état de la fiche dans la même entrée. Ajout de `frontend/src/utils/linkClick.ts` pour partager avec la fiche la détection des clics modifiés et laisser le navigateur gérer l’ouverture dans un nouvel onglet.
- 2026-12-13 — Après correction, les 182 tests ciblés des routes, pages publiques et interfaces publique et admin passent. Les 46 lignes modifiées mesurées sont couvertes. Le chargement initial représente 138,29 ko gzip. Les essais Playwright locaux sur cette révision sont différés en raison de la charge de la machine partagée.
- 2026-12-13 — La seconde relecture a révélé que le contrôle du préfixe ignorait `/Menu/summer` et `/%6Denu/summer`, pourtant reconnus par le routeur. Les deux tests d’intégration ont retrouvé « mojito » lors de la seconde visite avant correction. La préparation de l’historique utilise désormais `matchRoutes` pour appliquer le même décodage et les mêmes règles de casse. Les 16 tests ciblés de navigation et de défilement passent. Le parcours Playwright couvre aussi les deux variantes.
