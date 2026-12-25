# Audit du 24 décembre 2026 et décisions du 25 décembre

**À traiter en premier** — Protéger les réglages ([E-107](../../plan/tasks/E-107-settings-load-failure.md)) et les points de retour avant migration ([C-95](../../plan/tasks/C-95-atomic-pre-migrate-copy.md)). Rendre ensuite les refus visibles ([E-109](../../plan/tasks/E-109-modal-save-errors.md)) et préserver les brouillons de carte ([E-110](../../plan/tasks/E-110-menu-refetch-draft.md)). Dégager de la marge JavaScript avec [E-108](../../plan/tasks/E-108-public-js-headroom.md) avant V3 et tout ajout public. Ces priorités n’autorisent ni publication ni changement de protection.

## Portée des preuves

Les 43 constats portent sur `4f8645bde5223909600d16d88da7a4490816c339`. La base du plan au 25 décembre est `957745915c59399006be9f594db7ffee40e6eff0`. Entre les deux, seuls les guides, notes de version et le banc de mise à jour ont changé. Les identifiants ci-dessous renvoient à cet audit, y compris Q1 à Q11, distincts des Q de la revue du 13 décembre.

- **Lecture** — Les revues backend et frontend sont statiques, avec lecture ciblée des tests. Un chemin possible ne prouve ni incident ni fréquence. Aucun diagnostic sur une installation réelle.
- **Essai** — Pour V1 à V4, la vérification complémentaire rapporte 40 cas répétés trois fois sur le frontend compilé dans Chromium, API simulée et service workers désactivés. Ni backend réel, ni téléphone physique, ni lecteur d’écran. Les autres moteurs restent à tester.
- **Simulation** — Pour Q1, le vrai script de démarrage a tourné avec des commandes factices. Le scénario reproduit la rotation, sans saturation réelle du disque.
- **Mesure** — Le rapport qualité s’appuie sur les scripts, les tests d’outillage et la CI du SHA audité. Les cinq jobs CI consultés étaient verts. 39 tests locaux des scripts GitHub ont été ignorés faute d’outils. Ni Smoke, ni banc, ni suites applicatives complètes rejoués par ce volet.

## Accords du propriétaire

Les 17 décisions suivantes ont été approuvées ensemble le **25 décembre 2026**. Les seuils en vigueur et les automatisations restent inchangés dans cette intégration documentaire.

