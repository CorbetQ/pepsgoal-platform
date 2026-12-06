# PepsFood 0.1 · guide de développement

## Comptes et architecture

L’audit de `main` (fc491d7) a retrouvé les routes JWT de Goal, Fastify/PostgreSQL, le protocole de synchronisation des objectifs et les clés de messagerie. La branche `feature/pepshome-services` (50c9c31) contient déjà le registre Suite, les préférences Home, les cookies HttpOnly, le mapping OIDC et les migrations 0012 à 0019. La branche Food s’appuie sur ce second commit. Les dépôts consultés sont CorbetQ/Pepsgoal, pepsgoal-platform, pepsgoal-android et PepsHome. Le client Food se trouve dans CorbetQ/PepsFood.

**ADR 1 — Une identité, plusieurs clients.** Les mots de passe, les identifiants et la rotation des sessions restent gérés par Goal. Les clients acceptent l’identifiant Goal existant. Si un fournisseur est configuré, le navigateur système et AppAuth utilisent Authorization Code et PKCE S256. Le flow serveur à usage unique associe le nonce au client et à son audience. Le retour web provient d’une URL exacte configurée sur le serveur. Ajouter les champs facultatifs `foodReturnUrl` et `foodAndroidId` à PEPSID_OIDC_CONFIG pour activer Food. Enregistrer l’URI `fr.pepsfood.app://signin/callback` ou l’URI de debug `fr.pepsfood.app.debug://signin/callback` auprès du fournisseur. Un opérateur autorisé associe les sujets OIDC aux UUID historiques. Le web réutilise le cookie Suite du socle Home, son contrôle d’origine et son en-tête CSRF.

**ADR 2 — Écritures par commande.** Le serveur vérifie le membre, son acceptation et son rôle avant de lire ou modifier un foyer. Une mutation porte un UUID, une révision attendue et une action validée par Zod. Le verrou PostgreSQL du foyer couvre l’inventaire, les mouvements, les rapprochements et l’outbox. Une reprise avec le même UUID et le même contenu retourne l’état courant. Un appareil peut fournir les UUID alloués localement. Le serveur vérifie leur unicité et leur nombre. Une révision dépassée produit HTTP 409. Les vues paginées exigent une révision stable à partir de la seconde page. La synchronisation renvoie un instantané lorsque la révision change.

**ADR 3 — Schéma de cette version.** Le modèle reprend les dossiers versionnés de Home. Les objets Food sont actuellement des collections JSONB dans une ligne par foyer. Cette décision simplifie la transaction du repas et limite la concurrence à une écriture à la fois par foyer. La normalisation en tables par lot, produit, mouvement, observation et ticket, avec index GTIN/date, reste à réaliser pour les très gros historiques.

```mermaid
erDiagram
 USERS ||--o| FOOD_HOUSEHOLDS : possede
 USERS ||--o{ FOOD_MEMBERS : rejoint
 FOOD_HOUSEHOLDS ||--o{ FOOD_MEMBERS : autorise
 FOOD_HOUSEHOLDS ||--o{ FOOD_OPERATIONS : deduplique
 FOOD_HOUSEHOLDS ||--o{ FOOD_OUTBOX : emet
 FOOD_HOUSEHOLDS ||--o{ FOOD_GOAL_PROGRESS : projette
 GOALS ||--o{ FOOD_GOAL_PROGRESS : recoit
```

## Démarrer en local

Utiliser Node 22+, PostgreSQL 16 et les commandes du README à la racine. Travailler avec une base de développement. Dans `apps/server/.env`, configurer DATABASE_URL, JWT_SECRET, PUBLIC_URL, CORS_ORIGINS et FOOD_ENABLED=true. HOME_ENABLED est indépendant. Pour le serveur lancé hors Docker, exporter ces variables dans le shell.

```sh
npm ci
npm run build -w packages/shared
npm run build -w apps/server
npm run migrate -w apps/server
npm run dev:server
```

Dans un autre terminal, construire puis servir le répertoire web.

```sh
FOOD_ENABLED=true PEPSGOAL_API=http://localhost:3213 npm run build:web
python3 -m http.server 8767 --directory apps/web/dist
```

Ouvrir http://localhost:8767/food/ avec le port effectif de l’API dans PEPSGOAL_API et l’origine web dans CORS_ORIGINS. En hébergement, utiliser HTTPS pour les deux origines d’un même site. Le mode local Android fonctionne dès l’installation. La synchronisation nécessite une plateforme avec Food activé.

