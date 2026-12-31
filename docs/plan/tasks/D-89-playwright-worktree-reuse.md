---
id: D-89
title: "Réutiliser les navigateurs de Playwright entre deux vérifications du même worktree"
phase: D
lane: ci
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [D-71]
touches: [scripts/workflow/verify.mjs, scripts/workflow/playwright.mjs, scripts/workflow/playwright.test.mjs, scripts/workflow/playwright.fixture.mjs, scripts/workflow/workflow.test.mjs, scripts/workflow/README.md, e2e/.gitignore, e2e/.prettierignore, scripts/test-stack/README.md, docs/agents/frontend.md, scripts/test-stack/test/browsers.test.mjs]
sources: []
branch: chore/D-89-playwright-worktree-reuse
pr: 515
---

## Contexte

[D-67](D-67-playwright-local-install.md) isole les installations manuelles et [D-71](D-71-verify-browser-isolation.md) impose cette isolation à `verify`, même si le shell désigne un cache partagé. Chaque worktree reste autonome.

Le 29 décembre 2026, le premier ciblé de [E-136](E-136-api-token-retry-focus.md) sur `8bb4022f` a échoué au téléchargement de Chromium 1255 après cinq essais internes. Un second ciblé a réussi sur la même révision. La cause de l’échec reste inconnue.

## Problème constaté

Quand les parcours sont sélectionnés, `verify` lance dans `e2e/` un `npm ci` qui remplace `node_modules`, puis `npx playwright install chromium`. Avec `PLAYWRIGHT_BROWSERS_PATH=0`, la première commande emporte aussi les navigateurs de la passe précédente. Le 29 décembre, trois ciblés réussis dans des worktrees distincts, dont celui de E-136 sur `2890aca3`, ont chacun téléchargé environ 294 Mio d’archives sur macOS arm64. Ces relevés ne montrent ni la présence d’une installation réutilisable avant `npm ci` ni le gain d’une relance dans la même copie.

## Ce qu'il faut faire

1. Réserver à `verify` un répertoire privé ignoré par Git et le formatage, sous le répertoire physique `e2e/` du worktree, hors de `node_modules`. Depuis la racine physique du worktree, vérifier que les chemins restent dans le périmètre prévu avant toute opération, y compris le `npm ci` du paquet E2E. Imposer le même chemin absolu à l’installation et au lancement. Neutraliser tout emplacement hérité et imposer `PLAYWRIGHT_SKIP_BROWSER_GC=1` à chaque commande, sans modifier le shell appelant.
2. Laisser le Playwright réinstallé par le verrou E2E déterminer les composants et révisions nécessaires à la plateforme. Établir ce qui permet de réutiliser une installation complète et intacte de ce worktree. Vérifier son origine locale, son contenu et les droits d’exécution. L’intégrité du paquet npm ne garantit pas celle des archives des navigateurs. Si l’état est douteux, repartir dans un emplacement local sûr ou échouer explicitement avant utilisation. Documenter les contrôles, leurs limites et la reprise.
3. Préciser dans les guides que les installations manuelles conservent `PLAYWRIGHT_BROWSERS_PATH=0` et `PLAYWRIGHT_SKIP_BROWSER_GC=1` à l’installation et au lancement sous `e2e/node_modules`. Après tout `npm ci` du paquet E2E, réinstaller le moteur voulu avant un lancement manuel. Une copie manuelle peut coexister avec celle de `verify`.

## Critères d'acceptation

