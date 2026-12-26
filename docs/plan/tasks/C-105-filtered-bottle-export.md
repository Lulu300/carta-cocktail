---
id: C-105
title: "Exporter exactement les bouteilles filtrées et afficher leur nombre"
phase: C
lane: backend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: [E-108]
touches: [backend/src/routes/bottles.ts, backend/src/validation/bottles.ts, backend/src/utils/bottlesExport.ts, backend/src/contracts/frontendTypes.ts, backend/src/i18n/, frontend/src/types/generated.ts, frontend/src/services/api.ts, frontend/src/components/admin/bottles/useBottleFilters.ts, frontend/src/components/admin/bottles/ExportMenu.tsx, frontend/src/pages/admin/BottlesPage.tsx, frontend/src/i18n/locales/admin/, frontend/src/pages/admin/BottlesPage.test.tsx, backend/src/routes/bottles.test.ts, backend/src/app.ts, backend/src/middleware/maintenance.ts, backend/src/services/bottleExport.ts, frontend/src/types/index.ts, README.md, docs/plan/tasks/C-111-import-row-quantity-cap.md, docs/plan/tasks/C-112-import-confirm-bounded-diagnostics.md, backend/src/validation/validate.ts, backend/src/validation/bottleImport.ts, e2e/tests/bottle-export.spec.ts, e2e/support/bottleFile.ts, e2e/support/labels.ts, e2e/support/api.ts, frontend/src/queries/bottles.ts, frontend/src/test/msw/handlers.ts, docs/plan/tasks/E-122-bottle-list-long-names-phone.md]
sources: ["14-audit.md §V7", "14-audit.md §Accords"]
branch: feature/C-105-filtered-bottle-export
pr: 444
---

## Contexte

Le bouton d’export propose JSON et CSV sur le stock filtré. L’écran accepte une catégorie saisie librement dans la langue affichée.

## Problème constaté

Le filtre envoyé ne contient que l’identifiant d’une catégorie choisie. Taper un nom sans sélectionner la catégorie peut donc élargir le fichier à tout le stock.

## Ce qu'il faut faire

Faire dériver la sélection et le nombre annoncé de la liste filtrée à l’écran, avant pagination, avec l’ordre affiché. Compter les bouteilles individuelles des groupes et de l’historique filtré. Transporter la sélection sans perte, avec validation serveur, et conserver les formats d’échange.

**Stock modifié depuis l’affichage** (décision du propriétaire, 2026-12-26). Ne générer aucun fichier, même si toutes les bouteilles existent encore. Signaler le conflit, actualiser la liste et le compteur en gardant les filtres, puis attendre un nouveau geste. Le serveur vérifie, sur les données dont il tire le fichier, que la page montrait bien ce stock.

## Critères d'acceptation

- [x] Les identifiants, l’ordre et le total annoncés correspondent au contenu des deux exports, quelle que soit la combinaison de filtres.
- [x] Une liste vide ne déclenche jamais un export intégral. Une sélection devenue invalide est signalée clairement en français et anglais.
- [x] Si le stock a changé depuis l’affichage (valeur, catégorie, emplacement ou suppression), aucun fichier n’est produit, en JSON comme en CSV, et le conflit est expliqué en français et en anglais.
- [x] Après ce refus, la liste et le compteur sont actualisés avec les mêmes filtres. Rien n’est exporté sans un nouveau geste, même si l’actualisation échoue.
- [x] Une grande sélection ne dépasse pas les limites de transport. Les exports existants sans filtre restent compatibles.

## Tests à ajouter ou adapter

Comparer écran, compteur et fichiers décodés pour catégorie tapée ou choisie, nom traduit, emplacement, filtres combinés, groupes, historique, plusieurs pages, aucun résultat et ligne supprimée entre affichage et export.

Pour le stock modifié ailleurs, par l’API et par l’écran, dans les deux formats :

- 12 bouteilles au « Bar », dont une passe en « Cave » : refus sans fichier, liste à 11, puis second export volontaire de 11 ;
- autre valeur, catégorie changée ou renommée, suppression, dernière bouteille partie ;
- actualisation en échec : message adapté, aucun export, nouvel essai possible ;
- parcours Playwright à deux onglets qui relie l’écran au fichier.

## Points d'attention

Ne pas reconstituer indépendamment la recherche dans les deux paquets. Préserver les données de réimport et le contrôle d’accès.