| N° | Décision | Mise en œuvre |
|---|---|---|
| 1 | Garder les références historiques de 150 ou 200 lignes selon les fiches. Justifier les dépassements, sans blocage automatique ni découpage systématique. | Relecture du plan et § Mesures |
| 2 | Un score de complexité supérieur à 10 invite à relire. Justifier tout nouveau dépassement et réduire d’abord les risques réels, notamment dans les imports. | [C-103](../../plan/tasks/C-103-bottle-import-service.md), [C-104](../../plan/tasks/C-104-recipe-import-references.md), [E-112](../../plan/tasks/E-112-bottle-import-recovery.md), [E-104](../../plan/tasks/E-104-settled-row-red-status.md) |
| 3 | Porter les planchers par paquet à 90 % des lignes et 85 % des branches. Garder 80 % des lignes modifiées et les autres métriques inchangées. | [D-75](../../plan/tasks/D-75-coverage-floors.md) |
| 4 | Conserver le plafond de 140 000 octets gzip pour le JavaScript public et dégager de la marge avant ajout. | [E-108](../../plan/tasks/E-108-public-js-headroom.md) |
| 5 | Respecter au redémarrage les suppressions d’unités et de types par défaut. | [C-96](../../plan/tasks/C-96-preserve-default-deletions.md) |
| 6 | Refuser les écritures pendant la restauration. Passer brièvement en maintenance complète pendant la bascule. | [C-97](../../plan/tasks/C-97-restore-maintenance.md) |
| 7 | Signaler les photos orphelines et permettre un nettoyage manuel confirmé. | [C-100](../../plan/tasks/C-100-orphan-photo-cleanup.md) |
| 8 | Garder les dix dernières copies `pre-restore` valides, indépendamment de Q1. | [C-99](../../plan/tasks/C-99-pre-restore-retention.md) |
| 9 | Avant remplacement, refuser une sauvegarde aux relations incohérentes et fournir un diagnostic clair. | [C-98](../../plan/tasks/C-98-restore-foreign-keys.md) |
| 10 | Avertir avant de quitter un formulaire de création ou modification comportant des changements non enregistrés. | [E-113](../../plan/tasks/E-113-unsaved-page-forms.md), [E-114](../../plan/tasks/E-114-unsaved-dialogs.md) |
| 11 | Protéger les recettes contre l’écrasement concurrent sur le principe de [C-76](../../plan/tasks/C-76-menu-composition-conflict.md). | [C-102](../../plan/tasks/C-102-recipe-write-conflicts.md) |
| 12 | Exporter la liste de bouteilles filtrée telle qu’affichée et annoncer son nombre. | [C-105](../../plan/tasks/C-105-filtered-bottle-export.md) |
| 13 | Sur réseau lent, actualiser la carte en cache dès que possible en conservant le délai de secours de trois secondes. | [E-115](../../plan/tasks/E-115-slow-menu-refresh.md) |
| 14 | Rendre disponibles et valider les deux images versionnées avant de faire avancer les alias Docker. | [D-76](../../plan/tasks/D-76-paired-image-promotion.md) |
| 15 | Tester les deux images complètes sur ARM64 natif avec le Compose de production. Essais informatifs, puis obligatoires avant la stable une fois fiables. | [D-77](../../plan/tasks/D-77-compose-parity.md), [D-78](../../plan/tasks/D-78-native-arm64-compose.md), [D-79](../../plan/tasks/D-79-stable-arm64-check.md) |
| 16 | Accord de principe pour un pilote Issues/Projects réversible de cinq tickets. Visibilité et données précises encore à valider. Généralisation à décider ensuite, sans accord pour [D-57](../../plan/tasks/D-57-github-ticket-transitions.md). | [D-56](../../plan/tasks/D-56-github-project-pilot.md), [D-57](../../plan/tasks/D-57-github-ticket-transitions.md) |
| 17 | Observer vingt PR avant de décider séparément de chaque protection. Aucun changement de règle autorisé. | [D-74](../../plan/tasks/D-74-observe-twenty-prs.md) puis [D-63](../../plan/tasks/D-63-required-checks-review.md) |

## Backend · 15 constats

**BE-01** — Lecture. Le verrou coordonne exports et restaurations. Une écriture ordinaire pourrait traverser la bascule, avec un risque pour le WAL ou les photos. À reproduire dans [C-97](../../plan/tasks/C-97-restore-maintenance.md).

**BE-02** — Lecture. Le seed recrée les unités et types absents et supprime une unité `dash` inutilisée. [C-96](../../plan/tasks/C-96-preserve-default-deletions.md) complète [C-19](../../plan/tasks/C-19-imports-case-insensitive-names.md) sur les redémarrages.

**BE-03** — Lecture. Les photos en trop échappent au contrôle et peuvent alourdir l’export. [C-100](../../plan/tasks/C-100-orphan-photo-cleanup.md) complète [C-69](../../plan/tasks/C-69-backup-restore-limits.md) et [C-70](../../plan/tasks/C-70-backup-photo-integrity.md). Volume inconnu.

**BE-04** — Lecture. L’extraction et les contrôles synchrones pourraient retarder la réponse de santé. Mesurer dans [C-97](../../plan/tasks/C-97-restore-maintenance.md) avant de modifier l’exécution.

**BE-05** — Lecture. L’unicité des catégories et unités est contrôlée avant l’écriture. Tester la course et l’atomicité dans [C-101](../../plan/tasks/C-101-transactional-name-checks.md).

