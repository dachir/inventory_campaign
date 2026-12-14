# Inventory Campaign 0.2.0 · Qualité par emplacement

## Mission d’intégration

Intégrer la mise à jour sur une branche de recette de l’application Frappe v15. La base est l’archive fournie `inventory_campaign(7).zip`, qui contient déjà la revue 0.1.0 et les adaptations locales. Le patch suffit. L’archive complète est fournie pour comparaison ou installation sur une copie isolée. Utiliser une seule archive.

La livraison porte sur la revue ouverte depuis **Inventory Campaign → Revue des comptages** et depuis le bouton du Script Report **Inventory Cross-Session Duplicates**. Le rapport existant conserve ses colonnes. Le bouton charge la même interface dans les deux cas. Ne pas réinstaller le rapport, modifier le mobile, créer un champ homonyme, modifier des comptages réels ni soumettre de document pour tester.

## Mise en place sur une copie de test

1. Vérifier le dépôt, les modifications locales, la sauvegarde et les sites qui partagent ce bench. Arrêter les validations de revue et laisser finir les tâches de génération avant le changement de version. Créer une branche de travail.
2. Extraire le ZIP en dehors du bench. Depuis le dossier extrait, vérifier `sha256sum -c SHA256SUMS`. Depuis `frappe-bench/apps`, exécuter `sha256sum -c /chemin/vers/AVANT.sha256`. Examiner chaque écart et fusionner les changements locaux avant de continuer. Les deux fichiers de test ajoutés doivent également être comparés s’ils existent déjà.
3. Reporter uniquement les fichiers modifiés et ajoutés de `inventory_campaign/` dans `frappe-bench/apps/inventory_campaign/` en conservant l’arborescence. Préserver les autres fichiers et le dépôt Git local. Le chemin du moteur, par exemple, se termine par `apps/inventory_campaign/inventory_campaign/utils/count_review.py`.
4. Vérifier les prérequis ci-dessous. Sur une installation 0.1.0 déjà migrée, cette livraison ne modifie aucun DocType et ne nécessite aucune migration de schéma. Si les prérequis manquent, résoudre séparément le déploiement de la base 0.1.0 avant de lancer cette revue.
5. Depuis le dépôt de l’app, exécuter les tests suivants avec Python 3.10 ou supérieur et Node.

```bash
python -m unittest discover -s inventory_campaign/tests -p 'test*.py'
python -m compileall -q inventory_campaign
node --check inventory_campaign/public/js/count_review.js
node --check inventory_campaign/public/review/review.js
```

6. Depuis le bench de recette, adapter le nom du site et la méthode de redémarrage aux processus web et workers locaux. Le redémarrage peut toucher plusieurs sites.

```bash
bench build --app inventory_campaign
bench --site NOM_DU_SITE_DE_RECETTE clear-cache
bench restart
```

7. Recharger le navigateur sans cache. Vérifier que le cadre charge `/assets/inventory_campaign/review/index.html?v=020`, puis `review.js?v=020`. Le serveur et le navigateur doivent utiliser la même version. Vérifier que la file `long` est active.

## Prérequis à contrôler

- `Inventory Session Item.custom_review_decision_json` est le champ JSON natif déjà livré. L’instantané d’origine est `system_stock_json`. Les quantités mobiles et l’instantané restent intacts.
- `Inventory Count Session Detail.quality_status` est un lien vers `Quality Status`. Vérifier les codes exacts `A`, `Q`, `R` et `5K`, le champ `Stock Ledger Entry.quality_status`, `Warehouse.branch` et les unités de stock.
- Les sessions et leurs enfants sont soumis. Les instantanés doivent contenir des positions explicites par emplacement et statut. Les entrées peuvent employer `warehouse` ou `location_warehouse`, `status` ou `quality_status`, `qty` ou `actual_qty`.
- La note du ZIP d’origine, `integration/count_review_0.1.0/RECETTE_LOCALE.md`, signale deux enfants en brouillon sous des sessions soumises et des instantanés agrégés sur **IC-2026-01044** en développement. Cette version maintient le blocage si les anomalies persistent. Ne pas deviner une répartition, réécrire les sources ou changer les docstatus pour contourner le contrôle. Utiliser une campagne fictive cohérente pour la recette.

## Décisions et données

