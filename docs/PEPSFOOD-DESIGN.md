# PepsFood · Carnet de cuisine

## Audit de l’écran signalé

La capture Android montre une réponse HTTP au-dessus du titre, cinq destinations et deux actions de compte. Le foyer n’a pas encore fourni de données. Le 6 décembre 2026, une lecture publique de `https://api.pepsgoal.fr/v1/food/status` a également renvoyé un 404. Cette réponse est compatible avec une version antérieure ou un module désactivé. À elle seule, elle ne permet pas de départager ces causes.

L’ancienne palette Android définissait surtout la couleur primaire. Material 3 complétait les surfaces et la sélection de navigation avec ses couleurs par défaut. Les symboles Unicode dépendaient de la police du téléphone. En stock et dans le carnet, les formulaires occupaient la page avant les tâches de consultation.

## Comparaison des parcours

| Source examinée | Observation | Décision pour PepsFood |
| --- | --- | --- |
| [AnyList](https://www.anylist.com/) | La liste de courses et le passage des ingrédients aux achats sont des parcours de premier niveau. | L’accueil ouvre les courses en un geste, avec le nombre d’articles restant à prendre. |
| [Paprika](https://www.paprikaapp.com/) | La consultation du carnet, le mode cuisine et la planification ont chacun une tâche précise. | Le carnet garde la lecture accessible et regroupe la création d’une recette sous un contrôle explicite. |
| [Accessibilité des applications Android](https://developer.android.com/guide/topics/ui/accessibility/apps) | Une cible tactile d’au moins 48 dp facilite les interactions. | Onglets libellés, boutons Material et grandes lignes d’action. L’illustration décorative est ignorée par TalkBack. |
| [WCAG 2.2, contraste minimal](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) | Le seuil de référence est de 4,5:1 pour le texte courant et de 3:1 pour le grand texte. | L’état du service, les dates et les quantités sont écrits en toutes lettres. Le titre sur photographie repose sur une zone assombrie. |

## Langage visuel et composants

Le fond avoine rappelle une page de carnet. L’encre vert pin porte les titres et les quantités. La terre cuite signale les actions. Une nature morte originale de tomates et de basilic, générée pour PepsFood et embarquée dans les deux clients, identifie la cuisine même hors réseau. Elle illustre l’application et ne représente aucun article du foyer.

| Usage | Clair | Sombre |
| --- | --- | --- |
| Fond | `#F8F6EC` | `#121E19` |
| Surface | `#FFFAF0` | `#1D2B24` |
| Texte principal | `#183C30` | `#FFFAF0` |
| Action | `#99402D` | `#FFB399` |

Les titres utilisent des caractères à empattement, les contrôles une sans-serif système. Les deux raccourcis de l’accueil associent le nom de la destination à une quantité réelle ou à une première action. Le bandeau photographique a des angles de 22 dp ou px, les cartes d’action de 16. L’espacement interne des cartes est de 16 à 24. Le mode sauge reste disponible, ainsi que l’accent système sur Android compatible.

## Comportement en connexion dégradée

Au premier chargement, Android annonce l’ouverture du foyer. En cas d’échec, il propose de réessayer ou d’ouvrir un espace local distinct. Le compte PepsID reste disponible dans Plus. Si une copie du foyer existe, elle reste consultable avec un message de synchronisation. Les données de la cuisine indépendante et les écritures du compte gardent leurs identifiants distincts.

## Activation du service

Après installation du serveur intégrant ces changements, la route publique `/v1/food/status` indique `enabled`. En exploitation, configurer `FOOD_ENABLED=true` dans `deploy/.env`, puis appliquer la mise à jour API et web décrite dans le guide de déploiement. Une réponse 401 de la collection des foyers sans session est attendue lorsque le service est actif. Une réponse 503 avec le code `food_unavailable` indique que le module est désactivé.
