---
id: E-144
title: "Regagner de la marge sur le JavaScript initial des invités après E-96"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [E-96]
touches: [frontend/src/App.tsx, frontend/src/App.test.tsx, frontend/src/components/layout/AdminLayout.tsx, frontend/src/components/layout/AdminLayout.test.tsx, frontend/src/i18n/bundles.test.ts, frontend/src/i18n/admin.ts, frontend/vite.config.ts, docs/agents/frontend.md]
sources: ["14-audit.md §S1", "14-audit.md §Accords"]
branch: feature/E-144-public-js-headroom-after-menu
pr: 508
---

## Contexte

Sur une construction locale de [E-96](E-96-menu-names-cut.md) à `5bd8b9f349ea44138b9a46d95c08ecaefc743ca6` sur `70f932683119772d68df6378ab96bcdbed842022`, les six scripts initiaux totalisent 139 920 octets gzip au niveau 9, calculés fichier par fichier, soit 80 octets de marge. Refaire la mesure après intégration de E-96.

## Problème constaté

Les pages admin se chargent à la demande. Dans le seul fichier d’entrée de cette construction, la table de préchargement Vite contient 73 références de fichiers. Parmi leurs indices, 51 apparaissent uniquement dans les listes de préchargement des pages admin déclarées dans [App](../../../frontend/src/App.tsx). Ce comptage ne mesure ni le nombre de requêtes ni le gain d’une version fonctionnelle. Le découpage et les empreintes peuvent changer.

## Ce qu'il faut faire

Essayer en priorité de déplacer le registre des pages dans [AdminLayout](../../../frontend/src/components/layout/AdminLayout.tsx), déjà chargé avec les messages avant la page choisie. Garder une seule définition des chemins. Comparer les résultats avant de retenir une solution. Si le gain est incertain ou le comportement change, consigner les essais et laisser le produit inchangé.

## Critères d'acceptation

- [x] Pour toute modification retenue, le gain dépasse la variation observée entre constructions. La PR donne les SHA, poids par script, totaux et marge minimale sous le plafond inchangé de 140 000 octets gzip niveau 9.
- [x] Aucune requête supplémentaire ni nouvelle étape séquentielle à froid ou en navigation. Les pages admin restent chargées individuellement, hors entrée invitée et précache.
- [x] Les accès directs, paramètres, gardes de session et d’iframe, erreurs, retours après connexion et brouillons restent fonctionnels. La carte et la recette se rouvrent hors ligne et se rafraîchissent à la reconnexion.

## Tests à ajouter ou adapter

Depuis `frontend`, comparer au moins deux constructions propres avant et après sur la même base avec les mêmes versions sous Node 26. Lancer `npm run build -- --sourcemap hidden` puis `node ../.github/scripts/bundle-budget.mjs dist 140`. Le contrôle additionne les gzip individuels de l’entrée et des modules préchargés. Comparer aussi le graphe émis, le CSS, le précache et les traces réseau à froid et à chaud.

Adapter les tests de routage et de séparation des messages. Vérifier que `/admin/nope` garde son URL et affiche la 404 publique. Avec le vrai cadre admin, tester la création et l’édition de cocktails, `/admin/menus/42/bottles`, un import lent ou en échec et les messages avant rendu. Rejouer sur piles isolées les parcours invités, admin, historique, brouillons et [hors ligne](../../../e2e/tests/offline.public.spec.ts).

## Points d'attention

Préserver les contrats et caches de [C-79](C-79-public-performance-baseline.md), les contrôles de [E-108](E-108-public-js-headroom.md) et les clés de [E-138](E-138-public-query-keys.md). Écarter le remplacement du détecteur de langue. Conserver les dépendances et la détection actuelles.

## Journal