Une relecture de la liste par la page juste avant l’export ne suffit pas, le stock peut changer entre les deux requêtes. Ne pas se fier au client pour le contenu du fichier.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V7, Accords).
- 2026-12-26 — Base `61505cff`, Node 26.15.0, données synthétiques. Défaut reproduit avant correction. Avec « gin » tapé sans choisir la catégorie, l’écran ne montre que le gin et la page demande `GET /api/bottles/export?format=json`, sans aucun filtre, donc tout le stock.
- Décision du propriétaire (accord 12). La page envoie les identifiants des bouteilles que ses propres filtres gardent à `POST /api/bottles/export`, dans l’ordre affiché avant pagination (tri de colonne, groupes ouverts ou non, puis historique). Le serveur ne refait aucune recherche. Le bouton annonce le nombre, « Exporter 12 bouteilles », historique compris même replié. Il est désactivé sans bouteille ou pendant le chargement.
- Sélection entière ou refusée. Liste vide, absente ou avec doublon : 400. Bouteille supprimée depuis l’affichage : 409 traduit avec `details.missingIds`, puis la page relit la liste. Une bouteille modifiée entre-temps est exportée avec ses valeurs actuelles, faute de version sur `Bottle` (aucun changement de schéma).
- Fichiers. Dans une sélection, seules les bouteilles identiques qui se suivent partagent une ligne, sinon l’ordre serait perdu. Une ligne s’arrête à 50, car l’import plafonne sans prévenir une quantité supérieure. Le `GET` garde filtres, ordre et format. Seule différence, sa clé de regroupement ne confond plus deux bouteilles dont le nom et la catégorie contiennent « | ».
- Transport. 50 000 bouteilles au plus, au-delà 400 traduit avec la limite. Même avec des identifiants de 16 chiffres, la requête tient sous la limite de 1 Mo propre à cette route, elle-même sous les 20 Mo de nginx. Essai réussi sur 33 000 bouteilles, au-delà des 100 Ko par défaut et des 32 766 paramètres d’une requête SQLite.
- Accès et restauration (C-97). La route compte comme lecture, permise pendant la préparation et refusée (503) pendant la bascule. Un jeton en lecture seule reçoit 403, comme sur les autres POST, et garde le `GET`.
- `touches` étendu à `app.ts` (limite de la requête), `middleware/maintenance.ts` (lecture en POST), `services/bottleExport.ts` (chargement et refus, hors d’une route déjà longue), `types/index.ts` (réexport du type généré) et `README.md` (table des routes). Tests associés dans `bottleSelectionExport.test.ts`, `BottlesPage.export.test.tsx`, contrats, OpenAPI, messages, restauration, client API et simulateur MSW.
- Tailles avant et après. `routes/bottles.ts` 382 → 419, `utils/bottlesExport.ts` 197 → 222, `BottlesPage.tsx` 214 → 224, `services/api.ts` 428 → 423. Ces fichiers dépassaient déjà 150 lignes et gardent leur découpage, l’ajout reste à côté du `GET` et des formats qu’il partage. Les nouveaux tests comptent 285 et 245 lignes pour couvrir les deux formats et les combinaisons de filtres. Aucune fonction modifiée ne dépasse un score de 10.
- Contrôles locaux sans Docker, navigateur ni banc. Backend, 2 851 tests réussis, les 3 scénarios de performance écartés, 99,64 % des lignes et 96,52 % des branches. Frontend, 2 616 tests réussis, 99,58 % et 95,49 %. Lignes modifiées couvertes, 51 sur 51 et 10 sur 10. Lint, formatage, types, compilations, contrats et `db:check` réussis. JavaScript public à 139 860 octets gzip sur 140 000. Restent la parité Compose, les essais isolés, le contrôle visuel à 375 px, la validation complète et la relecture.
- Constat hors périmètre, suivi par [C-111](C-111-import-row-quantity-cap.md). Le `GET` écrit une seule ligne pour 60 bouteilles identiques. L’aperçu la ramène à 50 et la confirmation en crée 50, sans erreur ni avertissement, en JSON comme en CSV. Le `POST` coupe à 50 et redonne les 60 bouteilles. L’écran n’est donc plus concerné pour ses nouveaux fichiers, un script utilisant le `GET` et les fichiers déjà enregistrés le restent.
- Notes de version. L’export des bouteilles contient exactement la liste affichée, dans son ordre, et le bouton en donne le nombre. Aucune action de mise à niveau.