**BE-06** — Lecture. Concentrer les règles de composition avec [C-76](../../plan/tasks/C-76-menu-composition-conflict.md) et [F-26](../../plan/tasks/F-26-copy-menu-draft.md) et celles de confirmation des bouteilles avec [C-103](../../plan/tasks/C-103-bottle-import-service.md), avant [C-93](../../plan/tasks/C-93-bottle-import-category-case-collision.md). Pas de déplacement général des routes.

**BE-07** — Lecture. Absence de rotation des copies avant restauration. [C-99](../../plan/tasks/C-99-pre-restore-retention.md) ne traite pas la copie avant migration.

**BE-08** — Lecture. La conversion de traductions renvoie `unknown` et peut répéter une valeur illisible dans les journaux. À vérifier lors du travail sur les contrats et traductions de [C-91](../../plan/tasks/C-91-export-unreadable-translations.md) et [C-94](../../plan/tasks/C-94-bottle-export-unreadable-translations.md), toujours en attente.

**BE-09** — Lecture. Le contrôle physique SQLite ne garantit pas les relations. [C-98](../../plan/tasks/C-98-restore-foreign-keys.md) doit refuser les violations avant remplacement.

**BE-10** — Lecture ciblée des tests. Couvrir le seed et les écritures simultanées dans [C-96](../../plan/tasks/C-96-preserve-default-deletions.md), [C-97](../../plan/tasks/C-97-restore-maintenance.md), [C-101](../../plan/tasks/C-101-transactional-name-checks.md) et [C-76](../../plan/tasks/C-76-menu-composition-conflict.md).

**BE-11** — Lecture. Deux contrôles des défauts de recette lisent à des moments différents. Les faire porter sur la même version dans [C-102](../../plan/tasks/C-102-recipe-write-conflicts.md).

**BE-12** — Hypothèse. Une attente expirée pourrait produire un 500. La version Prisma examinée différait du verrou. Mesurer sur la version verrouillée dans [C-101](../../plan/tasks/C-101-transactional-name-checks.md).

**BE-13** — Lecture. Des positions égales sont possibles sans ordre secondaire. Vérifier la concordance entre éditeur et carte publique avec [C-76](../../plan/tasks/C-76-menu-composition-conflict.md).

**BE-14** — Lecture. Plusieurs clés de noms coexistent. [C-103](../../plan/tasks/C-103-bottle-import-service.md) vérifie les doublons Unicode. [C-93](../../plan/tasks/C-93-bottle-import-category-case-collision.md) conserve les questions sur la résolution de catégories.

**BE-15** — Observations de lecture sur le vide et `null`, l’historique des migrations, les résumés d’erreur et les dépendances internes d’OpenAPI. À revoir lors des changements concernés, sans correctif transversal.

## Interface · 17 constats