- Les trois onglets portent sur les lignes encore ouvertes. Le regroupement reste article et emplacement de comptage. Les quatre composantes physiques déterminent si les doublons sont identiques. Un seul gagnant est admis par groupe validé. Les lignes barrées restent consultables.
- Le volet **Détail** glisse à droite. Un clic sur Session, ERPNext, Choix ou Écart déroule les emplacements. Seuls les champs de Choix déplié sont modifiables sur une ligne active. Les totaux se recalculent à six décimales. Pour les doublons identiques, le total compté est fixe. Pour les autres lignes, la ventilation met à jour la quantité retenue. Une quantité saisie directement dans la grille doit être répartie avant validation.
- Proposition initiale conservée de la version fournie. Les utilisables prennent le statut du rapprochement ou A par défaut. Les quantités à vérifier vont en Q, les endommagées et obsolètes en R. La répartition peut être ajustée, y compris en 5K.
- Chaque ligne affiche les emplacements connus de l’article sur les autres lignes ouvertes, y compris ceux d’un doublon écarté. Une observation identique du stock ERP n’est comptée qu’une fois par emplacement et statut. La ligne sélectionnée prévaut, puis ses doublons, puis les autres lignes du même article, dans l’ordre du serveur. Chaque solde conserve la référence de sa source. Une autre ligne de comptage physique se traite sur sa propre ligne, où elle reste modifiable.
- La session ne cumule jamais les quantités des doublons. Écart compare Choix au stock archivé sur les emplacements modifiables. Le tiret indique une valeur indisponible ou hors périmètre. Le zéro est numérique. Sans solde positif archivé, la base historique du calcul est zéro. Vérifier la complétude des instantanés.
- Quand plusieurs emplacements sont modifiables, préparer explicitement la répartition avant de valider. Les rapprochements automatiques utilisent l’instantané d’origine de la ligne sélectionnée. Confirmer les origines ambiguës. Un zéro sur un autre emplacement ne solde pas son stock, sauf pour le statut d’une origine de déplacement confirmée. Les écarts de comparaison sans effet sont signalés par une infobulle. L’aperçu par session liste les statuts effectivement retenus pour la génération.
- Le serveur recalcule les emplacements admissibles et les totaux. Il bloque une double affectation du même triplet article, emplacement, statut. Il écarte les lignes et les couples article-emplacement déjà traités, y compris les origines consommées. Les documents actifs en brouillon ou soumis et les marqueurs Generated, Corrected et Excluded participent à cette exclusion. Les validations en attente de génération restent accessibles et verrouillées.
- Le JSON v2 contient `warehouses[]` avec `warehouse`, `mode`, `observed_in`, `snapshot_row_ids`, `session`, `erpnext`, `choice`, `difference` et `applied_statuses`. L’entrée `input[8]` contient les couples emplacement et quantités dans l’ordre A, Q, R, 5K. Le serveur relit les choix v1 dont l’empreinte des sources reste valable. Leur calcul d’origine reste en vigueur jusqu’à une modification. Une empreinte modifiée exige une nouvelle revue. Aucune conversion en masse.
- La génération finale crée un **Inventory Count Session en brouillon par session source retenue**. Une même ligne peut produire plusieurs détails. Pour chaque triplet, le physique en CT vaut `(stock courant + quantité retenue historique − stock historique) / facteur CT`. Le JSON du détail indique la provenance et la ventilation. Un physique ajusté négatif demande un recomptage. Aucun appel à `submit()` ni création de Stock Entry dans ce parcours.

## Recette avant mise en production

- [ ] Sur une copie isolée, ouvrir les deux points d’entrée avec les rôles prévus. Vérifier le refus d’une revue partielle ou d’une écriture sans droit.
- [ ] Dans les trois onglets, ouvrir Détail sur une ligne retenue puis une ligne barrée. Vérifier le volet à droite, les quatre en-têtes colorés, la saisie décimale et le verrouillage des lignes exclues ou validées.
- [ ] Vérifier un emplacement uniquement présent sur un doublon écarté. Saisir une quantité en 5K. Préparer, enregistrer, recharger et contrôler le JSON. Tester les erreurs de total, une révision périmée et un emplacement déjà compté.
- [ ] Sur des données fictives, tester un déplacement partiel. Exemple testé en mémoire avec un facteur CT de 2. À W en A, le stock historique vaut 4, le choix 5 et le stock courant 10. Le brouillon doit indiquer 5,5 CT. À P en 5K, le stock historique vaut 8, le choix 3 et le stock courant 20. Le résultat attendu est 7,5 CT. Un autre solde distant sans affectation reste intact.
- [ ] Comparer l’aperçu, les détails générés en brouillon et leur JSON. Vérifier l’absence de mouvement, puis rouvrir la revue et contrôler que les anciens traitements restent exclus. Vérifier aussi une génération concurrente et l’annulation de la transaction sur erreur.
- [ ] Sur une copie récente de la campagne cible, vérifier le reliquat réel en lecture seule. Ne pas réutiliser des totaux provenant d’une simulation statique.

## Vérifications de cette livraison et retour arrière

35 tests locaux réussis, dont les 15 de la version fournie. La suite utilise un adaptateur Frappe en mémoire pour tester le générateur et SQLite pour contrôler les filtres de lecture. L’interface a été vérifiée dans Chromium avec des appels simulés. Un essai séparé sur 6 102 lignes reconstituées de la simulation a vérifié la sérialisation, la relecture et l’unicité des clés planifiées. Aucun accès à un site ERPNext, aucun essai de worker réel et aucune modification de données d’inventaire pendant la préparation.

Pour revenir en arrière, interrompre les nouvelles revues, attendre la fin des tâches, conserver une copie des décisions v2 et des références des brouillons. Si aucune décision v2 n’a été enregistrée, restaurer les sources initiales et reconstruire les assets. Après des écritures v2, maintenir la revue désactivée jusqu’à une reprise contrôlée. La version 0.1.0 ne sait pas traiter ces ventilations. Ne pas supprimer les décisions ni rejouer une génération.