### 2026-12-26 · En attente de la décision du propriétaire

Relecture indépendante de `7cea2d30`, sans constat bloquant dans le code. Un point demande un choix du propriétaire, que le coordinateur lui a soumis.

**Question posée.** Le filtre affiche les 12 bouteilles du « Bar ». Avant l’export, un autre onglet en déplace une vers « Cave ». L’export réussit, annonce 12 et contient une ligne « Cave ». Faut-il accepter cette limite et l’écrire, ou refuser ou signaler l’export d’une bouteille qui ne correspond plus à ce que montre l’écran ?

Aucun choix n’est fait par défaut. Le comportement décrit plus haut reste en place sans valoir décision.

**Reprise.** Quand le propriétaire a répondu. La réponse est alors consignée ici, la fiche repasse en `todo`, `owner: agent`, et le code et les tests suivent son choix. Les autres constats de la relecture n’en dépendent pas et sont traités entre-temps.

### 2026-12-26 · Autres constats de la relecture

- **Réponses de refus.** Avant correction, une très longue sélection invalide pouvait finir en erreur 500. Elle donne maintenant 400 avec 20 erreurs au plus, par une option de `validate()` réservée à cette route. Les autres routes listent toujours toutes leurs erreurs. Le 409 compte toutes les bouteilles absentes (`missingCount`) et nomme les 100 premières (`missingIds`).
- **Limite de 1 Mo.** Une requête d’exactement 1 048 576 octets est lue, un octet de plus donne 413, traduit.
- **Menu d’export.** Quand un filtre ne laisse aucune bouteille, le menu se ferme pour de bon et le focus reste dans la recherche. Avant correction, `aria-expanded` restait à `true` et le menu revenait seul. Sans bouteille, le bouton passe à `aria-disabled` au lieu de `disabled`. Il garde ainsi le focus si la dernière bouteille a été supprimée ailleurs (409). jsdom ne simule pas la perte de focus d’un bouton désactivé, ce point reste à confirmer dans un navigateur.
- **Tests d’écran.** Chaque bouteille affichée est distinguée par son emplacement, ou par son nom dans l’historique. Un nouveau cas compare 65 bouteilles triées, en groupes, sur deux pages et avec un historique.
- **Parcours Playwright**, écrit mais **pas encore exécuté**. `bottle-export.spec.ts` tape une catégorie, télécharge les deux fichiers, les décode avec un lecteur indépendant de l’application et compare noms, niveaux, ordre et total à l’écran. Il tourne à 375 px, en anglais dans `chromium-main` et en français dans la matrice (`@matrix`). Environ 17 requêtes estimées, à mesurer.
- **Documentation.** L’API et le README distinguent les deux routes, filtres du serveur pour le `GET`, bouteilles et ordre de la page pour le `POST`.
- **Plafond de 50.** Il est écrit deux fois, `MAX_BOTTLE_QUANTITY` (création, confirmation, export) et `MAX_ROW_QUANTITY` (lecture d’un fichier). Les valeurs concordent et le test des 102 bouteilles échouerait si l’import descendait sous 50. Le rapprochement est laissé à [C-111](C-111-import-row-quantity-cap.md), qui peut changer la seconde.
- **Extensions de `touches`.** `validation/validate.ts` pour borner les erreurs, `validation/bottleImport.ts` pour un commentaire qui ne citait que le `GET`, trois fichiers `e2e/` pour le parcours. Aucun fichier commun avec les branches locales d’E-101, C-109 et D-74.
- **Constat hors périmètre**, antérieur à C-105 et suivi par [C-112](C-112-import-confirm-bounded-diagnostics.md). La confirmation d’import de bouteilles ne borne pas non plus les erreurs qu’elle décrit. Rien n’est corrigé ici.
- **Contrôles préliminaires** sur `c2ebf620`, Node 26.15.0. Backend, 2 854 tests réussis, 3 scénarios de performance écartés, 99,64 % des lignes et 96,52 % des branches. Frontend, 2 619 tests réussis, 99,58 % et 95,49 %. Lignes modifiées couvertes, 56 sur 56 et 13 sur 13. JavaScript public à 139 862 octets gzip, contre 139 868 sur la base mesurée de la même façon. Ces résultats remplacent ceux de `f2093772`, pas les futurs `verify --targeted` et `--full`.

### 2026-12-26 · Compléments techniques