| ID | Preuve et portée | Suite |
|---|---|---|
| V1 | Essai. Après échec de lecture, un ajout envoie une origine au lieu de trois. Sans saisie, aucune. L’effacement en base est déduit. | [E-107](../../plan/tasks/E-107-settings-load-failure.md) |
| V2 | Essai sur carte et bouteille. Le message est inerte et absent de l’arbre accessible, entièrement masqué à 375 × 667 et 320 × 568. Sa croix peut fermer la saisie. | [E-109](../../plan/tasks/E-109-modal-save-errors.md) |
| V3 | Essai. Lecture du stockage interdite, page vide avant l’API, même avec le réglage natif de Chromium. Fréquence et iframe inconnues. | [E-108](../../plan/tasks/E-108-public-js-headroom.md) puis [E-111](../../plan/tasks/E-111-guest-storage-denied.md) |
| V4 | Essai. Brouillon perdu après un 429, trois 500 ou trois coupures. Il survit à un 500 récupéré ou à une déconnexion détectée. | [E-110](../../plan/tasks/E-110-menu-refetch-draft.md) |
| V5 | Lecture. Le refus de confirmation des bouteilles impose de fermer. Réessayer après une réponse perdue pourrait doubler le stock. | [E-112](../../plan/tasks/E-112-bottle-import-recovery.md), à coordonner avec [E-87](../../plan/tasks/E-87-wizard-step-focus.md) et [E-101](../../plan/tasks/E-101-bottle-import-long-names.md) |
| V6 | Lecture. Sortir peut faire perdre les modifications d’une page ou d’une fenêtre. | [E-113](../../plan/tasks/E-113-unsaved-page-forms.md), [E-114](../../plan/tasks/E-114-unsaved-dialogs.md) |
| V7 | Lecture. Une catégorie saisie sans sélection est absente du filtre transmis à l’export. | [C-105](../../plan/tasks/C-105-filtered-bottle-export.md) |
| V8 | Lecture. Les recettes invalides d’un ZIP mixte sont écartées sans détail. | [E-116](../../plan/tasks/E-116-mixed-recipe-zip.md) |
| V9 | Lecture. Degré zéro, séparateur isolé et annonce des erreurs. Accents des adresses et recherche de cocktails à revoir à l’occasion. Contrastes à mesurer. | [E-118](../../plan/tasks/E-118-bottle-strength-groups.md), [E-107](../../plan/tasks/E-107-settings-load-failure.md) |
| S1 | Mesure antérieure d’[E-91](../../plan/tasks/E-91-recipe-text-200-percent.md), 139 986 octets gzip sur 140 000. Poids actuel et gain à mesurer. | [E-108](../../plan/tasks/E-108-public-js-headroom.md), distincte du CSS d’[E-95](../../plan/tasks/E-95-tailwind-test-only-rules.md) |
| S2 | Lecture. Les vues distinguent mal absence et relecture ratée. Certaines mutations ne relisent pas les usages ou les noms. | [E-107](../../plan/tasks/E-107-settings-load-failure.md), [E-110](../../plan/tasks/E-110-menu-refetch-draft.md), [E-117](../../plan/tasks/E-117-admin-related-queries.md) |
| S3 | Lecture. Un remplacement complet de recette ne vérifie pas la version lue. | [C-102](../../plan/tasks/C-102-recipe-write-conflicts.md) après [C-76](../../plan/tasks/C-76-menu-composition-conflict.md) |
| S4 | Lecture. Accents et langue de tri diffèrent selon les vues. | [E-119](../../plan/tasks/E-119-localized-search-order.md) |
| S5 | Lecture. Détails d’erreur et identification des cartes système recopiés. Vérifier la cohérence au prochain changement de contrat, notamment [C-76](../../plan/tasks/C-76-menu-composition-conflict.md). | Suivi en relecture |
| S6 | Lecture. Le CSS de recette dépend de la structure JSX. Aucun nouveau défaut démontré. | Garder les essais écran et impression d’[E-91](../../plan/tasks/E-91-recipe-text-200-percent.md) lors des ajouts |
| S7 | Lecture et essais V2/V3. Les doubles de dialogue et de stockage masquent certains défauts. | Parcours réels dans [E-107](../../plan/tasks/E-107-settings-load-failure.md), [E-109](../../plan/tasks/E-109-modal-save-errors.md), [E-111](../../plan/tasks/E-111-guest-storage-denied.md) et [E-112](../../plan/tasks/E-112-bottle-import-recovery.md) |
| S8 | Lecture. Clé de groupe dupliquée, dépendances entre requêtes et interface, pagination déjà connue. | [E-118](../../plan/tasks/E-118-bottle-strength-groups.md) pour la clé, autres points à l’occasion |

**Réseau lent** — Hypothèse complémentaire à S2, hors décompte. Un secours servi après trois secondes pourrait rester frais cinq minutes. [E-115](../../plan/tasks/E-115-slow-menu-refresh.md) doit évaluer les deux caches ensemble avec le service worker actif.

## Qualité et livraison · 11 constats

