# Intégration locale — revue des comptages 0.1.0

Branche : `integration/count-review-0.1.0`.

Les deux archives ont été vérifiées par leurs SHA-256. Leurs fichiers communs sont identiques (hors manifeste propre à chaque archive). Les cinq fichiers locaux à modifier correspondent exactement aux empreintes initiales de CHANGEMENTS.md. Seuls les fichiers du patch ont été appliqués ; les autres modifications locales ont été préservées.

Le diff des fichiers remplacés figure dans `local-integration.diff`. Les fichiers nouveaux sont décrits dans `CHANGEMENTS.md`. Les versions locales initiales ont aussi été sauvegardées sous `/tmp/inventory-review-before`.

Une garde supplémentaire dans `guard_legacy_generation` conserve le fonctionnement historique sur les autres sites du bench dont la colonne JSON n'est pas encore migrée. Elle a été vérifiée par simulation d'un schéma sans cette colonne.

L'installateur `inventory_campaign.scripts.install_count_review_report.execute` installe les scripts du dossier `report/`. Il sauvegarde un Report existant dans les sauvegardes privées du site et conserve ses rôles ; si le rapport est absent, il le crée pour System Manager, Stock Manager et Inventory Campaign Manager, selon les rôles disponibles. Il conserve un filtre de campagne obligatoire.

Les scripts de rapport et la simulation restent dans `integration/`, hors des dossiers d'assets publics. Les archives d'origine restent à leur emplacement fourni.

## Vérifications

- 15 tests métier réussis.
- Syntaxe Python et JavaScript vérifiée.
- Construction `bench build --app inventory_campaign` réussie.
- Les trois assets `js/count_review.js`, `review/index.html` et `review/review.js` répondent en HTTP 200 sur le virtual host de développement.
- Frappe 15.121.1 / ERPNext 15.121.4.
- Le site de développement possède Warehouse.branch et Stock Ledger Entry.quality_status ; aucun Custom Field homonyme n'existait avant la migration.
- Sauvegarde complète base + fichiers de `erpv15dev.marsavco.com` : préfixe `20261214_142020` dans `private/backups`.

## Réserves

Le site de développement existant a été utilisé ; aucune nouvelle copie isolée de production n'a été créée. Il ne contient pas le jeu de référence du guide (campagne IC-2026-32265). Les chiffres de référence ne peuvent donc pas être rapprochés ici.

Les essais navigateur avec utilisateurs restreints, les conflits de deux opérateurs, les scénarios de rollback et la génération avec deux workers restent à réaliser sur une campagne fictive de recette. Aucune décision de comptage ni aucun brouillon ni mouvement de stock n'ont été générés pendant cette intégration. La file long dispose de 24 workers détectés ; aucune tâche de génération n’a été lancée.

La base de production n'a pas été migrée et son rapport n'a pas été modifié. Les sites du bench partagent les sources et les assets. Un redémarrage coordonné des processus web et workers reste nécessaire lors du déploiement validé.

## Résultat sur le site de développement

La migration complète du site a réussi. Comme annoncé par le guide, elle a synchronisé toutes les applications installées ; elle a également appliqué deux patches pos_plus en attente (`standardize_star_level_operator_roles` et `sync_currency_fraction`). Le cache a été vidé. Le Report personnalisé a été créé avec les scripts actualisés, 16 colonnes et un seul filtre obligatoire.

L'exécution réelle de la revue de IC-2026-01044 est bloquée par les données préexistantes : deux lignes ont docstatus=0 sous des sessions soumises. Une correction temporaire en transaction, annulée par rollback et vérifiée, a ensuite révélé des instantanés historiques au format objet agrégé, alors que la revue exige des listes de positions explicites par emplacement. Le moteur historique ignorait ces objets sans inventer de positions. Ces données restent inchangées : ne pas déduire un emplacement à partir de totaux globaux. Le rapport et la revue demeurent donc bloqués pour cette campagne tant que ces anomalies ne sont pas résolues métier.

Le raccordement `Report.execute_script` → safe_exec → méthode whitelisted a réussi sur un périmètre vide simulé : 16 colonnes, zéro ligne. Cela valide le raccordement technique, sans valider la campagne incohérente. Le site contient toujours les trois comptages initiaux.
