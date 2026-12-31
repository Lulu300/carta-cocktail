---
id: E-154
title: "Enregistrement d’une recette sans réponse : dire que l’issue est inconnue"
phase: E
lane: frontend
criticite: basse
effort: M
status: todo
owner: agent
depends_on: [E-153]
touches: [frontend/src/queries/cocktails.ts, frontend/src/components/admin/cocktails/CocktailEditor.tsx, frontend/src/pages/admin/CocktailFormPage.test.tsx, frontend/src/i18n/locales/admin/fr.json, frontend/src/i18n/locales/admin/en.json]
sources: []
branch:
pr:
---

## Contexte

Relevé le 31 décembre 2026 pendant un contrôle privé d’[E-153](E-153-refused-hidden-preference.md). Quand aucune réponse n’arrive à l’enregistrement d’une recette, la notification reprend le texte brut du navigateur, en anglais dans l’interface française.

[E-25](E-25-login-error-messages.md), [E-50](E-50-restore-network-error-message.md) et [E-55](E-55-backup-export-cut-message.md) ont remplacé ce texte à la connexion, à la restauration et à l’export de sauvegarde. [E-45](E-45-unreachable-server-message.md) traduit les réponses HTTP sans message du backend et laisse volontairement passer une absence de réponse. Aucune ne couvre l’éditeur de recettes.

**Décision du 31 décembre 2026.** Après une création sans réponse, un nouvel enregistrement du même brouillon avertit du risque de doublon et attend une confirmation avant tout nouvel envoi. La question et la réponse exacte sont au Journal.

## Problème constaté

`send()` (`services/http.ts`) transmet telle quelle la `TypeError` de `fetch`. `useEntityMutation` (`queries/crud.ts`) la passe à `toast.error`, qui affiche `error.message` (`components/ui/ToastStore.ts`). Rien n’indique que la recette est peut-être déjà enregistrée.

### Ce que montre chaque montage

| Montage | Ce qu’il montre | Ce qu’il ne montre pas |
| --- | --- | --- |
| Chromium, API simulée, sur `dac68a67` (branche d’E-153). POST ou PUT interrompu | « Failed to fetch » en français et en anglais, en création et en modification. Saisie conservée, aucun renvoi pendant 31 s simulées | Ce qu’un serveur aurait enregistré |
| Vraie application sous jsdom, API simulée, sur `d875607b`. Création ajoutée au magasin simulé, puis erreur réseau. En français | Texte brut de l’environnement de test, saisie conservée, liste en cache non relue, second POST identique au second clic | Un vrai navigateur ou serveur, la modification, l’anglais |
| Express et SQLite réels, sur `d875607b`. Même requête envoyée deux fois, les deux réponses reçues | Deux POST identiques donnent deux recettes. Deux PUT identiques n’en ajoutent aucune | Une coupure, des envois simultanés, l’interface |

Aucun essai ne réunit l’interface, le serveur réel et une coupure. Le parcours complet reste une déduction de ces trois résultats.

### Création et risque de doublon

- **Interface réelle et API simulée.** Après l’erreur, « Enregistrer » redevient actif. Un second clic envoie un second POST au corps identique. Les deux recettes affichées ensuite viennent du magasin simulé et ne prouvent rien sur le backend.
- **Serveur réel, sans coupure.** Les deux POST reçoivent un 201 avec deux identifiants. SQLite contient deux recettes de même contenu, et rien dans la seconde réponse ne signale la première. Le nom n’est volontairement pas unique ([C-07](C-07-schema-integrity.md)).
- **Conséquence.** Si la première création a abouti sans que sa réponse arrive, enregistrer de nouveau le même brouillon peut créer un doublon.

### Pourquoi la liste ne suffit pas