| ID | Preuve et portée | Suite |
|---|---|---|
| Q1 | Simulation. Douze copies interrompues puis une réussite évincent trois anciennes copies valides. La base active reste intacte. | [C-95](../../plan/tasks/C-95-atomic-pre-migrate-copy.md) |
| Q2 | Lecture. La CI teste sous émulation les dépendances backend ARM64. Aucun essai de démarrage des images complètes sur cette architecture, aucune panne démontrée. | [D-77](../../plan/tasks/D-77-compose-parity.md) à [D-79](../../plan/tasks/D-79-stable-arm64-check.md), distinctes de [D-73](../../plan/tasks/D-73-qemu-cpu-target-arch.md) |
| Q3 | Lecture. Une publication partielle pourrait décaler les deux alias. | [D-76](../../plan/tasks/D-76-paired-image-promotion.md) |
| Q4 | Lecture. Les scénarios actuels n’exercent pas le Compose de production courant. | Parité [D-77](../../plan/tasks/D-77-compose-parity.md), exécution [D-78](../../plan/tasks/D-78-native-arm64-compose.md) |
| Q5 | Mesure et lecture. Contrôles de scripts incomplets et tests qualité absents de la vérification complète. | [D-81](../../plan/tasks/D-81-workflow-check-parity.md) pour les tests, pas de reformatage général |
| Q6 | Lecture. Deux rapporteurs Playwright chargés par nom sont signalés à tort. | [D-80](../../plan/tasks/D-80-playwright-reporter-entries.md) |
| Q7 | Lecture. Suites et budget sont définis séparément en CI et localement. | [D-81](../../plan/tasks/D-81-workflow-check-parity.md) |
| Q8 | Incident observé une fois sur 162 exécutions E2E terminées. Téléchargement de binaire expiré, compilation de secours impossible. | Suivi dans [D-47](../../plan/tasks/D-47-dependabot-ignored-majors.md) |
| Q9 | Lecture. Node 24 et TypeScript 5.9 restent les références du paquet E2E. | [D-82](../../plan/tasks/D-82-e2e-node-typescript.md) |
| Q10 | Mesure CI. Lignes et branches dépassent 96 % dans les deux paquets pour des minima globaux à 60 %. | [D-75](../../plan/tasks/D-75-coverage-floors.md) |
| Q11 | Lecture. Le simulateur du pilote reste entretenu avant son lancement. | [D-56](../../plan/tasks/D-56-github-project-pilot.md) et [D-57](../../plan/tasks/D-57-github-ticket-transitions.md) restent bloquées |

**Observation des contrôles** — Le relevé antérieur de runs ne remplace pas l’échantillon de vingt PR. [D-74](../../plan/tasks/D-74-observe-twenty-prs.md) collecte les résultats au dernier SHA. [D-63](../../plan/tasks/D-63-required-checks-review.md) réserve au propriétaire les décisions distinctes sur Chromium, les dépendances arm64 et CodeQL sur `develop`.

## Mesures et refactorisations

Sept des neuf fichiers suivis dépassent les repères historiques de [C-33](../../plan/tasks/C-33-cocktail-service-import.md), [E-05](../../plan/tasks/E-05-crud-pages-refactor.md) à [E-08](../../plan/tasks/E-08-import-wizards-refactor.md) et [E-11](../../plan/tasks/E-11-public-menu-ux.md). Formatage et documentation expliquent plusieurs écarts. Les gestionnaires de la route des cocktails restent courts. Entre v1.23.0 et l’audit, le nombre de fonctions de production au-dessus de 10 passe de 19 à 28, dont 15 liées aux imports.

Privilégier la transaction de confirmation ([C-103](../../plan/tasks/C-103-bottle-import-service.md)), les transitions de l’assistant ([E-112](../../plan/tasks/E-112-bottle-import-recovery.md)), les sources de recette ([C-104](../../plan/tasks/C-104-recipe-import-references.md)) et l’état des correspondances ([E-104](../../plan/tasks/E-104-settled-row-red-status.md)). Caractériser chaque comportement avant extraction. Les scores ne suffisent ni à rouvrir [C-83](../../plan/tasks/C-83-recipe-import-bottle-resolution.md) ou [E-91](../../plan/tasks/E-91-recipe-text-200-percent.md) ni à justifier une réécriture générale.
