---
id: E-110
title: "Conserver le brouillon de carte après un échec de relecture"
phase: E
lane: frontend
criticite: haute
effort: S
status: done
owner: agent
depends_on: []
touches: [frontend/src/components/admin/menus/MenuEditorLayout.tsx, frontend/src/components/admin/menus/MenuEditorLayout.test.tsx, frontend/src/components/admin/menus/MenuInfoForm.tsx, frontend/src/components/admin/menus/useMenuMutation.ts, frontend/src/queries/menus.ts, frontend/src/pages/admin/MenuEditPage.tsx, frontend/src/pages/admin/MenuBottleEditPage.tsx, frontend/src/pages/admin/MenuEditPage.test.tsx, frontend/src/pages/admin/MenuBottleEditPage.test.tsx, frontend/src/i18n/locales/admin/, e2e/tests/publish-menu.spec.ts]
sources: ["14-audit.md §V4", "14-audit.md §S2"]
branch: feature/E-110-menu-refetch-draft
pr: 431
---

## Contexte

La composition est enregistrée immédiatement. Le formulaire d’informations garde séparément les changements en attente.

## Problème constaté

Après retrait d’un cocktail, un 429 ou l’épuisement des tentatives démonte le formulaire. Le nouvel essai rétablit la description enregistrée et perd le brouillon.

## Ce qu'il faut faire

Distinguer erreur initiale et échec de rafraîchissement comme dans `CocktailForm`. Conserver l’éditeur monté avec les données de la même carte et une alerte traduite proposant de relire. Distinguer une carte absente d’une panne transitoire.

## Critères d'acceptation

- [x] Le texte non enregistré survit à la panne puis à la reprise dans les deux éditeurs, sans envoi implicite.
- [x] Aucune seconde suppression ni remise à zéro de la file. Un nouvel identifiant ne récupère pas le brouillon précédent.
- [x] Sans données, une erreur récupérable permet une nouvelle lecture. Une carte absente est signalée clairement.

## Tests à ajouter ou adapter

Faire échouer la relecture avec un 429, trois 500, puis trois coupures. Comparer avec un 500 suivi d’un succès et une pause hors ligne. Contrôler les corps envoyés, le champ après reprise, le 404 et le changement de carte. Rejouer le retrait au navigateur.

## Points d'attention

Conserver les protections de la file de mutations. C-76 traite le conflit entre clients, V6 la sortie volontaire.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V4, S2).
- 2026-12-25 — Extension de `touches` au test adjacent `MenuEditorLayout.test.tsx` pour rejouer une seule série de pannes dans les deux pages avec la politique de réessai de l’application et MSW. Sur `2cd042ea`, dans les deux éditeurs, le 429, les trois 500 et les trois coupures démontent le champ après le retrait. Réessayer remplace « Draft » par « Saved » dans les six cas. Le premier 500 récupéré et la pause hors ligne conservent le texte. Le 404 affiche la même erreur qu’une panne.
- 2026-12-25 — Phase 1 locale sur la même base. Dans les six cas, le champ reste monté et contient « Draft » pendant la panne et après la reprise. Un seul PUT de composition pour le cocktail ou POST de retrait pour la bouteille, sans champ d’informations. Réessayer ne fait que relire. Le changement de carte, même déjà en cache, change le formulaire. Sans données, la panne initiale propose une nouvelle lecture. Un 404 remplace la carte en cache par une absence confirmée pour qu’une panne ultérieure ne rouvre pas l’éditeur. Aucun changement de contrat HTTP.
- 2026-12-25 — Sur la carte système, après exclusion et 429, une relecture retardée ne rétablit pas les bouteilles et ne coupe pas la file. Le masquage de la bouteille restante précède l’enregistrement explicite des informations, sans envoi du slug verrouillé. Dans le dialogue de section, un 409 suivi d’un 429 conserve le nom saisi et le focus sur le bouton d’acquittement. Le refus reste unique et l’alerte de relecture en français est disponible après fermeture. Les conflits entre clients et la sortie volontaire restent hors périmètre.
- 2026-12-25 — Node 26.15.0, trois processus Vitest au maximum. 153 tests ciblés dans 7 fichiers et 2 437 tests frontend dans 163 fichiers réussis. Couverture de 99,64 % des lignes, 96,01 % des branches, 98,69 % des fonctions et 99,18 % des instructions. Estimation sur le diff local avec `delta-coverage-lib.mjs`, 9/9 lignes modifiées couvertes. Le calcul officiel attend le commit final. Les 126 tests Node sélectionnés hors Docker, le plan, le lint frontend, le typage et le formatage frontend et E2E, l’audit de production frontend, le build et les contrôles CSS et JS passent. Le chargement invité passe de 137 806 à 137 813 octets gzip pour 8 fichiers JS, marge de 2 187 octets. Le précache garde 22 entrées sans code d’administration.
- 2026-12-25 — Mesures avant et après selon la règle TypeScript de `scripts/quality/inspect.mjs`. Aucun nouveau score supérieur à 10. Les tests de page réutilisent leurs serveurs simulés pour les cas propres à la file et au dialogue. Le test adjacent regroupe les 16 cas communs pour éviter leur duplication.