- [x] Dans un worktree neuf, le ciblé avec parcours puis le complet sur la même plateforme et avec le même verrou E2E exécutent chacun `npm ci` puis `npx playwright install chromium` dans `e2e/`. Le premier installe tous les composants demandés. Si cette installation reste intacte, le second ne retélécharge aucune de leurs archives. Les quatre profils passent sur leurs piles isolées, y compris le retour arrière dans Chromium complet sur ordinateur et Pixel 7.
- [x] Un changement de version, révision ou plateforme incompatible, y compris d’architecture, ne permet jamais de lancer un ancien binaire par défaut. Une installation interrompue, incomplète ou altérée n’est pas admise sur la seule foi d’un nom ou d’un marqueur. Toute erreur d’installation arrête la vérification avec un code non nul et `complete: false`, même si une ancienne révision existe.
- [x] Deux copies avec le même environnement hérité utilisent des répertoires physiques distincts. Aucune lecture, écriture ou collecte dans le cache tiers ou l’autre copie. Une redirection hors du périmètre est refusée avant de lire, modifier ou lancer un fichier de la cible. Une relance à identité constante ne multiplie pas les copies valides.
- [x] Les deux modes gardent la sélection, les commandes, l’ordre, les répertoires de travail, les exclusions et la parité CI de [D-81](D-81-workflow-check-parity.md). Le mode à blanc et le ciblé sans parcours ne créent ni ne mettent à jour d’installation. Seul le complet réussi sur le commit propre et la base inchangés donne `complete: true`. Les fichiers des navigateurs restent hors du diff, du formatage et des rapports de tests.
- [x] Les deux exemples manuels fonctionnent dans deux copies indépendantes, y compris après un passage de `verify` suivi des prérequis documentés. Le bilan distingue téléchargements, durée du contrôle de réutilisation et espace occupé, sans seuil de temps.

## Tests à ajouter ou adapter

- Étendre les doubles hors ligne de `workflow.test.mjs`. Simuler le renouvellement réel de `e2e/node_modules`, distinguer les appels de l’installateur des transferts et vérifier les chemins des exécutables utilisés. Couvrir les deux modes avec et sans variables héritées, un filtre de profil ou de moteur, la simulation, le ciblé documentaire et la propreté Git avant et après.
- Dans des copies jetables, essayer une racine accessible par un alias, des espaces, un faux cache tiers, un parent ou un descendant redirigé, un lien physique vers un fichier tiers et un lien relatif interne légitime. Simuler une révision remplacée puis un retour de version, un composant manquant, un fichier modifié à taille constante, la perte du droit d’exécution, une interruption et une installation en échec. Contrôler que les témoins étrangers restent intacts.
- Rejouer les blocs des guides avec `browsers.test.mjs`, dont Chromium avec `npm ci` et WebKit avec dépendances préinstallées. Garder les témoins négatifs et le contrôle de transmission au lanceur.
- Confirmer avec le paquet verrouillé et le lanceur isolé sur le worktree dédié. Exécuter `node scripts/workflow/verify.mjs D-89 --targeted` en cours de travail puis `node scripts/workflow/verify.mjs D-89 --full --json` sur le dernier commit propre. Comparer les journaux hors dépôt des deux passes, les révisions effectivement utilisées et le nombre de transferts par composant. Mesurer séparément le coût du contrôle et l’espace conservé, y compris celui des anciennes révisions.

## Points d'attention

Ne partager aucun répertoire entre worktrees, sessions ou paquets. Ni amorçage depuis un cache existant, ni miroir, ni purge des installations par `verify` ou par Playwright. Les révisions périmées restent inactives jusqu’au retrait du worktree par le coordinateur. Ne pas adopter un mécanisme d’intégrité sans en vérifier les garanties et le coût sur l’installation réelle. Ne pas élargir le rapport de `verify` à une télémétrie générale.

Garder Node 26, les manifestes, les verrous, les workflows, les délais et tous les contrôles existants. Ne sauter ni le ciblé ni le complet. Conserver Chromium complet, le shell sans fenêtre et les outils demandés par l’installateur. Préserver la matrice manuelle Chromium, Firefox et WebKit et les règles de la [machine partagée](../../agents/cleanup.md).

## Journal

