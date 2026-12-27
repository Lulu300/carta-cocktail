---
id: E-113
title: "Avertir avant de quitter une page de modification avec une saisie en attente"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: review
owner: agent
depends_on: [E-108, E-110, E-107]
touches: [frontend/src/main.tsx, frontend/src/App.tsx, frontend/src/components/layout/AdminLayout.tsx, frontend/src/components/admin/UpdateAvailableBanner.tsx, frontend/src/hooks/useUnsavedChanges.ts, frontend/src/hooks/useUnsavedChanges.test.tsx, frontend/src/hooks/pageHistory.ts, frontend/src/hooks/pageTransition.ts, frontend/src/hooks/pageTransition.test.tsx, frontend/src/test/unsavedChanges.tsx, frontend/src/utils/chunkReload.ts, frontend/src/components/admin/cocktails/CocktailEditor.tsx, frontend/src/components/admin/cocktails/cocktailFormSchema.ts, frontend/src/components/admin/cocktails/cocktailFormSchema.test.ts, frontend/src/components/admin/cocktails/CocktailForm.tsx, frontend/src/components/admin/cocktails/NewIngredientField.tsx, frontend/src/components/admin/menus/MenuEditorLayout.tsx, frontend/src/components/admin/menus/MenuInfoForm.tsx, frontend/src/pages/admin/SettingsPage.tsx, frontend/src/components/admin/EmbedMenuSettings.tsx, frontend/src/i18n/locales/admin/, e2e/tests/unsaved-changes.spec.ts]
sources: ["14-audit.md §V6", "14-audit.md §Accords"]
branch: feature/E-113-unsaved-page-forms
pr:
---

## Contexte

Le propriétaire veut avertir avant la sortie des formulaires de création ou modification. Ce premier volet couvre les pages et fournit le mécanisme commun à E-114.

## Problème constaté

Changer de page, revenir en arrière ou recharger peut perdre la saisie sans avertissement. Le routeur actuel est `BrowserRouter`.

## Ce qu'il faut faire

Comparer la saisie à la dernière version réellement chargée ou enregistrée pour recettes, informations de carte, site, intégration et profil. Protéger les navigations internes, l’historique, le rechargement et la sortie du navigateur quand celui-ci le permet. Réutiliser la confirmation de l’application et le dialogue natif pour la sortie du document.

## Critères d'acceptation

- [x] Rester conserve tout le brouillon. Quitter poursuit une seule fois la destination demandée.
- [x] Aucune alerte à l’ouverture, après retour à la valeur initiale ou après succès. Un échec conserve la protection.
- [x] Sauver un formulaire ne supprime pas la protection d’un autre. La composition enregistrée au fil de l’eau ne déclenche pas d’alerte parasite.

## Tests à ajouter ou adapter

Tester création et édition, changements annulés, succès, refus, lien latéral, retour, actualisation proposée et `beforeunload` dans le navigateur. Contrôler FR/EN et remesurer le JS public.

## Points d'attention

