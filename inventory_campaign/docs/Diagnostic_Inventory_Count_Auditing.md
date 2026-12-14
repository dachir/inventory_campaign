# Inventory Count Auditing · Diagnostic et consigne pour Codex

**Source analysée** — `inventory_campaign(8).zip` du 14 décembre 2026, version Python `0.2.0`, ressources d’audit `v=021`.

**Conclusion** — Le lien du Workspace vise la bonne page. Le formulaire de campagne et le rapport ouvrent toujours l’interface par-dessus leur propre écran. La priorité est de garantir que la campagne demandée, le tableau visible et les appels au serveur correspondent à une seule et même campagne.

## Ce que le ZIP permet de vérifier

| Entrée | Comportement constaté dans les sources |
|---|---|
| Workspace → Campagnes inventaire → 3. Traitement | Lien de type Page vers `inventory-count-auditing`. Le lien vers le DocType Inventory Campaign est distinct. |
| `/app/inventory-count-auditing` | Affiche un champ Link vers Inventory Campaign et un bouton Ouvrir. Choisir une campagne seul ne lance pas l’audit. |
| Même URL avec `?campaign=…` ou `?inventory_campaign=…` | Le gestionnaire `on_page_show` utilise les options de route pour renseigner le champ et lancer l’ouverture. |
| Bouton du formulaire Inventory Campaign | Appelle directement `inventory_campaign.open_review(frm.doc.name)`. L’adresse du formulaire reste affichée. |
| Bouton du rapport Inventory Cross-Session Duplicates | Appelle le même lanceur avec la campagne du filtre et une actualisation à la fermeture. Le script réellement enregistré dans le Report du site reste à comparer au fichier livré. |

Le lien Workspace est défini dans `inventory_campaign/inventory_campaign/workspace/campagnes_inventaire/campagnes_inventaire.json`, autour de la ligne 151. Tous les chemins de code de cette note sont relatifs à la racine du dépôt.

## Corrections à demander à Codex

### 1. Garantir l’identité de la campagne pendant toute la navigation

**Cas reproduit en local.** Ouvrir une campagne fictive A. Pendant que son cadre existe encore, déclencher `on_page_show` avec une campagne B. Dans la simulation, le champ de la page passe à B tandis que le cadre affiche toujours A. Aucun chargement de B ne s’effectue. Les appels du cadre existant conservent A. Aucune écriture erronée n’a été constatée.

- Dans `inventory_campaign/inventory_campaign/page/inventory_count_auditing/inventory_count_auditing.js`, lignes 41 à 49, le champ change avant que le lanceur confirme la transition.
- Dans `inventory_campaign/public/js/count_review.js`, lignes 4 à 21, la présence d’un cadre existant interrompt l’ouverture sans vérifier son identifiant de campagne. Le cadre est attaché au corps de la page, en dehors du conteneur Desk qui change lors de la navigation.
- Associer explicitement chaque cadre à sa campagne. Pour la même campagne, réutiliser le cadre. Pour une autre campagne, demander au cadre actif s’il peut être fermé. En cas de modifications non enregistrées, laisser l’utilisateur annuler la navigation ou abandonner explicitement ses modifications. Si l’utilisateur annule, rétablir A dans le champ et l’adresse.
- Éviter qu’une réponse tardive de A puisse remplacer B. Gérer la sortie de la page, le bouton Retour et la restauration du défilement. Après un échec de chargement, laisser un sélecteur utilisable, un message et une possibilité de réessayer.

**Critère d’acceptation** — À tout instant, le titre, la campagne active, les données visibles, la révision et la campagne transmise aux appels de sauvegarde et de génération concordent. Tester également un changement rapide A → B pendant le chargement.

### 2. Unifier les points d’entrée

Faire de `/app/inventory-count-auditing` la destination commune du Workspace, du formulaire et du rapport. Transmettre la campagne si elle est connue et la conserver dans l’adresse pour l’actualisation ou le partage du lien. Éviter les ouvertures en double. Conserver la protection du formulaire non enregistré et le rafraîchissement du rapport au retour.

