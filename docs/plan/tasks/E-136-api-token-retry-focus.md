---
id: E-136
title: "Garder le focus dans les jetons quand Réessayer disparaît après une lecture réussie"
phase: E
lane: frontend
criticite: moyenne
effort: S
status: review
owner: agent
depends_on: [E-117]
touches: [frontend/src/components/admin/ApiTokenSettings.tsx, frontend/src/components/admin/ApiTokenSettings.open.test.tsx, frontend/src/components/admin/LoadError.tsx, frontend/src/components/admin/LoadError.test.tsx, docs/plan/tasks/D-89-playwright-worktree-reuse.md]
sources: []
branch: fix/E-136-api-token-retry-focus
pr:
---

## Contexte

Dans les [paramètres des jetons](../../../frontend/src/components/admin/ApiTokenSettings.tsx), un échec de lecture permet de réessayer tout en saisissant un nom. Après succès, [QueryError](../../../frontend/src/components/admin/LoadError.tsx) retire l’alerte et son bouton. Ce parcours se déroule sans question de révocation.

## Problème constaté

Dans les quatre témoins de saisie par révision, le focus est sur « Réessayer » avant activation, puis sur le corps du document après succès. La nouvelle saisie est conservée. Il faut 42 appuis sur Tab pour rejoindre le champ du nom. Le témoin en sens inverse après remplacement demande quatre Maj + Tab sur `0788db66`.

Ces distances dépendent du contenu, de la fenêtre et du navigateur. Les observations portent sur la branche de [E-117](E-117-admin-related-queries.md), dès `0788db66` puis sur `17151eba`. Elles ne permettent pas de dater l’apparition du problème sur `develop` ni de situer la perte du focus entre la désactivation du bouton et son retrait.

## Ce qu'il faut faire

1. Dans deux onglets du même contexte privé, commencer une saisie dans les jetons et garder un brouillon des paramètres du site. Retirer ou remplacer la session depuis l’autre onglet. Après retrait, vérifier que « Rouvrir » ne lance aucune lecture sans session, puis rétablir une session.
2. Rouvrir explicitement la section et simuler un 429 sur sa première lecture. Saisir un nouveau nom, rejoindre « Réessayer » au clavier et appuyer sur Entrée. Retenir la réponse, puis répondre avec succès.
3. Observer le focus avant envoi, pendant l’attente et après disparition de la commande. Préserver un parcours clavier local et visible si l’action a laissé le document sans focus utile.

## Critères d'acceptation

- [ ] Après une reprise réussie depuis le clavier, la disparition de « Réessayer » permet de poursuivre dans la section sans retraverser la page.
- [ ] Une réponse tardive ne détourne pas le focus d’un autre champ, d’une autre commande, d’un dialogue ou d’une nouvelle page. Un changement de session ne réactive pas l’ancienne section.
- [ ] La saisie en cours et l’autre brouillon restent intacts dans la même session. Une seule lecture suit le nouvel essai. Aucune écriture ni reprise automatique.

## Tests à ajouter ou adapter

Avec MSW, couvrir une réponse immédiate, une réponse retenue avec déplacement du focus et un nouvel échec qui conserve la possibilité de réessayer. Distinguer une première lecture refusée d’un échec de rafraîchissement avec des lignes encore utilisables. Rejouer au clavier en français et en anglais à 375 px et relever la cible active, sa visibilité et le nombre de tabulations dans les deux sens.

## Points d'attention

Garder la correction locale aux jetons et préserver le comportement des autres alertes. Ne pas imposer de cible à une autre vue. Distinguer ce cas du retour sur « Rouvrir » à la fermeture de la confirmation de révocation et du retour par l’historique de [E-135](E-135-settings-history-after-signout.md). Utiliser des données synthétiques sans conserver de valeur de formulaire ni de secret.

## Journal