Ne jamais persister de brouillon sensible ni bloquer une fin de session imposée. Documenter les limites natives. Vérifier la compatibilité du routeur avant de choisir l’interception.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V6, Accords).
- 2026-12-27 — Accord n° 10 acquis. Sur `8a8381f4`, Chromium à 375 px et API simulée. Après une saisie puis un clic sur « Units », Retour retrouve la valeur initiale dans les six cas (création et modification de recette, description de carte, site, intégration et mot de passe). Aucun avertissement de sortie du document.
- 2026-12-27 — React Router 7.18.7 réserve `useBlocker` aux routeurs de données. Le garde de l’administration enveloppe le navigateur fourni par `UNSAFE_NavigationContext` sans le modifier. Il rétablit l’entrée courante après un `popstate`, garde la première destination et rejoue son déplacement une seule fois après accord. La clé de la recette reste la même si la création devient une modification avec une photo ou du texte en attente. Aucun champ dans le garde ni dans le stockage.
- 2026-12-27 — Extension à `hooks/pageHistory.ts` pour enregistrer le relais avant `BrowserRouter`. Dans Chromium, la capture seule arrivait après le démontage. Extension à `utils/chunkReload.ts` pour empêcher le rechargement sur erreur de module tant qu’une saisie reste en attente. Le contrôle public passe de 139 983 à 140 022 octets pendant les essais du relais. Le regroupement des routes administratives dans `App.tsx` conserve le chargement à la demande sans changer de dépendance ni de contrôle.
- 2026-12-27 — Extension à `menus/MenuEditorLayout.tsx` pour déplacer l’écriture des informations dans `MenuInfoForm`. La réponse de cette écriture fait foi indépendamment des relectures de composition, dans la même file par carte. Extension à `cocktails/NewIngredientField.tsx` pour protéger le nom saisi dans la recette, y compris pendant une création d’ingrédient. Les tests de parcours communs sont regroupés dans `hooks/useUnsavedChanges.test.tsx`. Les fenêtres et assistants restent réservés à E-114.
- 2026-12-27 — Limites natives. Les déplacements dans le document reposent sur les indices `history.state.idx` de `BrowserRouter`. Une entrée créée hors du routeur sans indice ne permet pas de déduire le déplacement. Une sortie du document, y compris vers une autre page de l’historique, relève de `beforeunload`. Le navigateur choisit le texte et peut ignorer la demande, notamment sans interaction préalable ou à la fermeture forcée d’une application mobile. Le dialogue interne ne retient pas une session révoquée.
- 2026-12-27 — Sur `aefa3598`, 2 721 tests du frontend réussis, dont 18 nouveaux, et 186 lignes modifiées couvertes sur 192. Lint, format, types, construction et contrôle CSS réussis. Le contrôle officiel mesure 139 984 octets gzip pour 140 000 autorisés et 20 fichiers en précache. À l’ouverture en clair et en sombre, aucune requête supplémentaire vers un module de l’administration.
- 2026-12-27 — À 375 px sur API simulée, Chromium (EN) et WebKit (FR) conservent les six saisies après Échap et laissent partir sans avertissement après annulation des modifications. Retour, Avancer et tentatives rapprochées vérifiés. Sous Chromium, le refus du rechargement natif garde le texte et l’accord sur la bannière recharge une seule fois. WebKit récent ne remplace pas un essai sur Safari 16. Le parcours Playwright est préparé. La pile isolée, la vérification complète et la publication attendent le signal de coordination.
- 2026-12-27 — Relecture de `37e42013`. Sur API simulée, après rotation du jeton pendant la question puis « Quitter », Chromium rouvrait les réglages au rechargement. Un remplacement de session avant le PUT du profil envoyait les identifiants saisis dans la mauvaise session. La déconnexion appelle désormais la fonction du contexte courant. Le formulaire refuse l’envoi si la session a changé et ignore une réponse devenue étrangère. Les quatre ordres de réponse et de choix ont été vérifiés avec le corps complet du changement de mot de passe. Le contrat d’authentification reste inchangé.
- 2026-12-27 — Module Unités retenu, Retour après accord laissait les réglages dans l’adresse et Unités à l’écran. Une saisie tardive disparaissait au montage. Pendant un Retour bloqué, le POST de recette pouvait remplacer l’entrée visée. Extension à `hooks/pageTransition.ts` pour séparer rétablissement demandé et nouvelle traversée. Une saisie tardive annule le départ et suspend la destination jusqu’au retour. Le remplacement de la création attend sa propre entrée. Essais sur cinq entrées, sauts dans les deux sens, accord avant rétablissement et rejeu interrompu. Quand le dernier brouillon est enregistré pendant la question, la première destination demandée reprend sans avertissement devenu inutile.
- 2026-12-27 — Décocher puis recocher la première de deux bouteilles préférées déclenchait encore l’avertissement. Extension à `cocktails/cocktailFormSchema.ts` et à son test pour partager la comparaison existante avec la détection des saisies en attente ou modifiées pendant l’envoi. Les lignes et les étapes restent ordonnées. Le rapport de restauration désarmait les formulaires modifiables. Seul le départ imposé vers la connexion lève désormais la protection. Les essais couvrent aussi le refus d’une carte, la photo remplacée en cours d’envoi et le lien vers la page déjà ouverte.
- 2026-12-27 — Nouvelle relecture sur la base fixe `8a8381f4`. Pour le code `5c409b13`, les 2 747 tests frontend passent, avec 244 lignes modifiées couvertes sur 253. Les contrôles de format, lint, types, construction, CSS et précache passent. JS initial de 139 982 octets gzip pour 140 000 autorisés, six modules et 20 fichiers en précache. Les sondes locales à 375 px passent sous Chromium et WebKit sur API simulée. La pile réelle, Safari 16 et la vérification complète restent à contrôler.
- 2026-12-27 — Relecture de `d6012da9`. Sous Chromium et WebKit, liste des recettes retenue après une création sans photo, une note tardive suivie d’un nouvel enregistrement produisait deux POST. Même résultat après Retour ou avant le rétablissement de l’adresse. Dès le succès, l’éditeur conserve l’identifiant et prépare le remplacement de sa propre entrée si le départ est annulé. Dans les trois cas, la note part désormais par PUT sur la recette créée. Retour et Avancer retrouvent l’adresse et la clé attendues. Une création distincte produit son propre POST.
- 2026-12-27 — Après « Quitter », tant que le module Unités restait en attente, changer l’icône, basculer la visibilité de la carte ou de la recette, déposer une photo ou ajouter une étape ne retenait pas la page. Chaque formulaire signale désormais les changements effectivement acceptés, sans transmettre les champs au garde. Une icône inchangée ou un fichier refusé laisse le départ se poursuivre. Le profil garde un signal local sur ses champs. Après une erreur de rendu transitoire, les deux liens vers le tableau de bord renouvellent la clé et permettent la reprise à la même adresse. Un brouillon des réglages reste protégé.
- 2026-12-27 — Après une création avec photo puis abandon d’une note, la réouverture avant expiration du cache ne montrait aucune image, sans nouvelle lecture du détail. Le test du cache confirme que le chemin accepté manquait. L’éditeur utilise la réponse de l’envoi et préserve tout fichier choisi depuis. Aucune perte de fichier côté serveur établie. Essais de reprise après refus et de nouvelle sélection en vol. Le test des préférences inverse aussi l’ordre des bouteilles pendant l’envoi.
- 2026-12-27 — Extension aux tests `hooks/pageTransition.test.tsx` et à leur aide `test/unsavedChanges.tsx` pour séparer les traversées et les chargements différés des autres parcours, en partageant le montage des vrais formulaires sous `AdminLayout`.
- 2026-12-27 — Pour le code `47b59cf2` sur la base fixe `8a8381f4`, les 2 759 tests frontend passent. Le delta couvre 253 lignes sur 262 (96,5 %). Format, types, lint frontend, construction et contrôle CSS réussis. JS public initial de 139 977 octets gzip pour 140 000 autorisés, précache de 20 fichiers sans code admin. Les 25 sondes locales sur API simulée passent, dont les comparaisons avant et après sous les deux moteurs. La relecture, les essais sur pile et la vérification complète restent à faire avant publication.
- 2026-12-27 — Sur `023b8996`, Chromium et WebKit confirment l’hypothèse de la troisième relecture. Après Retour de 2 à 0, l’inverse +2 est retenu par la sonde. Une fois « Quitter » choisi et le dialogue fermé, un nouveau nom ou une autre icône s’affiche. Libérer l’inverse rejouait le départ et perdait cette saisie. L’ordre est imposé et sa fréquence en pratique reste inconnue. Ce cas précède le rejeu, alors que les essais de module lent portaient sur un départ déjà transmis au routeur.
- 2026-12-27 — Dans `a26f4825`, une modification annule seulement la reprise mémorisée. Les réglages retrouvent l’adresse, la clé et l’indice 2 avec la dernière valeur. Au prochain Retour d’une entrée, « Rester » conserve la saisie et « Quitter » rejoint la liste à l’indice 1. Sans modification, avec la même icône ou un fichier refusé, le déplacement de deux entrées est rejoué une fois. Le remplacement de la création par l’édition reste possible avec un seul POST, puis un PUT du même identifiant.
- 2026-12-27 — Fusion locale de la base fixe C-117 `8126b472` dans `9f8b4489`, sans chemin commun avec E-113. Sur cette tête intégrée, 2 763 tests frontend réussis et 256 lignes modifiées couvertes sur 265 (96,6 %). Les trois suites backend des recettes, photos et sauvegardes passent avec 600 réussites et six cas de coexistence ignorés sur le volume insensible à la casse. Le JS initial passe de 139 977 à 139 990 octets gzip pour 140 000 autorisés. Contrôle CSS conforme et 20 fichiers en précache sans code admin. La relecture et les essais sur pile isolée restent à faire.