Le test navigateur de planification utilise Playwright Python et Chromium. Sur la base de développement, lancer `API_URL=http://127.0.0.1:3213 FOOD_WEB_URL=http://localhost:8767/food/ python3 apps/web/test/food-planning.py` après avoir servi le client. Le test vérifie la confirmation d’une proposition à emporter, les ingrédients à préparer et le total avec déplacement. CHROMIUM_BIN permet de choisir le binaire local.

## Modèle métier et indicateurs

Les unités stockées sont le millième de gramme, de millilitre ou de pièce. La saisie accepte aussi le kilogramme, le centilitre et le litre avec leur facteur exact. Les montants sont des centièmes de la devise du foyer. EUR, CHF, CAD et USD sont proposés. Choisir la devise avant le premier montant enregistré évite de réinterpréter un prix historique. Une date civile inconnue est NULL. Les instants sont horodatés en UTC. Europe/Paris est le fuseau initial. Les lots sont séparés du catalogue. Le même GTIN peut revenir dans plusieurs achats. Un calcul FEFO réserve d’abord les lots utilisables les plus proches de leur date, puis ceux sans date. Les DLC dépassées sont exclues des propositions et de la déduction par recette. L’ouverture et la congélation n’allongent aucune échéance automatiquement.

Les dépenses proviennent des achats confirmés et des tickets validés. Une importation de stock, une consultation ou une case cochée ajoutent zéro écriture de dépense. Le total d’un ticket tient compte des montants non alimentaires et des remises. La remise globale est répartie au centime entre les lignes. Le bilan compte les repas effectivement validés, retire les annulations et sépare chaque unité de perte. Le coût perdu est estimé au prorata du lot. Les montants connus et le nombre de données manquantes sont affichés séparément. Les bilans utilisent le mois ou l’année civile du foyer. Le résumé Suite considère prioritaires les lots présents à date passée ou à échéance dans les trois jours. Les comparaisons de magasins affichent la date et la couverture. Les produits ambigus et les prix absents restent inconnus.

Les suggestions de menu respectent le temps et le budget renseignés. Elles classent les recettes selon la couverture de leur liste d’ingrédients, la date la plus proche puis la durée. L’aperçu conserve le stock. La validation du repas réévalue les quantités effectivement saisies. Le fichier CSV de lots utilise en-tête et unités de l’export PepsFood. L’import applique les lignes en une seule mutation après aperçu et vérification de leur empreinte.

Les étiquettes peuvent préciser les allergènes et les traces relus par l’utilisateur. Le filtre de menu web écarte les recettes dont un produit est inconnu ou incompatible. Les critères saisis pour l’aperçu restent transitoires. Une nouvelle formulation, un ingrédient substitué ou une contamination croisée exige une nouvelle vérification de l’emballage.

L’IA facultative classe des options déjà admissibles. Configurer FOOD_AI_ENDPOINT, FOOD_AI_MODEL et FOOD_AI_TOKEN sur le serveur pour un endpoint HTTPS compatible chat/completions. Le formulaire demande l’accord à chaque envoi. Le fournisseur reçoit uniquement des indices temporaires, des durées, des compteurs d’ingrédients, les favoris et le mode de classement. Le serveur valide le JSON, rejette les indices inventés et vérifie à nouveau les droits et la révision avant de retourner l’aperçu. Les règles de quantité, date, allergènes et budget restent locales au serveur. Le repli est déterministe. Aucun fournisseur externe réel n’a été utilisé pour la recette de cette version.

## Confidentialité et intégrations

| Données | Usage et destination |
| --- | --- |
| Catalogue, lots, recettes, menus, tickets et prix | Foyer propriétaire et membres ayant accepté une invitation. Rôles lecture et édition. |
| Photo de ticket | OCR sur l’appareil avec ML Kit sur Android ou Tesseract dans le navigateur. Les lignes corrigées sont envoyées à la confirmation. |
| Recherche code-barres | GTIN envoyé à Open Food Facts à la demande. Cache serveur 24 h, plafond global de requêtes par minute par instance et saisie manuelle en secours. Base Open Food Facts sous ODbL. |
| Résumé Suite | Accord du propriétaire requis. Dépense du mois, nombre de lots prioritaires, courses restantes et date d’actualisation. |
| Goal | Un objectif privé de type routine peut recevoir les repas confirmés par son propriétaire. Les quantités, aliments, recettes et pièces de ticket restent dans Food. Retirer le lien retire les progressions dérivées. |
| Home | Un utilisateur confirme un article ménager et son logement de destination. L’écriture du consommable Home est atomique avec la confirmation Food. La catégorie locale reste disponible. |
| Budget et mobilité | Aucun service externe de budget ni de mobilité raccordé. Le contrat FoodBudgetEvent accepte une dépense connue avec référence idempotente. |
| Social, messages, nutrition | Aucun envoi vers le fil social, les messages ou les clés E2E. Les données Food utilisent le modèle serveur de la plateforme. |