- 2026-12-29 — Suivi de E-117 à partir de mesures déjà recueillies sous Chromium sans fenêtre, API simulée et fenêtre de 375 × 812 px. Sur chaque révision, deux langues et deux changements de session, sans écriture. Aucun essai vocal ni mesure sur pile.
- 2026-12-29 — Sur `c52d5a8a`, huit échecs de focus reproduits sous MSW. Sous Chromium 1255 sans fenêtre, après le 429 simulé à la réouverture, Entrée retire le bouton dès le départ de la lecture, sans désactivation préalable. Avec une ligne en cache, la désactivation fait perdre le focus alors que le bouton est encore présent. Dans les deux cas, après succès, le corps du document reste actif. Pour retrouver le nom, il faut 42 Tab ou 4 Maj + Tab.
- 2026-12-29 — Dans `5d4c2ff3`, seuls les jetons indiquent une cible à `QueryError`. L’activation au clavier du bouton actif rend le focus au nom avant la lecture. Aucun déplacement à la réponse, aucun changement de politique de session. Les dix nouveaux cas MSW couvrent aussi la souris, le clic sans focus, un second refus et la ligne encore utilisable.
- 2026-12-29 — 42 parcours par révision, en français et anglais à 375 × 812 px, deux onglets privés du même contexte, données et API simulées. Sur la correction, nom visible dans les 38 attentes et après les 16 succès sans déplacement, à zéro tabulation dans les deux sens. Après un second 429, le nom reste actif et quatre Tab rejoignent « Réessayer ». Les 22 départs vers un champ, une commande, un dialogue, Unités ou une nouvelle session conservent leur cible. La section périmée reste fermée. Les brouillons encore applicables sont conservés. Aucun GET des jetons sans session à la réouverture, un seul par essai explicite, aucune écriture.
- 2026-12-29 — Sur `5d4c2ff3`, six contrôles complémentaires avant, pendant et après reprise sans violation grave ou critique détectée par axe, ni débordement horizontal. Les 3 230 tests frontend passent sous Node 26.15.0, dont 133 sur les jetons et les alertes. Couverture de 99,61 % des lignes, 96,16 % des branches, 99,12 % des fonctions et 99,11 % des instructions, delta de 4/4. Lint, formatage, types, build, CSS et budget public réussis. Vérification du workflow limitée aux simulations. Aucun essai sur pile ni lecteur d’écran.
- 2026-12-29 — Après relecture, les mesures sans écriture ci-dessus concernent un appui simple. Dans une sonde distincte sur API simulée, Playwright envoie deux pressions d’Entrée sans relâchement intermédiaire. Sur `7e0271d9`, le second `keydown` atteint le nom actif avec `repeat: true`. Chromium déclenche alors la soumission implicite dans 18 essais sur 18. Un POST simulé puis un GET de rafraîchissement s’ajoutent au GET de reprise. Le test MSW reproduit le POST.
- 2026-12-29 — Dans `0317d7d0`, le champ du nom annule uniquement l’action par défaut d’Entrée répétée hors composition. Sous Chromium 1255, six essais avant libération, six après réponse retenue et six après réponse immédiate, en français et anglais, après retrait, remplacement ou avec une ligne en cache. Un GET de reprise chacun, aucun POST, aucun panneau de création ni dialogue, deux brouillons préservés. Dans les six témoins distincts avec relâchement puis nouvel appui, une création simulée et une relecture chacune.
- 2026-12-29 — Les 42 parcours à appui simple rejoués sur `0317d7d0` donnent 130 GET des jetons, 274 autres GET et aucune écriture. Le focus passe par `BODY` au moment du blur, puis le nom est actif et visible dans les 38 attentes. Les 22 changements de cible restent respectés sur les trois révisions comparées. Le bouton Créer garde son centre visible après 41 Maj + Tab, bord supérieur à −0,17 px avant et après réponse. Il tient entièrement dans la fenêtre après trois Tab directs. Les six contrôles axe complémentaires passent.
- 2026-12-29 — Sur `0317d7d0`, 3 232 tests frontend réussis sur 191 fichiers, dont 135 ciblés. Couverture de 99,61 % des lignes, 96,16 % des branches, 99,12 % des fonctions et 99,11 % des instructions. Delta de 5/5 depuis `c52d5a8a` et de 1/1 depuis la tête relue. Formatage, lint, types, build et CSS réussis, budget public de 139,87 kB gzip sur 140. Vérification du workflow limitée aux simulations.
- 2026-12-29 — Ciblé local réussi en un passage sur la tête propre `c015b54fd4e6335c31a7c7391197034dc413ee6a` contre la base `c52d5a8a2e30403ff9bd7577594996f536c3d067`. Les 23 commandes passent avec quatre processus Vitest au maximum, 557 tests Node et 3 232 tests frontend. L’alerte npm modérée concerne le verrou frontend antérieur à [D-85](D-85-frontend-semver-audit.md), inchangé depuis cette base. Ce ciblé ne vaut pas validation complète.
- 2026-12-29 — Sur piles isolées, les deux passages Smoke et les 87 exécutions Playwright réussissent, dont `expired-token.spec.ts:147` dans `chromium-main`. Les profils `chromium-main`, `chromium-menus`, `chromium-public` et `mobile` comptent respectivement 465, 188, 344 et 346 appels sur 600. Ces totaux incluent 275 réponses 304 et cinq appels sans réponse. Aucun 429 ni appel hors fenêtre, au moins 135 requêtes de réserve par pile. La sonde de répétition sur API simulée reste distincte de ces parcours.
- 2026-12-29 — Après intégration de C-99 et E-119, le ciblé local réussit en un passage sur la tête propre `87771a825ac5d26ca139cd31845777e26745f200` contre `eb6ac799fd63200c8caab64fef904416740d8243`. Les 23 commandes passent avec deux processus Vitest au maximum, 557 tests Node et 3 283 tests frontend. Sous jsdom et MSW, après un 429 simulé, Entrée répétée déclenche un GET de reprise et aucun POST. À la libération de la requête retenue, les cinq cibles choisies gardent le focus. La livraison après annulation ou démontage reste indémontrée.
- 2026-12-29 — Les deux passages Smoke et les 88 exécutions Playwright réussissent, dont quatre préparations. Les profils `chromium-main`, `chromium-menus`, `chromium-public` et `mobile` comptent respectivement 466, 205, 344 et 344 appels sur 600, dont 273 réponses 304 et quatre appels sans réponse au total. Aucun 429 ni appel hors fenêtre, au moins 134 requêtes de réserve par pile. Le retour à la connexion après 401 dans `expired-token.spec.ts:147` réussit. La sonde Chromium de répétition sur API simulée reste celle de `0317d7d0`. Ce ciblé exclut les contrôles du paquet backend et de qualité, les builds multiplateformes et les commandes frontend dédiées à l’audit, au build, aux budgets et à la couverture.
- 2026-12-29 — Après #502, les 23 commandes du ciblé passent sur `c15bdf711793d3941016ffdcce6efa6bd9a57498` contre `ba821b357f908be485b0fd6468906a153c0b83aa`, sans mesure de couverture. Sous MSW après un 429 simulé, Entrée répétée garde le focus sur le nom avec un GET de reprise et aucun POST. Les dernières sondes clavier Chromium sur API simulée datent de `0317d7d0`. Sur piles, les deux Smoke, 84 parcours et quatre préparations passent. Seuls sept GET concernent les jetons (cinq 200 et deux 304). Huit des neuf connexions réussissent. Le refus en 401 est distinct du GET des unités en 401. En comptant les deux GET mobiles sans réponse amont, il reste respectivement 135, 393, 255 et 254 requêtes sur 600 pour `chromium-main`, `chromium-menus`, `chromium-public` et `mobile`. Aucun 429 ni appel hors fenêtre.
- 2026-12-29 — Après #504, deux ciblés distincts sur `8bb4022f92b252663fdfbf1fa516bc6d6e47623f` contre `6c0ba76efa0b45a32e41fcfca03c8b24d3755929`. Le premier réussit 18 commandes puis échoue à la 19e (cinq essais internes de téléchargement de Chromium 1255, aucun parcours E2E). Le second reprend depuis le début et réussit les 23 commandes, dont 84 parcours et quatre préparations. Sur piles, aucun 429 ni appel sans réponse ou hors fenêtre. Sur 600 requêtes par lancement, il en reste 132 pour `chromium-main` (408 puis 60 appels sur deux fenêtres), 399 pour `chromium-menus`, 254 pour `chromium-public` et 252 pour `mobile`. Huit connexions sur neuf réussissent. Le refus en 401 est distinct du GET des unités en 401. Seuls sept GET concernent les jetons. MSW vérifie Entrée répétée après 429 simulé (un GET, aucun POST). Les sondes clavier Chromium sur API simulée restent celles de `0317d7d0`. Aucun des deux ciblés ne mesure la couverture.
- 2026-12-30 — Relecture du ciblé du 29 décembre après #505 sur `2890aca3a111c770aca2993ff7db8790bd0674eb` contre `6888be57340af791b733588adf2a8c4d8abbfa00`. Les 23 commandes et les 88 exécutions Playwright (84 parcours et quatre préparations) ont réussi sur ce parent. Les 1 363 appels E2E (466 pour `chromium-main`, 207 pour `chromium-menus`, 343 pour `chromium-public`, 347 pour `mobile`) incluent quatre GET sans réponse amont et neuf demandes de connexion, dont huit réussies. Aucun 429 ni appel hors fenêtre. Les deux passages Smoke ont réussi sans mesure de quota. Sous MSW, après un 429 simulé, Entrée répétée conserve le focus sur le nom avec un GET de reprise et aucun POST. Les dernières sondes clavier Chromium sur API simulée restent celles de `0317d7d0`.
- 2026-12-30 — L’échec du téléchargement de Chromium sur `8bb4022f` motive le suivi distinct [D-89](D-89-playwright-worktree-reuse.md) sur la réutilisation des navigateurs dans un même worktree. L’extension de `touches` se limite au dépôt de la fiche D-89 en `todo`, sans modifier les installations ni les contrôles.