- **Liste en cache encore fraîche.** Les données restent fraîches pendant 30 secondes (`queries/queryClient.ts`) et l’échec ne les périme pas. Dans l’interface simulée, le retour à la liste 2,36 s après sa lecture n’a déclenché aucun GET. La recette déjà présente dans le magasin simulé n’apparaissait pas.
- **Liste périmée.** Avec une horloge avancée de 31 s, la liste a été relue et la recette est apparue.
- **Liste relue.** Elle réduit le risque sans l’écarter. La lecture peut précéder la fin de l’écriture, donc une recette absente ne prouve pas un échec. Une recette de même nom peut aussi être plus ancienne. Ces deux cas sont déduits et n’ont pas été essayés.

### Modification

Répéter le même PUT n’a pas créé de recette sur le serveur réel. Les lignes, les étapes et la préférence sont recréées avec de nouveaux identifiants, pour un contenu identique. Une modification faite par quelqu’un d’autre entre les deux envois n’a pas été testée et relève de [C-102](C-102-recipe-write-conflicts.md). L’éditeur traite déjà un PUT sans réponse comme non confirmé depuis [E-142](E-142-reselect-deleted-bottle.md).

## Ce qu'il faut faire

Ne rien commencer avant la fusion d’E-153 et le recalcul du lot.

### Message et relecture

1. Remplacer le texte du navigateur par un message traduit, un pour la création et un pour la modification. Il commence par « Aucune réponse reçue », sans conclure sur l’état du serveur, et dit que la recette est peut-être déjà enregistrée. Il n’annonce ni échec ni succès.
2. Périmer les lectures antérieures à l’envoi, pour que la liste ou la recette ouverte ensuite soit relue. `invalidatesOnError` existe déjà dans `useEntityMutation`.
3. Se limiter aux deux mutations de `queries/cocktails.ts`, utilisées par le seul éditeur.

Textes proposés, à relire dans la PR :

| | Français | Anglais |
| --- | --- | --- |
| Création | Aucune réponse reçue. La recette est peut-être déjà créée. Vérifiez la liste des cocktails avant d’enregistrer de nouveau. | No response received. The recipe may already have been created. Check the cocktail list before saving again. |
| Modification | Aucune réponse reçue. Les modifications de la recette sont peut-être déjà enregistrées. | No response received. The changes to the recipe may already have been saved. |

### Confirmation avant un second envoi, en création

1. Retenir dans l’éditeur qu’une création est restée sans réponse. Ce risque suit le brouillon, même si la saisie change ensuite. Il cesse quand une création aboutit ou quand l’éditeur est quitté. Un refus reçu au second envoi ne l’efface pas, car il ne dit rien du premier.
2. Tant que ce risque existe, tout nouvel enregistrement valide ouvre une confirmation qui avertit du doublon possible, qu’il vienne d’un clic ou du clavier. Aucun POST ne part avant une réponse positive et distincte. Demander de nouveau à chaque enregistrement à risque.
3. Une touche maintenue, un double clic ou une double soumission ne valent pas confirmation et n’ouvrent pas deux questions.
4. Annuler, par le bouton ou par Échap, n’envoie rien et garde toute la saisie, la photo choisie et la question de sortie. Le focus revient à un contrôle visible de l’éditeur.
5. Ne rien demander avant une modification. Répéter un PUT n’ajoute pas de recette.

Réutiliser `useConfirm`. Textes proposés, à relire dans la PR :

| | Français | Anglais |
| --- | --- | --- |
| Titre | Enregistrer de nouveau cette recette ? | Save this recipe again? |
| Message | Le premier envoi est resté sans réponse. La recette est peut-être déjà créée. Un nouvel envoi peut créer un doublon. | The first attempt got no response. The recipe may already have been created. Saving again may create a duplicate. |
| Action | Enregistrer quand même | Save anyway |

## Critères d'acceptation