- **Réglage de `maxIssues`.** Une borne de 0, `NaN` ou moins de 1 aurait vidé la liste d’erreurs, et `validate()` aurait laissé passer la requête invalide. `validate()` lève maintenant une erreur dès la déclaration de la route si la borne n’est pas un entier strictement positif. La seule borne utilisée, 20, n’a jamais été concernée. Réponses et contrats inchangés.
- **Tests.** Six bornes refusées (0, −1, 0,5, 1,5, `NaN`, `Infinity`), qui échouaient avant la correction. Sans borne, avec 1 et avec 20, une requête invalide reçoit 400 et une requête valide passe.
- **`touches`** étendu à la fiche C-112. C-105 et C-111 restent bloquées, leurs décisions sont toujours attendues.

### 2026-12-26 · Décision du propriétaire

Réponse à la question sur les 12 bouteilles du « Bar », dont une déplacée en « Cave » depuis un autre onglet : « Bloquer l’export, actualiser la liste et me laisser confirmer à nouveau ».

La fiche repasse en `in-progress`, `owner: agent`. Critères et tests sont complétés plus haut. Cette décision remplace le comportement décrit au premier point de ce Journal, où une bouteille modifiée était exportée avec ses valeurs actuelles.

### 2026-12-26 · Stock modifié depuis l’affichage

- **Avant.** Sur le code précédent, la bouteille passée en « Cave » était exportée avec les 11 autres, en JSON comme en CSV. Les nouveaux tests d’API et d’écran échouaient.
- **Témoin.** `GET /api/bottles` sans filtre donne l’en-tête `X-Stock-Version`, une empreinte SHA-256 de toutes les bouteilles et de leur catégorie. La page garde ce témoin avec la liste et le renvoie dans `stockVersion`, obligatoire. Le serveur recalcule l’empreinte sur les bouteilles qu’il vient de lire et tire le fichier de cette même lecture. Aucune modification ne peut donc passer entre le contrôle et le fichier. Le client ne fournit aucun contenu. Le schéma de la base, le corps du `GET` et les fichiers ne changent pas.
- **Tout le stock, pas la seule sélection.** Une bouteille déplacée **vers** le « Bar » ou ajoutée rend aussi la liste fausse, et la sélection ne la contient pas. En contrepartie, une modification sans rapport avec le filtre bloque aussi l’export. La page s’actualise alors et il suffit de redemander.
- **Refus.** 409 traduit, sans fichier ni `details`. `missingCount` et `missingIds`, jamais publiés, disparaissent. Le message est le même pour une bouteille modifiée, ajoutée ou supprimée.
- **Écran.** Après un 409, la page relit la liste avec les mêmes filtres. Le bouton est indisponible pendant ce temps et garde le focus. Rien ne repart seul. Si la relecture échoue, un second message le dit, « Réessayer » reste proposé, et un export depuis l’ancienne liste est encore refusé.
- **Tests.** API, dans les deux formats : 12 puis 11 bouteilles, 17 changements (valeurs, catégorie, emplacement, suppression, ajout, stock vide), témoin absent, lecture unique. Écran : refus sans fichier, second geste, attente, échec de la relecture en français et en anglais, dernière bouteille, modification faite sur la page elle-même.
- **Parcours à deux onglets** ajouté à `bottle-export.spec.ts` (`@matrix`). Types et format vérifiés, **pas encore exécuté**. Environ 25 requêtes estimées, à mesurer.
- **`touches`** étendu à `queries/bottles.ts` (liste et témoin lus ensemble) et `e2e/support/api.ts` (emplacement d’une bouteille). `bottles.list()` du client perd ses filtres, que rien n’utilisait.
- **Base.** `develop` à `f7149b56` intégré par fusion, sans conflit.
- **Contrôles préliminaires** sur `0dc48a1b`, Node 26.15.0. Backend, 2 911 tests réussis, 3 scénarios de performance écartés, 99,64 % des lignes et 96,54 % des branches. Frontend, 2 624 tests réussis, 99,58 % et 95,5 %. Lignes modifiées couvertes, 58 sur 58 et 28 sur 28. JavaScript public à 139 870 octets gzip sur 140 000, contre 139 868 avant C-105. Rapport de qualité sans nouveau constat. Restent Playwright, le contrôle à 375 px, `verify --targeted` et `--full`, et la relecture.
- **Notes de version.** Si le stock change après l’affichage de la liste, l’export est refusé, la liste s’actualise et il faut le redemander.

