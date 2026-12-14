# Revue des comptages dans ERPNext v15

**Mission pour Codex** — Intégrer la version 0.1.0 dans une branche de recette de l’application `inventory_campaign`. Comparer les fichiers modifiés avec le dépôt réellement installé, migrer une copie isolée du site, raccorder le rapport personnalisé existant et exécuter la recette ci-dessous. Fournir le diff, les résultats et les réserves avant toute mise en production. Ne rien générer sur la campagne de production pendant les tests.

La base de la livraison est `inventory_campaign(6).zip`, version applicative 0.0.1. Son empreinte SHA-256 est `6e6b3cf7a135de85e37e2dee494c4fa828cbeb36276a820f19ab146904c09b98`. Les scripts du rapport sont adaptés de `inventory_cross_session_duplicates_report(2).zip`. Le code mobile, les référentiels et les paramètres métier existants sont conservés.

## 1. Contenu et premier essai

| Emplacement dans l’archive | Usage |
|---|---|
| `inventory_campaign/` | Racine du dépôt de l’app, à rapprocher de `apps/inventory_campaign/`. Dans le ZIP de changements, seuls les fichiers nouveaux ou modifiés sont présents. |
| `report/` | Les deux scripts à installer dans le Report personnalisé existant. Ce dossier reste hors des assets publics. |
| `reference/Inventory_Count_Review.html` | Démonstration autonome. Ouvrir dans Chrome ou Edge. Les 11 lignes sont fictives et la sauvegarde est locale. Le bouton Fermer propose la réinitialisation. |
| `CHANGEMENTS.md` | Liste des fichiers touchés dans l’application et empreintes de leurs versions initiales. |
| `SHA256SUMS` | Empreintes de livraison à vérifier à la racine après extraction. |

Pour essayer la maquette, ouvrir **Quantités ou statuts différents**, déplier **Détail** sur ART-003 dans S-001. Le comptage donne 1 en R et 1 en 5K face à 2 en 5K. Corriger la quantité retenue sur la ligne, répartir le même total dans le volet, puis préparer et valider. Sur ART-006, choisir une origine parmi les deux possibilités ou décider manuellement. Aucun appel vers ERPNext ne part de ce fichier.

## 2. Installer sur une copie de recette

1. Identifier le dépôt et la branche de référence, relever les versions Frappe et ERPNext, les éventuelles personnalisations des DocTypes et les scripts actifs. Sauvegarder la base, les fichiers et les deux scripts du rapport. La version visée est Frappe 15 avec Python 3.10 ou ultérieur et MariaDB.
2. Comparer les empreintes de départ dans `CHANGEMENTS.md`. Fusionner les fichiers sous `inventory_campaign/` dans la racine du dépôt de l’app. Préserver les différences propres au site, le dépôt Git et les fichiers de configuration locaux. Le ZIP complet conserve les sources utiles du ZIP fourni. Le ZIP de changements se superpose uniquement à la même base.
3. Vérifier dans les métadonnées du site que `Inventory Session Item.custom_review_decision_json` est disponible. Si un Custom Field homonyme a déjà été créé, examiner sa structure et son contenu avant la migration pour éviter une collision. La définition livrée est un champ JSON natif, caché, en lecture seule et sans copie. Il ne faut pas le créer une deuxième fois. Aucune reprise massive de l’historique n’est nécessaire.
4. Vérifier les dépendances locales déjà utilisées par le moteur de l’app, en particulier `Warehouse.branch`, `Stock Ledger Entry.quality_status`, les statuts A, Q, R et 5K, la conversion CT et la succursale de la campagne. Contrôler les rôles, la prise en charge des rapports Python personnalisés et la présence d’un worker de file `long`.
5. Avec le code fusionné et depuis le répertoire du bench de recette, adapter la variable de site et exécuter les commandes ci-dessous. Vérifier les autres applications installées avant la migration, qui s’applique au site entier.

```bash
SITE=nom-du-site-de-recette
bench --site "$SITE" list-apps
bench --site "$SITE" backup --with-files
(cd apps/inventory_campaign && ../../env/bin/python -m unittest inventory_campaign.tests.test_count_review -v)
bench --site "$SITE" migrate
bench build --app inventory_campaign
bench --site "$SITE" clear-cache
```