- [ ] Sans réponse HTTP, la création et la modification affichent leur message en français et en anglais, jamais le texte du navigateur.
- [ ] Le message présente l’issue comme inconnue et ne conclut pas sur l’état du serveur.
- [ ] Aucun renvoi automatique. Une requête ne part qu’après une action volontaire.
- [ ] Après une création sans réponse, un nouvel enregistrement du même brouillon, au clic ou au clavier, affiche l’avertissement de doublon en français et en anglais. Aucun POST ne part avant une confirmation distincte, puis un seul part.
- [ ] Entrée maintenue, un double clic ou une double soumission ne confirment jamais et n’envoient rien.
- [ ] Annuler n’envoie rien et conserve la saisie, la photo et la question de sortie. L’enregistrement suivant demande de nouveau.
- [ ] La confirmation reste demandée si la saisie change, si le second envoi est refusé ou s’il reste sans réponse. Elle ne l’est ni pour une première création, ni après une création réussie, ni pour une modification.
- [ ] Toute la saisie est conservée, y compris la photo choisie. « Enregistrer » redevient actif et la question de sortie reste posée.
- [ ] Après l’échec, ouvrir la liste ou la recette déclenche une nouvelle lecture, même moins de 30 secondes après la précédente. En modification, elle n’efface aucune saisie.
- [ ] Les réponses HTTP gardent leur message, dont 400 avec ligne et champ, 429, 500 avec message du serveur et 504 sans message.
- [ ] Une erreur survenue hors de la requête n’est pas présentée comme une absence de réponse.

## Tests à ajouter ou adapter

Dans `CocktailFormPage.test.tsx`, avec une API simulée :

- Création et modification sans réponse, dans les deux langues. Vérifier le message, l’absence du texte brut et de tout succès, la saisie et une seule requête.
- Création ajoutée au magasin simulé, puis réponse perdue. La liste ouverte aussitôt est relue. Prévoir aussi une relecture qui ne contient pas encore la recette, sans annonce d’échec.
- Second enregistrement en création, au clic puis avec Entrée. Compter les POST avant la question, après l’annulation et après la confirmation, et vérifier le corps envoyé. Couvrir l’annulation par Échap, la photo choisie et la question de sortie.
- Entrée maintenue depuis un champ puis sur la question ouverte, double clic et double soumission. Aucun POST sans confirmation distincte.
- Second envoi refusé en 400, puis sans réponse. L’enregistrement suivant demande encore. Après une création réussie dont l’éditeur reste ouvert, l’enregistrement suivant est un PUT sans question.
- Formulaire invalide après une perte. Les erreurs s’affichent sans ouvrir la question.
- Témoins sans question : première création, création refusée en 400 ou 429, modification sans réponse.
- Modification écrite dans le magasin simulé, puis réponse perdue. La relecture garde les champs modifiés, comme dans les essais d’E-142.
- Témoins 400, 429, 500 et 504 inchangés.
- Le test « reads the bottles again only for that refusal » simule déjà une coupure sans vérifier la notification. Le compléter et garder son contrôle de zéro relecture des bouteilles.

## Points d'attention

