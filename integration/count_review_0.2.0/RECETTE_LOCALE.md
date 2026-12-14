# Recette locale 0.2.0

Copie isolée préparée à partir des sources locales 0.1.0, avec le patch vérifié. Les empreintes avant intégration correspondent toutes ; les nouveaux tests n’existaient pas localement. Les deux archives ont passé leur contrôle SHA-256 et les fichiers communs sont identiques.

Les 35 tests de la copie préparée passent ; compilation Python et syntaxe JavaScript vérifiées. Les prérequis sur erpv15dev.marsavco.com ont été contrôlés en lecture : champ JSON, lien qualité et champs Warehouse.branch et Stock Ledger Entry.quality_status présents ; statuts A, Q, R et 5K présents ; 24 workers long détectés.

Une lecture de la campagne de développement IC-2026-01044 par les sources 0.2.0 échoue avec « Statut de ligne incohérent avec la session soumise », anomalie déjà documentée en 0.1.0. Les instantanés historiques agrégés connus nécessitent aussi un traitement métier. Aucune donnée d’inventaire n’a été modifiée.

À la demande de l’utilisateur, le patch a été appliqué aux sources partagées après vérification de l’absence de tâche de revue en cours ou en attente. La construction des assets et le vidage du cache de erpv15dev ont réussi. Les assets v=020 sont servis par HTTP. Les processus web et workers partagés n’ont pas été redémarrés : supervisorctl refuse l’accès et leur redémarrage affecte les autres sites du bench. Un redémarrage coordonné reste requis pour garantir le chargement uniforme du code serveur. La recette complète avec campagne fictive, navigateur, rôles et worker réel reste à faire conformément au guide.