Redémarrer les services web et les workers de recette selon le mode d’exploitation du bench. Vérifier que les deux URL relatives `/assets/inventory_campaign/js/count_review.js` et `/assets/inventory_campaign/review/index.html` sont servies depuis la même origine que Desk. Le second fichier est un support d’affichage initialisé par le lanceur. Il ne contient aucune donnée d’inventaire. Seul le fichier autonome du dossier `reference` fonctionne directement sur disque.

### Raccorder le rapport

Ouvrir **Report → Inventory Cross-Session Duplicates**. Conserver le nom, les rôles autorisés, **Script Report**, **Reference DocType = Inventory Session** et **Is Standard = No**. Remplacer le contenu de **Report Script** par `report/inventory_cross_session_duplicates.py` et le JavaScript par `report/inventory_cross_session_duplicates.js`. Vérifier qu’il n’existe qu’un filtre `inventory_campaign` obligatoire de type Link vers Inventory Campaign. Le Python inline appelle la méthode de lecture autorisée `inventory_campaign.api.count_review.duplicate_rows`, puis construit les 16 colonnes d’origine. Tester cet appel dans le bac à sable Python du site et conserver les restrictions de sécurité du serveur.

Sur le formulaire **Inventory Campaign**, le bouton **Revue des comptages** ouvre la même interface que celui du rapport. Le rapport ne présente que les doublons encore ouverts. L’interface traite le périmètre complet de la campagne, y compris les lignes uniques. Elle fonctionne aussi quand il ne reste aucun doublon.

## 3. Règles métier à conserver

### Périmètre

Le serveur sélectionne les sessions soumises de la campagne et les lignes ayant article et emplacement physique. Il lit les détails `table_uawl` des **Inventory Count Session** en brouillon ou soumises. Il réserve les identifiants de `sources[].row_id` et `sources[].duplicate_row_ids`, puis les retire de la requête. Une condition SQL `NOT EXISTS` retire aussi les couples article–emplacement déjà présents, même lorsque la filiation est incomplète. Une simple apparition dans `historical.system_occurrences[].source_row_ids` est un indice de stock et ne démontre pas qu’une ligne physique a été traitée.

Les états terminaux `Generated`, `Excluded` et `Corrected` sont filtrés en SQL. Une décision de ce lot qui est validée en attente de génération reste consultable et verrouillée dans la revue. Aucun onglet d’historique n’est ajouté. Une ancienne pièce annulée seule ne réserve plus son couple. Les nouveaux marqueurs terminaux, eux, restent en place après annulation ou suppression d’un brouillon. Une réouverture après annulation nécessite une décision métier et une procédure auditée. Ne pas effacer automatiquement ces marqueurs.

### Les trois onglets

| Onglet | Décision |
|---|---|
| Doublons identiques | Même article et emplacement, mêmes quatre composantes. Une ligne est conservée par tirage pseudo-aléatoire stable sur les identifiants. L’utilisateur peut changer la sélection. Les quantités totales sont verrouillées. |
| Quantités ou statuts différents | Les totaux ou les composantes diffèrent. Cocher les lignes à écarter ou préparer la ligne à garder. Une seule doit rester. Saisir la quantité retenue dans la grille. |
| Lignes uniques | L’utilisateur peut corriger la quantité et sa répartition. La ligne reste toujours retenue. |

La ligne exclue reste barrée en rouge et consultable. **Détail** ouvre le tableau coulissant sur toutes les lignes, y compris après validation. Le volet ne contient que les colonnes A, Q, R, 5K et Total. Les commandes et le choix de l’origine restent à gauche. Le menu (…) donne accès au mobile, aux soldes archivés, au commentaire et au recomptage.

### Qualité et mouvements