| Fichier | Lignes avant → après | Complexité maximale avant → après |
| --- | ---: | ---: |
| `MenuEditorLayout.tsx` | 116 → 130 | 4 → 7 |
| `menus.ts` | 12 → 24 | 1 → 3 |
| `useMenuMutation.ts` | 164 → 164 | 3 → 3 |
| `en.json` et `fr.json` chacun | 998 → 1 000 | — |
| `MenuEditorLayout.test.tsx` | 0 → 194 | — → 3 |
| `MenuEditPage.test.tsx` | 475 → 509 | 3 → 3 |
| `MenuBottleEditPage.test.tsx` | 1 042 → 1 084 | 4 → 4 |
| `publish-menu.spec.ts` | 58 → 107 | 2 → 3 |

- 2026-12-25 — L’aperçu `verify.mjs E-110 --targeted --dry-run --frontend-workers 3` ne signale aucun chemin hors périmètre. Aucun moteur Docker ni navigateur utilisé. Parcours Chromium anglais préparé à 375 × 667 avec trois 500 simulés sur les seules relectures automatiques. La dernière mesure de E-109 sur le profil principal laissait 207 requêtes sur 600. Mesurer le nouveau coût sur une pile isolée en gardant au moins 100 requêtes libres. Restent les parcours natifs, le contrôle ciblé effectif et la vérification complète du commit final.
- 2026-12-25 — Comparaison sur les trois fichiers de tests d’éditeur. Une sonde Vitest charge les cinq fichiers applicatifs et de traduction depuis `2cd042ea` puis depuis l’arbre corrigé. Les assertions sur le champ et l’alerte laissent la sonde aller jusqu’à la reprise. Les premières mesures, perturbées par la réutilisation des modules transformés et par des assertions non bloquantes dans les attentes, sont écartées. Cache de transformation désactivé et attentes d’origine conservées, 59/71 sur le témoin et 71/71 après correction. Les douze échecs du témoin concernent les six pertes, les quatre cas de 404, la relecture tardive et le refus dans le dialogue de section. Les tests de changement d’identifiant, de reprise automatique et de pause hors ligne passent dans les deux versions.
- 2026-12-25 — Sur `5e01f323`, base `2cd042ea`, profil Chromium principal seul 26/26. À 375 × 667, la pile isolée crée puis sert la carte. Le navigateur envoie un seul PUT de retrait avec `{"cocktails":[]}` et reçoit 200. Playwright simule les trois 500 des GET suivants pour cette carte uniquement. Le texte reste dans le champ et le cocktail reste retiré. Réessayer obtient un GET 200 de la pile, composition vide et description nulle. Le brouillon reste présent sans enregistrement du formulaire. Largeur et axe passent. Le parcours coûte 13 requêtes au serveur dont 4 de préparation et 9 du navigateur, toutes avec réponse. La pile totalise 404 requêtes dont 2 sans réponse sur d’autres parcours, soit 196 libres sur 600. Le 429 est simulé uniquement dans les tests de composants. Le parcours matriciel existant est inchangé.
- 2026-12-25 — Vérification ciblée de `5e01f323` réussie sur arbre propre, 23 commandes, aucun chemin hors périmètre, 496 tests Node et 2 437 tests frontend, Smoke avec les deux UID. Les trois piles Chromium principal, public et mobile passent 26/26, 14/14 et 14/14. Respectivement 403, 201 et 201 requêtes, 197, 399 et 399 libres, aucune sans réponse. Même coût de 13 pour le nouveau parcours. Aucun 429 sur les quatre piles Playwright. Les mesures séparées de couverture, budget, précache et complexité confirment celles de la phase 1, avec 9/9 au contrôle différentiel sur commit. PR #431 ouverte vers `develop` avec le label `fix`. Vérification complète et relecture indépendante à reporter dans la PR après actualisation de la base.
- 2026-12-25 — Avis intermédiaire sur `fdf853ff`. Dans les deux éditeurs, MSW refuse la création sur A (409) puis sa relecture (429). Avec le même `QueryClient` et le même routeur, un retour direct par l’historique vers B de même type déjà en cache efface le refus mais conserve la fenêtre et « Summer drinks ». Une sonde confirme que Créer renvoie ce nom à B. Six échecs sur 77 tests avant correction, dont quatre avec réponse tardive de A (201 ou 409).
- 2026-12-25 — La clé de carte porte désormais sur tout `MenuEditorLayout` dans les deux pages. Sur A, la panne conserve le nom et le focus sur l’acquittement du refus. Sur B, aucune fenêtre ni erreur héritée, aucune lecture initiale, aucun envoi à vide. Seule la nouvelle saisie « Winter drinks » part dans l’unique POST de B, suivi d’une lecture. Une réponse tardive de A invalide uniquement sa propre carte et laisse le brouillon de B intact. Les files par carte restent inchangées.
- 2026-12-25 — Après libération du GET retardé, le test de la carte système contrôle l’annulation de la requête, le compteur d’écritures du cache et le masquage de Lillet avant de laisser répondre la mutation. Dans un essai local sans annulation, l’ancien contrôle final passe et le nouveau échoue. Le test passe à nouveau avec l’annulation rétablie.
- 2026-12-25 — Contrôles locaux sur `fdf853ff` corrigé, Node 26.15.0. Les 77 tests des trois fichiers et les 2 443 tests frontend de 163 fichiers passent, avec 99,64 % des lignes, 96,01 % des branches, 98,69 % des fonctions et 99,18 % des instructions. Aucune instruction mesurable sur les seules lignes de cette correction, 9/9 sur le diff local depuis `2cd042ea`. Formatage, lint, typage, build et contrôles JS et CSS réussis. Huit fichiers JS invités passent de 137 813 à 137 798 octets gzip pour 140 000 autorisés. Précache inchangé à 22 entrées (617,51 Kio), sans code d’administration. Les contrôles ciblés du dépôt, le navigateur, la vérification complète et la relecture restent à renouveler après actualisation de la base.
- 2026-12-25 — Mesures de la correction par rapport à `fdf853ff`. Les six cas de navigation partagent le même montage des deux éditeurs. Le test de masquage réutilise le serveur et les réponses suspendues de la page bouteilles. Les scores maximaux restent sous le seuil de 10.