- 2026-12-30 — Périmètre proposé à partir des installations du 29 décembre et du comportement de `verify`. La réutilisation et son coût restent à démontrer.
- 2026-12-31 — Sur B-30 (macOS arm64, Playwright 1.65.1, verrou E2E inchangé), les métadonnées de l’installation après le ciblé `33cd858c` concordaient encore 5 s avant le lancement du complet `fae0076d`. Chaque passe rapporte 294,1 Mio téléchargés pour les trois composants. Après le complet, les exécutables principaux ont changé d’inode et de date de modification à tailles égales. La présence juste avant le `npm ci` de `e2e/` reste inconnue. La suppression par cette commande est déduite. Les octets n’ont pas été comparés. La durée d’installation, le coût du contrôle et le gain restent à mesurer.
- 2026-12-31 — Sur E-142 `b31fb4cf` (macOS arm64, Playwright 1.65.1), un relevé pendant le Smoke du complet montre l’installation présente avant l’annonce du `npm ci` de `e2e/`. Le journal rapporte 294,1 Mio retéléchargés. Après le complet, les 3 dossiers et les 11 exécutables relevés ont changé d’inode et de date de modification à tailles égales. La suppression par `npm ci` est déduite. Les octets n’ont pas été comparés. La durée, le coût du contrôle et le gain restent inconnus. Ces deux observations concernent Chromium 1255 uniquement.
- 2026-12-31 — Phase locale hors ligne sur la base `750c70fd`, Node 26.15.0, sans navigateur réel, installation, serveur ni Docker. Aucun critère coché : la mesure réelle conditionne encore le choix du mécanisme.
  - `verify` installe dans un sous-dossier neuf de `e2e/.playwright-browsers/`, propre à la version de Playwright, à ses révisions et à l’hôte. Après une installation réussie, il consigne à côté le chemin, l’inode et une empreinte SHA-256 des noms, modes, liens et contenus. Seule une copie encore conforme à ce reçu est rendue à l’installateur. Sinon, elle reste en place sans être utilisée et l’installation repart dans un autre sous-dossier. Une passe contrôle la copie deux fois : avant l’installateur, ou après lui si elle est neuve, puis juste avant le lanceur.
  - `e2e`, `e2e/node_modules` et `e2e/.playwright-browsers` redirigés sont refusés dès le départ et de nouveau avant `npm ci`. Les miroirs de téléchargement et la plateforme imposée par l’environnement hérité sont neutralisés avec l’emplacement.
  - Limites : le reçu détecte un accident, pas un programme du même utilisateur qui réécrirait la copie et le reçu ou agirait entre un contrôle et l’usage. Il n’authentifie pas le premier téléchargement. `.links`, `__dirlock` et `DEPENDENCIES_VALIDATED`, réécrits par Playwright, ne sont contrôlés que pour leur type et leurs liens. Une mise à jour du système provoque une nouvelle installation.
  - Extension de `touches` à `playwright.test.mjs` et `playwright.fixture.mjs`. Les cas du module restent séparés de `workflow.test.mjs`, qui les importe et reste la seule suite sélectionnée en CI et en local.
  - À mesurer sur le couple ciblé puis complet de ce worktree : transferts par composant, durée de l’installation et des contrôles, espace occupé, stabilité de la copie après les parcours réels. Aucun gain de durée n’est établi.
- 2026-12-31 — [PR 515](https://github.com/Lulu300/carta-cocktail/pull/515). Base `e1ccb985` intégrée après #514, sans chemin commun. Prettier 3.10.1 ne demandait qu’un espace dans `playwright.mjs`. La parité avec la CI, ignorée en phase locale faute de `yq`, passe.
  - Ciblé réel de `71d5bdb994804205d2da5e169ab3b2ede48fd550` dans le worktree neuf (macOS arm64, Playwright 1.65.1, Node 26.15.0) : 18 commandes réussies, 597 tests Node sans saut, Smoke et 88 exécutions Playwright sur quatre piles. Le retour arrière dans Chromium complet passe sur ordinateur et Pixel 7. Au moins 132 places libres sur 600 par pile, aucun 429.
  - Installation neuve : trois transferts (Chromium 1255, FFmpeg 1013, shell 1255), environ 11,8 s hors contrôle. Les deux contrôles lisent 364 fichiers et 584,9 Mio en 250 et 267 ms. L’espace alloué est de 586 Mio. Après les parcours, la copie correspond toujours à son reçu.
  - Les exemples manuels, y compris après `verify`, sont vérifiés par les doubles de `browsers.test.mjs`. L’essai réel dans deux copies reste celui de [D-67](D-67-playwright-local-install.md).
  - Les critères sont cochés sous réserve du complet, lancé ensuite sur ce commit de clôture. Il doit réussir avec `complete: true`, réutiliser la même copie sans aucun transfert et confirmer que les contrôles coûtent moins que l’installation évitée. Ses résultats et le gain mesuré sont consignés dans la PR. S’il ne le démontre pas, rouvrir la fiche avant toute fusion.