- Formulaire dans `inventory_campaign/inventory_campaign/doctype/inventory_campaign/inventory_campaign.js`.
- Script de rapport livré dans `integration/count_review_0.1.0/report/inventory_cross_session_duplicates.js`. Vérifier aussi le champ JavaScript du rapport personnalisé installé. Une modification du fichier seul ne démontre pas que la base a été mise à jour.
- Garder le tableau et le volet de droite existants dans `inventory_campaign/public/review/`. Réutiliser le moteur de décision JSON et les contrôles de génération.
- Sans campagne, afficher un sélecteur clairement identifié. Pour réduire les clics, proposer l’ouverture à la sélection d’une campagne valide en évitant de déclencher un second chargement lors du préremplissage.

### 3. Aligner l’accès à la page et les droits réels

La page déclare cinq rôles. Dans les DocTypes du ZIP, seuls System Manager et Stock Manager disposent directement du droit de lecture sur Inventory Count Session. La méthode `_load` dans `inventory_campaign/api/count_review.py`, lignes 48 à 64, exige la lecture de la campagne, des sessions et des comptages. Un utilisateur qui possède seulement Inventory Campaign Manager, Inventory Campaign Operator ou Stock User peut donc voir l’entrée et se heurter à un refus. Vérifier les autres rôles et les permissions personnalisées du site avant toute conclusion sur un compte réel.

Afficher les actions d’édition en fonction des droits effectifs et conserver les contrôles côté serveur. Ne pas étendre les permissions de stock à tous les utilisateurs pour résoudre un problème de navigation.

### 4. Distinguer une erreur de données d’un problème de route

Le lanceur appelle `load_review` avant de créer le cadre. Si cet appel échoue, les trois onglets ne peuvent pas apparaître. La note `integration/count_review_0.2.0/RECETTE_LOCALE.md` signale sur **IC-2026-01044** des lignes dont le statut est incohérent avec celui de la session. La note de la version 0.1.0 précise que deux enfants étaient en brouillon et signale des instantanés agrégés sans emplacement exploitable. Ces constats datent de la recette consignée dans les archives.

Faire confirmer l’état actuel en lecture seule. Ne pas changer les docstatus, fabriquer des positions historiques, lever les contrôles ou générer des pièces pour contourner l’erreur. Vérifier également que le code web et celui des workers correspondent à la version livrée. La note 0.2.0 indique que leur redémarrage coordonné restait en attente au moment de sa rédaction.

## Vérifications effectuées et limites

- 35 tests Python réussis sur l’archive reçue. Contrôle de syntaxe JavaScript réussi.
- Essais dans Chromium avec le JavaScript de la nouvelle page, le lanceur et le tableau du ZIP. Le cadre Frappe, les campagnes et les réponses serveur étaient simulés. Ouverture par bouton et par les deux options, fermeture, erreur simulée et changement de campagne testés.
- Les trois onglets, le volet à droite, les quatre emplacements d’un cas de doublon, l’édition de 5K, le recalcul et le verrouillage après validation ont été vérifiés localement. Les essais d’enregistrement sont restés en mémoire.
- La page de connexion du serveur de développement a été atteinte. La page authentifiée, la recherche Desk, les paramètres réels des rôles et les processus actifs restent à contrôler sur site. Aucun fichier applicatif de l’archive ni aucune donnée d’inventaire n’a été modifié.

### Repères Frappe v15.121.1

Le [routeur](https://github.com/frappe/frappe/blob/v15.121.1/frappe/public/js/frappe/router.js#L549-L565) alimente les options de route depuis l’URL. Le [gestionnaire de pages](https://github.com/frappe/frappe/blob/v15.121.1/frappe/public/js/frappe/views/pageview.js#L93-L108) appelle les événements de chargement et d’affichage. Le [conteneur Desk](https://github.com/frappe/frappe/blob/v15.121.1/frappe/public/js/frappe/views/container.js#L65-L82) masque l’ancienne page et affiche la nouvelle.