Le JSON du foyer et le CSV des lots sont exportables sur le web. Le client natif exporte son instantané JSON via le sélecteur système. Le propriétaire peut effacer son foyer avec confirmation explicite. La suppression globale du compte efface les enregistrements dépendants via les clés étrangères. Sur Android, les bases Room sont privées à l’application, les identifiants de session sont chiffrés avec Android Keystore et les sauvegardes système sont exclues. Pour supprimer une cuisine locale sur l’appareil, effacer ses données dans les réglages Android. Les données dans PostgreSQL nécessitent un volume chiffré configuré par l’exploitant.

## Exploitation et rollback

Appliquer les migrations additives sur une copie de préproduction avant d’activer FOOD_ENABLED. Le flag est désactivé par défaut côté serveur et à la construction du web. Vérifier `GET /v1/status`, `GET /v1/food/status`, les 409 et la latence des mutations. Les projections Goal sont acquittées en transaction, réessayées au plus cinq fois puis marquées `dead`. Les événements `local` restent dans le domaine. Pour revenir en arrière, désactiver le flag, reconstruire le web et rétablir la version précédente en conservant les tables.

Le script optionnel `deploy/backup-database-encrypted.sh` transmet le dump PostgreSQL directement à GnuPG avec une clé publique désignée par empreinte. Conserver la clé privée hors du serveur. Le script demande PG_CONTAINER, PGUSER, PGDATABASE, BACKUP_RECIPIENT et BACKUP_DIR. Restaurer dans une base vide isolée avec `gpg --decrypt fichier.dump.gpg | pg_restore --exit-on-error -d base_de_test`. La rotation des archives chiffrées est à configurer par l’exploitant. Les sauvegardes historiques du déploiement ont une rétention de 14 jours. Une suppression utilisateur prend effet dans la base active immédiatement et dans les anciennes copies à leur expiration. Matériel, volumes, médias historiques et réapplication des suppressions après sinistre doivent être validés en préproduction.

## Vérification et couverture

Les scripts exécutables sont dans `packages/shared/test/food.test.ts`, `apps/server/test/e2e-food.mjs`, `apps/server/test/e2e-food-goal.mjs` et `apps/server/test/e2e-pepsid.mjs`. Le premier teste les règles sans base, les autres nécessitent un serveur et PostgreSQL locaux. Le scénario historique `e2e.mjs` requiert une base vierge pour ses assertions de modération. Pour le test OIDC, utiliser un fournisseur TLS simulé avec le certificat local approuvé et des clients distincts Home/Food. Voir le rapport TESTS dans le dépôt Android pour l’exécution de cette livraison.

### Écarts encore ouverts

Le stockage JSONB et les instantanés par foyer restent à mesurer sur des historiques de grande taille. Le mode magasin web enregistre, sur demande, les seuls articles du foyer personnel sur cet appareil. Les coches persistent après fermeture et leur réconciliation vérifie la révision du foyer. Les autres écritures web nécessitent le réseau. Les informations nutritionnelles disponibles se limitent à l’énergie par portion, calculée à partir des valeurs explicitement lues sur les emballages. Les données manquantes restent inconnues. Le web importe des fichiers JSON de recettes avec auteur, source et licence déclarés. Le bilan couvre les agrégats mensuels et annuels. Les menus permettent de choisir les jours travaillés et les services, de marquer les repas à emporter et de regrouper les ingrédients par jour de préparation. La comparaison accepte le coût du trajet par magasin et chiffre le panier avec déplacement lorsque sa couverture est complète. La détection de shrinkflation sur des conditionnements comparables et l’historique Open Prices restent ouverts. Le ticket OCR Android propose une transcription révisable des lignes, des quantités explicites, des remises et du total de TVA imprimé. La TVA reste incluse dans le TTC. Les formats de promotion complexes et les ventilations fiscales par taux restent à contrôler manuellement. Un moteur d’alertes push distant, une validation du catalogue photographique Open Food Facts en conditions réelles, des tests sur un téléphone Samsung et une validation à charge représentative restent nécessaires.