| Fichier | Lignes avant → après | Complexité maximale avant → après |
| --- | ---: | ---: |
| `MenuEditorLayout.tsx` | 130 → 129 | 7 → 7 |
| `MenuEditPage.tsx` | 127 → 128 | 2 → 2 |
| `MenuBottleEditPage.tsx` | 233 → 234 | 4 → 4 |
| `MenuEditorLayout.test.tsx` | 194 → 293 | 3 → 3 |
| `MenuBottleEditPage.test.tsx` | 1 084 → 1 097 | 4 → 4 |

- 2026-12-25 — Clôture après correction de l’avis intermédiaire de la PR #431. Les témoins locaux restent rattachés à `2cd042ea` pour la perte de description et à `fdf853ff` pour la fuite du nom de section. Le formatage frontend et E2E laisse les fichiers du correctif inchangés. Correctif enregistré dans `5a232f53`, puis intégration de `6701ecc4` dans `739ff177`. Sur cette paire, 77/77 tests d’éditeur, y compris les réponses tardives et le masquage intermédiaire de Lillet. Aucun changement de contrat, de migration ou d’action à prévoir à la mise à niveau.
- 2026-12-25 — Sur `739ff177`, Chromium principal seul 26/26, 399 requêtes et 201 libres. À 375 × 667, retrait réel par un PUT 200 puis trois GET simulés à 500 et reprise réelle par un GET 200. Le brouillon reste présent sans enregistrement ni retrait supplémentaire. Largeur et axe passent. Le parcours coûte 13 requêtes au serveur, 4 de préparation et 9 du navigateur, seul puis en ciblé.
- 2026-12-25 — Vérification ciblée réussie sur `739ff177` propre, 23 commandes, aucun chemin hors périmètre, 545 tests Node et 2 443 tests frontend. Smoke passe avec les deux UID. Les profils principal, public et mobile passent 26/26, 14/14 et 14/14 avec 406, 199 et 202 requêtes. Les réserves au pire sont de 194, 401 et 398 sur 600. Aucun 429 ni appel sans réponse sur les quatre piles Playwright. Le bilan complet de la tête finale et la nouvelle relecture appartiennent à la PR.