- La quantité comptée est la somme des utilisables, endommagées, à vérifier et obsolètes. La proposition affecte les pièces à vérifier à Q, les endommagées et obsolètes à R, et les utilisables au statut rapproché ou à A en l’absence de correspondance.
- Le rapprochement porte sur la quantité physique d’origine et le stock positif archivé dans `system_stock_json`. Il privilégie le même emplacement. Une autre origine de quantité égale constitue une proposition de déplacement. Une origine déjà consommée ou correspondant à un autre groupe physique est indisponible.
- Les origines ambiguës ou disputées exigent un choix explicite. Le filtre **Déplacements** permet de contrôler les autres propositions et de les remplacer par une décision manuelle. La confirmation d’un déplacement crée une contrepartie à l’origine. Aucun autre emplacement distant ne doit être soldé.
- La ligne ERPNext montre les soldes historiques positifs de l’emplacement physique. Le tiret indique l’absence de solde positif enregistré. Le calcul reprend alors une base historique nulle pour cette clé, comme le moteur d’origine. Vérifier que les instantanés sont complets avant toute génération.
- Le total A + Q + R + 5K doit égaler la quantité retenue à six décimales. Les valeurs négatives, infinies ou non numériques sont rejetées. À l’emplacement compté, chaque statut positif historique absent du choix final reçoit une quantité comptée nulle pour constater la différence. Une ligne retenue à zéro est conservée.

### Sauvegarde et génération

**Enregistrer** sauvegarde les modifications en cours. **Préparer** conserve la ligne choisie et marque les autres du groupe. **Valider** enregistre les groupes prêts sur toutes les pages de l’onglet, même si un filtre est actif. Toute incertitude, tout recomptage et toute ventilation incomplète bloquent la génération finale. L’aperçu simple décrit la sélection provisoire. L’aperçu final relit les décisions côté serveur et indique le nombre de détails et de déplacements avant confirmation.

La validation conserve dans le JSON enfant la décision, les quantités d’origine et corrigée, les trois répartitions, la correspondance, les identifiants, l’auteur, la date, le commentaire et les valeurs nécessaires à une reprise. Le service écrit ce champ directement sur les enfants soumis et actualise `modified` et `modified_by` sur les lignes et parents concernés. Le contrôle d’accès précède l’écriture. Les quantités mobiles et `system_stock_json` restent inchangés. La dernière décision remplace la précédente. Il ne s’agit pas d’un journal exhaustif des révisions.

Après confirmation, le worker regroupe les décisions par session source et insère **un brouillon par session ayant au moins une ligne retenue**. Les statuts différents et les contreparties de déplacement peuvent produire plusieurs détails par ligne. Un ancien comptage partiel reste intact. Le nouveau brouillon ne reprend que le reliquat. Les lignes retenues sans écart sont incluses. Les deux anciennes actions de génération sont protégées contre le retraitement des décisions de revue.

Le stock courant provient de `_query_inventory_snapshot`. Le calcul partagé applique `physique ajusté = stock courant + physique retenu historique − stock système historique`, puis divise par le facteur CT. Le détail cible conserve les preuves dans `source_inventory_json` avec `transfer_mode = campaign_review`. Une valeur ajustée négative reste en brouillon et bloque la soumission selon le contrôleur existant. Les identifiants cibles sont inscrits sur les décisions de chaque groupe, y compris sur les lignes exclues.

Aucun appel à `submit()` ni aucune création de Stock Entry dans la revue. Une soumission manuelle ultérieure d’un comptage déclenche les règles existantes de l’app. Elle se situe hors du périmètre de cette livraison.

## 4. Carte du code

Les chemins ci-dessous sont relatifs au dépôt de l’app.

| Fichier | Responsabilité |
|---|---|
| `inventory_campaign/utils/count_review.py` | Historique, groupes, validation, correspondances, contrôles d’unicité et plan par session. |
| `inventory_campaign/api/count_review.py` | Permissions, requêtes, révision, écriture JSON, mise en file et suivi. |
| `inventory_campaign/api/review_drafts.py` | Stock, preuves, contreparties et appel au mécanisme partagé de brouillon. |
| `inventory_campaign/inventory_campaign/doctype/` | Bouton de campagne, champ enfant, protection des sessions et calcul partagé. |
| `inventory_campaign/public/js/count_review.js` | Lancement depuis Desk et appels Frappe. |
| `inventory_campaign/public/review/` | Écran isolé dans une iframe de même origine, en français ou anglais. |
| `inventory_campaign/tests/test_count_review.py` | Tests métier exécutables sans site. |

