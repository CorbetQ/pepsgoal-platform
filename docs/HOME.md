# Intégrer PepsHome à la plateforme

Le serveur de référence est CorbetQ/pepsgoal-platform. Le module réutilise Fastify, PostgreSQL, Drizzle, la validation Zod et la clé utilisateur immuable de Goal. La branche de revue est `feature/pepshome-services`. La série `home.patch` permet aussi de réappliquer les changements sur `fc491d76c6315b556afe55bd5e735cbf1556687c` avec `git am /chemin/vers/home.patch` dans une branche dédiée.

## Développement

Configurez une base PostgreSQL de développement et les variables de `apps/server/.env.example`. Le serveur et le web utilisent le flag `HOME_ENABLED`. Configurez `CORS_ORIGINS` pour l’origine exacte de l’interface et servez les clients connectés sous HTTPS ou sur localhost.

```sh
npm ci
npm run build -w packages/shared
npm run typecheck
npm test
npm run build -w apps/server
node apps/server/dist/migrate.js
HOME_ENABLED=true npm run dev:server
```

Construisez le web dans un autre terminal avec `HOME_ENABLED=true PEPSGOAL_API=http://localhost:8080 npm run build:web`. Servez `apps/web/dist`, puis ouvrez `/home/`. Les tests E2E créent de vrais utilisateurs de test et doivent cibler une base jetable.

## Choix d’architecture

* **Identité.** Réutilisation des utilisateurs et sessions Goal. La liaison OIDC repose sur une paire issuer/subject explicitement associée au compte historique par l’administrateur. Configurez un fournisseur compatible et ses clients web et Android. Les jetons Android sont protégés par Android Keystore. Le navigateur utilise des cookies sécurisés HttpOnly et un contrôle d’origine sur les mutations.
* **Dossier.** Les métadonnées et le planning d’un logement sont versionnés ensemble. Les pièces, équipements, relevés, factures et autres fiches forment un second agrégat versionné, limité à 1 200 fiches. Cette transaction permet de contrôler les références, index cumulés et écritures concurrentes en une fois. Les logements sont paginés par UUID. Un conflit HTTP 409 appelle une résolution explicite.
* **Partage.** Le propriétaire invite un utilisateur Goal existant. L’acceptation donne accès au seul logement concerné, en lecture ou en édition. La révocation est vérifiée à chaque accès, y compris pour les pièces jointes. Les documents binaires sont stockés en base avec le dossier et vérifiés à la lecture comme à l’écriture.
* **Échanges.** L’outbox Home enregistre les validations, corrections et annulations destinées à un objectif Goal privé lié avec accord. Le consommateur rapproche les versions avec un nombre borné de tentatives. Le contrat financier versionné accepte uniquement les données comptables minimales. Budget, Food et Mobilité restent indisponibles tant qu’un contrat de service réel manque.
* **Données hors ligne.** Room conserve les dossiers Android avec une file d’écritures par compte. Le web conserve les éditions de fiches des dossiers personnels déjà consultés. Les pièces jointes du compte, le partage et certaines opérations sur le logement nécessitent le réseau. Les deux modes vérifient les révisions avant de remplacer un dossier.
* **Domotique.** Les adresses, entités autorisées et secrets Home Assistant sont configurés côté serveur. Les clients autorisent la lecture pour un logement. Open-Meteo utilise des coordonnées arrondies. Les relevés manuels restent disponibles.

## Migration et retour arrière

Les migrations 0012 à 0019 ajoutent tables, colonnes et contraintes. Déployez le schéma en préproduction avec le flag désactivé, sauvegardez la base et validez la restauration dans une instance isolée avant l’activation. Les clients historiques peuvent omettre le champ d’archivage. Pour revenir en arrière, désactivez le flag, reconstruisez le web et rétablissez la révision applicative précédente en conservant les tables. Les opérations de migration ou de déploiement en production relèvent de l’exploitant.

Après connexion, le tableau privé de la plateforme est accessible sous `/suite/` ou depuis les paramètres web de PepsHome. Les écarts de consommation sont regroupés par énergie et unité pour les intervalles entièrement compris dans le mois civil de chaque logement. Les remplacements de compteur et les logements archivés sont exclus.