### 2026-12-26 · Suite de la relecture de `0dc48a1b`

- **Catégorie choisie puis renommée ailleurs.** Après un refus, le filtre et ses suggestions gardaient l’ancien nom, alors que les lignes montraient le nouveau. Ils le prennent maintenant dans les bouteilles relues, sans autre requête. Une catégorie sans bouteille garde le nom de la liste des catégories.
- **Catégorie choisie puis supprimée ailleurs.** La page affiche 0 bouteille et l’export est indisponible. Avant correction, une relecture ultérieure des catégories faisait retomber le filtre et proposait tout le stock. La page retient maintenant la catégorie jusqu’à ce que l’administrateur change le filtre. Un lien vers une catégorie inconnue dès l’ouverture ne filtre toujours rien, comme avant.
- **Catégorie tapée.** Le texte reste et les résultats suivent les nouveaux noms. Le comportement était déjà bon, un test le fixe.
- **Ordre des homonymes.** `id` croissant départage les bouteilles de même catégorie et de même nom, dans la liste et dans le `GET` d’export. Un index temporaire suffisait à changer leur ordre et la version, donc à refuser un stock inchangé. L’ordre d’une sélection reste celui des identifiants envoyés, les colonnes ne changent pas.
- **Compromis à citer dans la PR.** La version couvre tout le stock, au-delà de la question posée au propriétaire. Une modification hors du filtre, ou de l’objectif d’une catégorie qui a des bouteilles, refuse donc l’export une fois. La liste revient identique et un second geste suffit. Un test d’écran le montre. Une version limitée au filtre manquerait les bouteilles qui y entrent.
- **Limite à citer dans la PR.** Un agent MCP en Code Mode ne reçoit que le statut et le corps des réponses. Il ne peut pas lire `X-Stock-Version`, ni donc utiliser le `POST`. `GET /api/bottles/export` lui reste ouvert. Le MCP n’est pas modifié.
- **Tests avant correction.** Trois cas d’écran échouaient (nom en anglais, nom en français, suppression) et un cas d’API (homonymes).
- **`touches`** étendu à `test/msw/handlers.ts`, simulateur de l’API déjà modifié pour l’export, et à la fiche [E-122](E-122-bottle-list-long-names-phone.md). Les autres fichiers hors `touches` sont des tests associés.
- **Constat hors périmètre**, suivi par E-122 : nom long peut-être coupé sur la page Bouteilles à 375 px. À confirmer, rien n’est corrigé ici.
- **Contrôles préliminaires** sur `28612167`, Node 26.15.0. Backend, 2 912 tests réussis, 3 scénarios de performance écartés, 99,64 % des lignes et 96,54 % des branches. Frontend, 2 629 tests réussis, 99,58 % et 95,51 %. Lignes modifiées couvertes, 58 sur 58 et 35 sur 35. JavaScript public à 139 863 octets gzip sur 140 000. Rapport de qualité sans nouveau constat. Restent Playwright, le contrôle à 375 px, `verify --targeted` et `--full`, et la relecture.

### 2026-12-26 · Relecture intermédiaire de `fe2074a8`

- **Test de la catégorie supprimée.** Il contrôlait l’écran avant que TanStack Query ne prévienne la page de la relecture des catégories. Sans la protection, il n’échouait donc qu’au dernier export. Il attend maintenant cette notification, sans délai fixe, puis vérifie avant toute remise à zéro du filtre : aucune bouteille, export indisponible, menu fermé même après un clic, ni choix de format, ni requête, ni fichier. Sans la protection, il échoue dès cette étape, et aussi après le clic si l’on retire le premier contrôle. Le code de l’application ne change pas.
- **Limite connue, antérieure à C-105.** Après un renommage fait ailleurs, le formulaire de modification d’une bouteille propose encore l’ancien nom de la catégorie, jusqu’à la prochaine lecture des catégories. L’identifiant enregistré est le bon. Rien n’est corrigé ici : le formulaire affiche aussi le type de la catégorie, absent des bouteilles relues.

### 2026-12-26 · Essais réels sur la base intégrée

Base `1a7df2ee` intégrée par fusion dans `5c25f39f`, sans conflit ni fichier commun. Les changements de C-105 sont identiques à ceux d'avant la fusion. Piles isolées et données synthétiques. Aucun défaut de C-105 trouvé, le code n'a pas changé depuis ces essais.