## 5. Recette avant mise en production

**Contrôles effectués hors site** — Les 15 tests métier ont réussi. La requête a été rejouée sur des extractions dans une base SQLite temporaire, avec adaptation des paramètres et des fonctions SQL. Le code JavaScript a été testé dans Chrome avec des appels serveur simulés. Deux scénarios de l’ancien calcul, dont un déplacement, donnent les mêmes résultats avant et après extraction de la fonction partagée.

Le relevé de référence de la campagne `IC-2026-32265` comptait 6 346 lignes dans 594 sessions soumises. Les 119 comptages antérieurs comprenaient 95 documents soumis et 24 brouillons. Le retrait de 221 identifiants déjà utilisés puis de 23 autres lignes liées à des couples déjà traités laisse 6 102 lignes.

| Périmètre | Lignes | Groupes |
|---|---:|---:|
| Identiques | 459 | 227 |
| Quantités ou statuts différents | 141 | 68 |
| Uniques | 5 502 | 5 502 |
| Total | 6 102 | 5 797 |

Un essai entièrement simulé a conservé 5 797 lignes et en a écarté 305. Il a produit un plan de 463 brouillons avec les choix d’essai, puis rejeté la seconde tentative. Le nombre de sessions dépend des choix de l’opérateur. Ces valeurs sont des points de comparaison pour le même extrait, jamais des constantes à mettre dans le code.

**Contrôles restant à réaliser sur Frappe et MariaDB de recette**

- [ ] Vérifier la migration, les champs JSON, les permissions par document et les restrictions de société, succursale et entrepôt. Tester un accès en lecture seule et un accès restreint qui ne voit pas toutes les sessions.
- [ ] Rapprocher le rapport, la revue et l’historique du même instant. Sur une copie du relevé de référence, le rapport initial doit afficher 600 lignes de doublons. Vérifier un comptage sans filiation, une correction antérieure et un amendement.
- [ ] Vérifier un groupe de trois lignes, un total identique de qualité différente, une ligne à zéro, une décimale avec virgule et un changement de statut sans changement du total. Tester une origine partagée et un déplacement refusé puis accepté.
- [ ] Sauvegarder un choix, rouvrir l’écran et comparer le JSON aux valeurs affichées. Vérifier les lignes barrées et l’immuabilité de la saisie mobile. Ouvrir deux sessions navigateur. Un enregistrement basé sur une révision dépassée doit être refusé.
- [ ] Sur une campagne fictive, simuler une exception après une insertion. Aucun brouillon ni marqueur terminal partiel ne doit subsister après rollback. Relancer puis vérifier le nombre de parents, les détails, les facteurs CT, les soldes, les valeurs négatives et l’absence de Stock Entry.
- [ ] Tester un double clic et deux workers concurrents. Les écritures prennent un verrou de campagne et vérifient la révision. Une deuxième tâche peut entrer dans la file mais ne doit générer aucun doublon.
- [ ] Mesurer le temps réel des requêtes, le volume HTTP, les verrous et l’exécution du worker `long` sur la volumétrie de recette. Le délai demandé pour la tâche est de 3 600 secondes. En cas de coupure du suivi, contrôler l’état des brouillons, les journaux et la file avant de relancer.
- [ ] Contrôler les deux boutons historiques sur une session vierge puis sur une session incluse dans la revue.

### Retour arrière

Arrêter les lancements, laisser finir ou annuler de manière contrôlée la tâche de recette et vérifier l’état transactionnel. Restaurer les scripts personnalisés précédents et le code de la branche de départ. Reconstruire les assets et vider le cache. Pour une recette jetable, restaurer la sauvegarde isolée si nécessaire. Conserver les JSON et les liens de filiation si des décisions ont déjà été prises. Ne supprimer ni pièce ni mouvement de stock automatiquement.

### Repères Frappe

[Documents et permissions](https://docs.frappe.io/framework/user/en/api/document) · [Champs JSON](https://docs.frappe.io/framework/user/en/basics/doctypes/fieldtypes) · [Transactions](https://docs.frappe.io/framework/user/en/api/database) · [Tâches de fond](https://docs.frappe.io/framework/user/en/api/background_jobs)