- **Transport partagé.** Ne pas modifier `services/http.ts`. E-45 y garde la `TypeError`, dont dépendent d’autres écrans.
- **Détection.** E-50 et E-55 testent `TypeError` autour du seul appel (`orNoAnswer`, local à `SettingsPage.tsx`). Suivre ce principe. `atDispatch` s’exécute aussi dans la mutation et doit rester hors du test. Une extraction commune toucherait `SettingsPage.tsx`, à justifier au Journal et dans `touches`.
- **Issue non confirmée.** `isConfirmedRefusal` ne reconnaît qu’une `ApiError` de moins de 500. L’erreur affichée ne doit pas en devenir une, sinon l’éditeur croirait à un refus certain.
- **E-153.** Un refus 400 est une réponse certaine, qui désigne une bouteille sur sa ligne. L’absence de réponse ne désigne rien et laisse l’issue ouverte. Garder les deux messages séparés et ne pas changer « introuvable lors d’un essai précédent ».
- **Refus après une perte.** Un 400 au second envoi prouve que ce second envoi est refusé. Il ne dit rien du premier.
- **Focus de la question.** `ConfirmDialog` donne le focus à l’action de confirmation, sauf avec le ton `danger` qui le donne à « Annuler ». Une touche Entrée encore enfoncée à l’ouverture pourrait donc confirmer. À essayer aussi dans un navigateur, car jsdom ne reproduit pas toute la répétition des touches.
- **Envoi pendant la question.** L’éditeur bloque déjà un second envoi en cours. Garder ce blocage pendant l’attente de la réponse et capturer la saisie au bon moment, sans perdre une suppression confirmée de bouteille (E-142).
- **Réponse 502 ou 504.** Son issue peut aussi être inconnue, mais la décision ne porte que sur l’absence de réponse. Garder le comportement actuel et signaler tout besoin d’extension au propriétaire.
- **Vérifier la liste fait quitter l’éditeur.** Dans l’essai simulé, le lien « Cocktails » ouvre « Quitter cette page ? ». Le texte ne doit pas laisser croire que le brouillon survivra à ce départ.
- **Départ de la page.** La notification peut s’afficher après avoir quitté l’éditeur. Elle doit se comprendre seule.
- **Relecture en modification.** Elle peut remplacer la référence de l’éditeur (E-142). Si elle présente un risque, périmer le cache sans relire la recette ouverte.
- **Réponse coupée.** Une réponse 2xx interrompue pendant sa lecture peut aussi donner une `TypeError`. L’issue est tout aussi inconnue pour l’éditeur. Vérifier que le texte retenu convient à ce cas.
- **Hors connexion.** Un envoi mis en pause avant son départ n’est pas une réponse perdue. Ne pas changer ce comportement.
- **Fichiers communs.** C-102 et F-30 couvrent aussi `queries/cocktails.ts`. Recalculer le lot avant toute activation.
- **Hors périmètre.** Import de recettes, envoi de la photo après l’enregistrement, autres formulaires, `common.serverUnavailable`, protection du serveur contre les doublons.

## Journal

- 2026-12-31 — Fiche préparée après l’observation faite pendant le contrôle d’E-153, par lecture du code et de données simulées.
- 2026-12-31 — Étude privée de la création sur `d875607b`, vraie application sous jsdom et API simulée. Liste fraîche non relue et recette absente, liste périmée relue et recette visible, second POST identique au second clic. Coupure et péremption simulées.
- 2026-12-31 — Contrôle privé du serveur sur `d875607b`, Express et SQLite réels. Deux POST identiques créent deux recettes, deux PUT identiques n’en ajoutent aucune. Toutes les réponses ont été reçues, donc ce n’est pas un essai de coupure.
- 2026-12-31 — Question posée au propriétaire : « Pour E-154, si aucune réponse n’arrive après la création d’une recette, elle peut déjà être enregistrée. Le serveur accepte deux créations identiques. Que faire si tu cliques à nouveau sur “Enregistrer” dans ce brouillon ? » Option A, avertir du risque de doublon et demander confirmation avant un second envoi. Option B, afficher un message invitant à vérifier la liste et laisser le second envoi libre. Aucune réponse à ce jour.
- 2026-12-31 — Condition de reprise : réponse explicite du propriétaire. Consigner alors son choix, préciser le dernier critère, les tests et `touches`, puis passer à `todo` et `owner: agent`. L’activation attend aussi la fusion d’E-153 et le recalcul du lot.
- 2026-12-31 — Décision du propriétaire. Réponse exacte : « Avertir du risque de doublon et demander confirmation avant un second envoi (recommandé) ». Condition de reprise remplie, passage à `todo` et `owner: agent`. Les alternatives restent dans la question ci-dessus.
- 2026-12-31 — Étapes, critères et tests précisés. `CocktailEditor.tsx` rejoint `touches`, car il lance la création et connaît le brouillon. L’effort passe de S à M à cause de la confirmation et de ses cas au clavier. Aucun code écrit. L’activation attend la fusion d’E-153 et le recalcul du lot.