- **Parcours Playwright.** Les deux parcours de `bottle-export.spec.ts` réussissent en anglais (`chromium-main`) et en français à 375 px sous Chromium, Firefox et WebKit. Dans le second, une bouteille est déplacée à la main dans un autre onglet : l'export demandé sur 12 est refusé sans fichier, la liste passe à 11, et les fichiers CSV et JSON demandés ensuite contiennent ces 11 bouteilles.
- **Requêtes** par lancement, sans réponse comprises, sur une limite de 600 : 361 pour `chromium-main` (dont 1 sans réponse), 298 sous Chromium, 297 sous Firefox et 297 sous WebKit (dont 1 sans réponse) pour la matrice. Aucun 429. Les deux parcours coûtent 16 et 24 requêtes, 41 pour le second dans la matrice.
- **Autres états**, par une sonde hors dépôt à 375 × 812, en français et en anglais, sous Chromium et WebKit. Réels : focus gardé sur le bouton quand le refus vide la liste, focus gardé dans la recherche, catégorie renommée puis supprimée ailleurs, relecture des catégories par la page, fichiers téléchargés. Simulés : délai de la nouvelle liste, et erreur 502 sur cette liste. Le bouton reste alors indisponible pendant l'attente, les deux messages et l'erreur s'affichent, rien n'est demandé dans les 4 s qui suivent le retour, et « Réessayer » relit la liste sans exporter. La page ne déborde pas et axe ne relève rien de sérieux ni de critique. Sous WebKit, les deux états simulés sont joués sans le service worker, qui cache ses requêtes à Playwright.
- **Limites observées.** Sur un téléphone, les deux messages de l'actualisation en échec recouvrent « Réessayer » jusqu'à leur fermeture, à la main ou après 8 s. Une suggestion de 80 caractères sans espace dépasse sa liste, qui défile. Dans les deux cas, c'est l'affichage commun à l'administration, que C-105 ne change pas.
- **E-122.** Mesures prises à part et consignées dans [sa fiche](E-122-bottle-list-long-names-phone.md), sans correction.
### 2026-12-26 · Clôture

**Contrôle ciblé.** `verify C-105 --targeted --json` sur `8f343919`, base `1a7df2ee`, arborescence propre. Hors `touches`, neuf fichiers de tests associés seulement.

- **Premier essai, un échec** sur le profil `mobile`, tout le reste réussi. Le test « réseau lent » d'E-115 (`offline.public.spec.ts`) attend un texte qui n'est à l'écran qu'environ 0,5 s : le cache s'affiche après 3 s et la réponse retardée le remplace après 3,5 s. D'après la trace, la page a bien montré ce texte, mais Playwright n'a pas regardé pendant ce temps, sur une machine très chargée. C-105 ne change ni ce test, ni les pages publiques, ni le service worker.
- **Second essai, réussi** sur le même commit, une fois la cause connue. Backend, 2 919 tests. Frontend, 2 632 tests. Le test reste fragile et mérite sa propre fiche, à ouvrir par le coordinateur.

Requêtes du second essai, sur 600 par pile, sans réponse comprises. Aucun 429.

| Profil | Tests | Requêtes (sans réponse) | Libres |
| --- | ---: | ---: | ---: |
| `chromium-main` | 28 | 360 (0) | 240 |
| `chromium-menus` | 10 | 186 (2) | 414 |
| `chromium-public` | 22 | 345 (0) | 255 |
| `mobile` | 22 | 346 (0) | 254 |

**Complexité.** `useBottleFilters` passe de 9 à 11 selon ESLint, qui compte les accès `?.` aux listes pas encore chargées. L'outil de qualité du dépôt ne les compte pas et ne signale rien. Le reste vient de la catégorie retenue après sa suppression. Elle reste dans ce hook, à côté du filtre qu'elle protège. Aucune autre fonction ne dépasse 10. Tailles et scores par fichier sont dans la PR.

PR [#444](https://github.com/Lulu300/carta-cocktail/pull/444) vers `develop`, label `feature`. Aucune action de mise à niveau.

**Reste ouvert.** [C-111](C-111-import-row-quantity-cap.md), [C-112](C-112-import-confirm-bounded-diagnostics.md) et [E-122](E-122-bottle-list-long-names-phone.md), sans code ici.

La vérification complète porte sur la tête qui contient cette entrée. Son résultat est dans la PR avec la CI. La relecture indépendante de cette tête reste à faire.