L’[audit UX et le design system PepsFood](PEPSFOOD-DESIGN.md) décrivent les parcours de récupération, les règles visuelles et l’activation commune du serveur et du web.

### Activation sur le VPS de production

La configuration Compose de production active Food en l’absence de réglage. Une valeur explicite `FOOD_ENABLED=false` conserve sa priorité. Pour activer un VPS déjà à jour, lancer `sh deploy/enable-food.sh` depuis la racine du dépôt. Le script persiste le choix dans `deploy/.env`, applique la configuration au service API, puis vérifie sur api.pepsgoal.fr que le module est actif et que les foyers exigent toujours une session. Pour republier aussi le client web, lancer ensuite `sh deploy/web-build.sh`.

## Assistant culinaire local

Dans Stocks, saisir un nom ou un alias, choisir une suggestion, vérifier la quantité et confirmer. La catégorie proposée reste modifiable. Un libellé libre permet aussi d’ajouter un produit absent du catalogue. Le prix, le magasin, le code-barres et les dates figurent dans les détails facultatifs. Les filtres de stock utilisent le nom et la catégorie.

Dans Recettes, « Proposer une recette » prépare un brouillon modifiable à partir des lots disponibles. Son enregistrement ajoute la recette au carnet. La déduction de stock intervient uniquement lors de la confirmation explicite d’un repas.

Android et le web embarquent le même petit moteur dans le client. Pour la recherche, un classement par proximité des groupes de caractères retrouve noms, alias et produits du foyer. Pour les recettes, un classifieur bayésien entraîné sur de courts exemples français classe sept familles de plats. Le moteur compose ensuite quantités et étapes à partir des ingrédients reconnus. Le catalogue est générique et fini. Les DLC dépassées ou sans date et les quantités épuisées sont exclues. Une demande explicite d’exclusion alimentaire non prise en charge reçoit une explication.

Aucun modèle à télécharger, aucune clé API. La génération et les suggestions de noms s’exécutent sur l’appareil. Le compte connecté continue de synchroniser les modifications confirmées selon les règles habituelles. La recherche par code-barres dans Open Food Facts reste une action réseau distincte.

## Catalogue de recettes du serveur

Les migrations 0022 et 0023 installent et peuplent un catalogue partagé de 1 402 fiches en français. L’import est inclus dans l’image du serveur et s’exécute une fois au démarrage lors de la mise à jour normale de l’API. Les recettes personnelles restent dans le carnet de chaque foyer.

- `GET /v1/food/recipes?q=chocolat&category=Desserts&maxMinutes=60&limit=10` recherche dans les titres, les ingrédients et les catégories. Utiliser `nextOffset` pour poursuivre. Le filtre de durée porte sur les durées renseignées.
- `GET /v1/food/recipes/categories` renvoie le nombre de fiches et les effectifs par catégorie. Une fiche peut figurer dans plusieurs catégories.
- `GET /v1/food/recipes/{id}` renvoie la préparation, les ingrédients, la provenance, la licence et, lorsqu’ils sont disponibles, le chef, les portions, la durée et la difficulté. Ces routes utilisent la session PepsFood.

### Sources et réutilisation

991 fiches proviennent du Livre de cuisine des contributeurs de Wikilivres, sous CC BY-SA 4.0. Les rubriques ingrédients et préparation ont été extraites et leur balisage converti en texte. Chaque fiche renvoie à la révision utilisée et à son historique d’auteurs. Ces adaptations sont distribuées sous la même licence. [Wikilivres](https://fr.wikibooks.org/wiki/Livre_de_cuisine) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

411 fiches de chefs proviennent de METRO France, sous CC BY 4.0. Les sections et les étapes ont été remises en forme. Les fiches conservent le chef lorsque la source l’indique et le lien vers la recette originale. [Jeu de données METRO France](https://huggingface.co/datasets/METRO-France/recettes-de-chefs-pour-professionnels/tree/65bc7884b290cda8aa7e7f1b13754d83e4531ace) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

Pour reproduire le fichier d’amorçage dans un fichier de travail, utiliser `python apps/server/tools/build-recipe-catalog.py frwikibooks-20261201-pages-articles.xml.bz2 metro_chef_recipes.json /tmp/recipes.sql`. Les empreintes SHA-256 des entrées sont respectivement `533011bdd7c1aa4ceb1d6cbf47dc5e8d8aa21f1c822d41a908ea2b1c17e46225` et `1ec140a83de5b0207b717e065f040c067007b9029bec5e8673297439439edd89`. Toute évolution du catalogue déjà déployé passe par une nouvelle migration.