- 2026-12-29 — Proposition issue de l’étude du chargement invité pendant E-96. Gain à établir sur la base intégrée.
- 2026-12-29 — Départ de `6888be57`, après #505. Points d’attention lus, aucune décision humaine nécessaire. Le registre des pages passe dans `AdminLayout`, qui le transmet par le contexte de son `Outlet`. `App.tsx` garde la seule définition des chemins, chacun associé à un identifiant de page vérifié par TypeScript. Un seul `Routes`, aucun import intermédiaire. `/admin/nope` donne toujours la 404 publique sans charger le cadre.
- 2026-12-29 — Node 26.15.0, `npm run build -- --sourcemap hidden`, deux constructions propres de `6888be57` puis deux de `09b4bbdc`, sorties identiques deux à deux hors cartes de sources. Les six scripts initiaux passent de 139 972 à 138 587 octets gzip niveau 9, soit 1 385 gagnés et une marge de 1 413 au lieu de 28. L’entrée passe de 25 491 à 24 096. Les cinq autres pèsent 648, 80 620, 7 941, 19 948 et 5 334 octets, au lieu de 648, 80 614, 7 939, 19 947 et 5 333. En retirant au sort 300 fois les empreintes de fichiers, le total varie de 33 octets avant et de 25 après, avec une marge minimale simulée de 1 408.
- 2026-12-29 — CSS initial inchangé à 13 930 octets, précache des mêmes 20 fichiers, de 306 091 à 304 706. La distribution compte 191 fichiers JavaScript au lieu de 196, cinq petits modules partagés rejoignant le cadre. Le cadre et les messages passent de 46 167 à 46 867 octets, moins que le gain de l’entrée.
- 2026-12-29 — Chromium 1255 sans interface, distribution et API simulée sur un port local, avant et après. À froid, neuf scripts pour chaque page invitée des deux côtés, un de moins sur la connexion et cinq de moins sur chacune des quatorze adresses admin ouvertes directement. Même nombre d’étapes successives, mêmes appels API, aucun fichier nouveau. À chaud, aucun script redemandé au serveur. La navigation interne charge les mêmes fichiers en une étape. Onze parcours passent sur les deux versions, dont 404, 401, 429, iframe, retour après connexion avec paramètres et fragment, import lent ou en échec, brouillon et réouverture hors ligne.
- 2026-12-29 — `App.test.tsx` utilise désormais le vrai cadre. Ses tests de comportement passent aussi sur l’ancien produit. Seuls y échouent les deux contrôles de structure adaptés, dont celui de `bundles.test.ts` qui interdit la liste des pages admin dans le premier chargement. Lint, formatage et types réussis. Couverture à deux workers sur `09b4bbdc`, 3 367 tests dans 194 fichiers, 99,72 % des lignes, 96,32 % des branches et 18 lignes modifiées sur 18.
- 2026-12-29 — Relecture locale de `84e7f0e2`, un constat mineur. Extension de `touches` à `vite.config.ts`, `i18n/admin.ts` et `docs/agents/frontend.md`, dont les explications situaient encore les pages admin et leurs listes de préchargement dans `App.tsx` et l’entrée. Commentaires et guide seulement, aucune logique modifiée. Le guide indique où déclarer une page et son adresse. Les neuf scripts invités cités plus haut sont ceux de `/assets/`. `theme-init.js`, inchangé et hors budget, s’y ajoute.
- 2026-12-29 — Reprise avec les vérifications réelles `--targeted` puis `--full`, qui rejoueront les parcours sur piles isolées, la PR, la CI et la relecture indépendante. Les critères restent ouverts jusque-là. Refaire la mesure si la base avance.
- 2026-12-30 — PR #508 sur `6888be57`. La contre-lecture de `e6ede663` confirme la correction des explications. Deux constructions de cette tête donnent les mêmes 220 fichiers hors cartes de sources que `09b4bbdc`, avec 138 587 octets pour les six scripts du budget, hors `theme-init.js`. Les 116 tests ciblés du routage, du cadre et des traductions passent. La couverture et les onze parcours simulés du 29 restent ceux de `09b4bbdc`.
- 2026-12-30 — Sur `e6ede663`, les 23 commandes du ciblé à deux workers passent, dont 3 367 tests frontend, les deux passages Smoke et 88 exécutions Playwright sur quatre piles isolées. Les parcours publics vérifient la réouverture hors ligne et le rafraîchissement après reconnexion sur ordinateur et mobile. Dans l’ordre principal, cartes, public et mobile, 467, 205, 345 et 348 départs API, connexions et deux requêtes mobiles sans réponse comprises. Au moins 133 places libres sur 600, aucun 429 ni départ hors fenêtre. Piles libérées. La PR consigne la validation complète, la CI et la relecture de la tête de clôture.
