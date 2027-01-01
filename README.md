# CloudOps Manager — Guide complet de A à Z

Plateforme web de gestion de projets, serveurs et applications cloud, avec supervision et alertes.
Ce guide couvre **tout le parcours** : outils à installer, lancement, vérification, tests, Git d'équipe, déploiement (VPS ou AWS), CI/CD, livrables et soutenance.

> Commandes données pour **Linux/macOS (bash)**. Les différences **Windows PowerShell** sont indiquées quand elles existent.

## Sommaire

1. [Vue d'ensemble](#1-vue-densemble)
2. [Outils à télécharger](#2-outils-à-télécharger)
3. [Technologies et frameworks](#3-technologies-et-frameworks)
4. [Structure du projet](#4-structure-du-projet)
5. [Étape 1 : récupérer le projet et initialiser Git](#5-étape-1--récupérer-le-projet-et-initialiser-git)
6. [Étape 2 : configurer l'environnement](#6-étape-2--configurer-lenvironnement)
7. [Étape 3A : lancer avec Docker (recommandé)](#7-étape-3a--lancer-avec-docker-recommandé)
8. [Étape 3B : lancer en développement local](#8-étape-3b--lancer-en-développement-local)
9. [Étape 4 : vérifier que tout fonctionne](#9-étape-4--vérifier-que-tout-fonctionne)
10. [Utiliser Swagger](#10-utiliser-swagger)
11. [Lancer les tests](#11-lancer-les-tests)
12. [Commandes utiles](#12-commandes-utiles)
13. [Travail en équipe avec Git](#13-travail-en-équipe-avec-git)
14. [Déploiement sur un VPS / VM](#14-déploiement-sur-un-vps--vm)
15. [Déploiement sur AWS avec boto3 (Docker local + AWS)](#15-déploiement-sur-aws-avec-boto3-docker-local--aws)
16. [CI/CD avec GitHub Actions (bonus)](#16-cicd-avec-github-actions-bonus)
17. [Planning des 8 semaines](#17-planning-des-8-semaines)
18. [Livrables et soutenance](#18-livrables-et-soutenance)
19. [Dépannage](#19-dépannage)
20. [Checklist finale](#20-checklist-finale)

---

## 1. Vue d'ensemble

| Module | Contenu |
|---|---|
| Authentification | Inscription, connexion JWT, profil, rôles Admin / DevOps / Viewer, comptes créés par seed |
| Projets | CRUD, équipe et affectations (par email), environnements DEV / STAGING / PROD, filtres |
| Serveurs | CRUD (fournisseur, région, CPU, RAM, stockage, IP, statut), recherche, filtres, pagination |
| Applications | Association serveur + environnement, version, statut modifiable |
| Monitoring | Mesures CPU / RAM / disque **simulées** chaque minute, historique, disponibilité, graphiques |
| Alertes | Règles à seuil configurable, gravité, déclenchement automatique, acquittement, résolution, historique |
| Dashboard | Compteurs, répartition des statuts, alertes par gravité, utilisation moyenne, filtre par projet |

Architecture : `Navigateur → Next.js (:3000) → API NestJS (:3001) → Prisma → PostgreSQL`. Tout tourne dans Docker Compose.

---

## 2. Outils à télécharger

| Outil | Rôle | Version | Lien |
|---|---|---|---|
| **Node.js** (avec npm) | Exécuter backend et frontend, lancer le seed | 22 LTS | https://nodejs.org |
| **Docker Desktop** (avec Compose) | PostgreSQL, API et front en conteneurs | dernière stable | https://www.docker.com/products/docker-desktop |
| **Git** | Versionnement, historique par étudiant (exigé) | dernière stable | https://git-scm.com/downloads |
| **Compte GitHub** | Dépôt distant, CI/CD | — | https://github.com |
| **Visual Studio Code** | Éditeur | dernière stable | https://code.visualstudio.com |
| *(optionnel)* **DBeaver** ou **pgAdmin** | Consulter la base PostgreSQL | dernière stable | https://dbeaver.io · https://www.pgadmin.org |
| *(optionnel)* **Postman** | Tester l'API (Swagger suffit déjà) | dernière stable | https://www.postman.com/downloads |
| *(optionnel, bonus AWS)* **Compte AWS** | Déployer sur EC2 | — | https://aws.amazon.com |
| *(optionnel)* **draw.io** ou **mermaid.live** | Exporter les diagrammes UML en image | — | https://app.diagrams.net · https://mermaid.live |

Extensions VS Code utiles : **Prisma**, **ESLint**, **Docker**, **Markdown Preview Mermaid Support**.

### Installation selon le système

**Windows**
1. Installez Node.js, Git et Docker Desktop avec leurs installateurs.
2. Docker Desktop demande **WSL 2** : acceptez l'installation proposée, redémarrez si demandé.
3. Lancez Docker Desktop et attendez l'état **Running**.

**macOS** (avec Homebrew, https://brew.sh)
```bash
brew install node@22 git
brew install --cask docker
```

**Ubuntu / Debian**
```bash
sudo apt update && sudo apt install -y git curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
# Docker : https://docs.docker.com/engine/install/ubuntu/
sudo usermod -aG docker $USER   # puis se déconnecter/reconnecter
```

### Vérifier l'installation
```bash
node -v                 # v22.x
npm -v                  # 10.x ou plus
git --version
docker -v
docker compose version
docker run --rm hello-world   # doit afficher "Hello from Docker!"
```

---

## 3. Technologies et frameworks

| Couche | Technologie | Rôle |
|---|---|---|
| Frontend | **Next.js 15** (App Router), **React 19**, **TypeScript** | Interface, navigation, pages protégées |
| Graphiques | **Recharts** | Courbes, camemberts, histogrammes |
| Backend | **NestJS 11**, **TypeScript** | API REST modulaire |
| Documentation API | **@nestjs/swagger** | Swagger UI sur `/api/docs` |
| Validation | **class-validator**, **class-transformer** | DTO et pipes |
| Base de données | **PostgreSQL 16** | 10 entités liées |
| ORM | **Prisma 6** | Schéma, migrations, requêtes typées |
| Sécurité | **JWT** (`@nestjs/jwt`, `passport-jwt`), **bcrypt**, **Guards** | Authentification et RBAC |
| Planification | **@nestjs/schedule** | Mesures simulées chaque minute |
| Tests | **Jest**, **Supertest** | Unitaires et intégration |
| Conteneurs | **Docker**, **Docker Compose** | Déploiement reproductible |

Les dépendances npm s'installent seules avec `npm install` : rien d'autre à télécharger à la main.

---

## 4. Structure du projet

```
cloudops-manager/
├── backend/
│   ├── prisma/             # schema.prisma, seed.js
│   ├── src/                # auth, users, projects, servers, applications, monitoring, alerts, dashboard, common
│   ├── test/               # test d'intégration HTTP
│   ├── Dockerfile
│   └── package.json
├── frontend/
│   ├── src/app/            # (auth)/login, register · (app)/dashboard, servers, projects, applications, alerts, users, profile
│   ├── src/lib/            # client API, auth, hook useFetch, types
│   ├── Dockerfile
│   └── package.json
├── deploy/aws/             # deploy.py (boto3), templates/ (scripts EC2), tests/, config.example.json, README-AWS.md
├── docs/analyse-uml.md     # cas d'utilisation, ER, séquences, architecture, RBAC, endpoints
├── docs/CloudOps-AWS-HA-Architecture.drawio   # schéma AWS (3 pages)
├── .github/workflows/ci.yml
├── docker-compose.yml
├── .env.example
└── README.md
```

---

## 5. Étape 1 : récupérer le projet et initialiser Git

**1. Décompressez** `cloudops-manager.zip` et ouvrez un terminal dans le dossier :
```bash
cd cloudops-manager
code .          # ouvre VS Code (facultatif)
```

**2. Créez un dépôt vide sur GitHub** (bouton *New repository*, nom `cloudops-manager`, sans README), puis :
```bash
git init
git config user.name  "Votre Nom"
git config user.email "votre.email@exemple.com"
git add .
git commit -m "feat: squelette initial CloudOps Manager"
git branch -M main
git remote add origin https://github.com/<VOTRE_COMPTE>/cloudops-manager.git
git push -u origin main
```

Le fichier `.gitignore` exclut déjà `node_modules`, `dist`, `.next` et **`.env`** (ne committez jamais vos secrets).

Si vous travaillez en binôme ou trinôme, ajoutez vos coéquipiers : GitHub → *Settings* → *Collaborators*.

---

## 6. Étape 2 : configurer l'environnement

```bash
cp .env.example .env              # Windows PowerShell : copy .env.example .env
```

Ouvrez `.env` et **changez au minimum** `POSTGRES_PASSWORD` et `JWT_SECRET` :

```ini
POSTGRES_USER=cloudops
POSTGRES_PASSWORD=change_me
POSTGRES_DB=cloudops

JWT_SECRET=change_me_with_a_long_random_string
JWT_EXPIRES_IN=1d

FRONTEND_URL=http://localhost:3000
NEXT_PUBLIC_API_URL=http://localhost:3001/api
```

Générer un secret aléatoire :
```bash
openssl rand -hex 32        # Windows : utilisez Git Bash, ou tapez une longue chaîne aléatoire
```

| Variable | Rôle |
|---|---|
| `POSTGRES_*` | Identifiants de la base créée par Docker |
| `JWT_SECRET` | Clé de signature des tokens (gardez-la secrète) |
| `JWT_EXPIRES_IN` | Durée de validité du token (`1d` = 1 jour) |
| `FRONTEND_URL` | URL autorisée par le CORS de l'API |
| `NEXT_PUBLIC_API_URL` | URL de l'API **vue depuis le navigateur**, figée au build du front |

---

## 7. Étape 3A : lancer avec Docker (recommandé)

**1. Construire et démarrer** (le premier build prend plusieurs minutes) :
```bash
docker compose up --build -d
docker compose ps                 # les 3 services doivent être "running"
docker compose logs -f backend    # Ctrl+C pour quitter les logs
```

Au démarrage, l'API crée automatiquement les tables : elle applique les migrations si le dossier `backend/prisma/migrations` existe, sinon elle exécute `prisma db push`.

**2. Comptes et données de démonstration : automatiques.**
Au démarrage, l'API exécute `prisma/seed.js` (dans le conteneur, sans `npm install` sur votre machine). Il crée les 3 comptes ci-dessous et, sur une base vide, un projet, 4 serveurs, 3 applications et 3 règles d'alerte. Il est idempotent : il peut tourner à chaque démarrage sans créer de doublons.
```bash
docker compose logs backend | findstr Seed     # Windows (cmd/PowerShell)
docker compose logs backend | grep Seed        # Linux / macOS
```
Résultat attendu : `Seed terminé : admin / devops / viewer + données de démonstration.`
Pour relancer le seed à la main : `docker compose exec backend node prisma/seed.js`. Pour repartir d'une base vierge : `docker compose down -v` puis `docker compose up -d`.

> Les données de démo ne sont créées que si la base ne contient encore aucun utilisateur. Si vous vous êtes inscrit avant le premier seed, les comptes de démo sont créés mais pas le jeu de données : faites `docker compose down -v` pour repartir de zéro.

**3. Ouvrir l'application**

| Service | URL |
|---|---|
| Application web | http://localhost:3000 |
| API | http://localhost:3001/api |
| Swagger | http://localhost:3001/api/docs |

### Comptes de démonstration

| Rôle | Email | Mot de passe | Droits |
|---|---|---|---|
| Admin | admin@cloudops.io | Admin123! | Tout, dont gestion des utilisateurs |
| DevOps | devops@cloudops.io | Devops123! | Créer/modifier projets, serveurs, applications, règles ; traiter les alertes |
| Viewer | viewer@cloudops.io | Viewer123! | Consultation seule |

Les comptes créés via « Créer un compte » sont des Viewer ; un Admin change leur rôle dans la page **Utilisateurs**. Changez ces mots de passe en production.

**Arrêter / relancer / réinitialiser**
```bash
docker compose down               # arrête, garde les données
docker compose up -d              # relance
docker compose down -v            # arrête ET efface la base (repartir de zéro)
docker compose up --build -d      # reconstruit après modification du code ou de .env
```

---

## 8. Étape 3B : lancer en développement local

Utile pour modifier le code avec rechargement automatique.

**1. Base de données seule**
```bash
docker compose up -d db
```

**2. Backend** (terminal 1)
```bash
cd backend
cp ../.env.example .env           # Windows : copy ..\.env.example .env
```
Ajoutez dans `backend/.env` (hôte `localhost` car l'API tourne hors Docker) :
```ini
DATABASE_URL=postgresql://cloudops:change_me@localhost:5432/cloudops?schema=public
```
Puis :
```bash
npm install
npx prisma migrate dev --name init    # crée la migration (à committer), applique le schéma, lance le seed
npm run start:dev                     # API sur http://localhost:3001/api
```
Si le seed ne se lance pas automatiquement : `npx prisma db seed`.

### Fonctionnalités du frontend

Thème clair/sombre, tableau de bord temps réel (KPI, courbes CPU multi-serveurs, jauges, répartitions, alertes récentes), serveurs (filtres, vue tableau/cartes, tri, jauges live, CRUD en modale, export CSV), détail serveur (périodes 1 h–7 j, courbes CPU/RAM/disque, disponibilité 24 h/7 j, alertes, applications), projets (cartes, onglets environnements/équipe/serveurs/applications), applications, alertes (incidents + règles activables), utilisateurs (rôles, activation), profil (matrice des droits), notifications, toasts, confirmations, pages d'erreur, responsive mobile.


**3. Frontend** (terminal 2)
```bash
cd frontend
npm install
npm run dev                           # http://localhost:3000
```

Le front lit `NEXT_PUBLIC_API_URL` (défaut `http://localhost:3001/api`). Pour la changer en local, créez `frontend/.env.local` :
```ini
NEXT_PUBLIC_API_URL=http://localhost:3001/api
```

> Pensez à **committer le dossier `backend/prisma/migrations`** généré : c'est une preuve de travail sur « modèles de données, entités, migrations » (semaine 2).

---

## 9. Étape 4 : vérifier que tout fonctionne

Parcours de test à suivre dans l'ordre :

1. Ouvrez http://localhost:3000 et connectez-vous en **Admin**.
2. **Dashboard** : compteurs, camembert des statuts de serveurs, histogrammes. Changez le filtre **Projet**.
3. **Serveurs** : recherchez `web`, filtrez par statut, créez un serveur (IP valide obligatoire).
4. Cliquez sur `web-prod-01` : après 1 à 2 minutes, la courbe CPU / RAM / disque se remplit (collecte simulée chaque minute). Un serveur en `MAINTENANCE` n'est pas mesuré.
5. **Alertes → Règles et seuils** : ajoutez « CPU > 20 % » ; à la prochaine collecte une alerte apparaît dans **Incidents**. Cliquez **Acquitter**, puis **Résoudre**.
6. **Projets** : ouvrez un projet, ajoutez un environnement, affectez `viewer@cloudops.io` à l'équipe.
7. **Applications** : créez une application (choisissez d'abord le projet, puis l'environnement), changez son statut.
8. **Utilisateurs** (Admin) : changez le rôle d'un compte.
9. Déconnectez-vous, connectez-vous en **Viewer** : les boutons de création / suppression disparaissent. Même en appelant l'API directement, vous obtenez **403**.
10. Connectez-vous en **DevOps** : peut créer et modifier, mais pas supprimer un serveur ni un projet, ni gérer les utilisateurs.

---

## 10. Utiliser Swagger

1. Ouvrez http://localhost:3001/api/docs.
2. Déroulez **Auth → POST /auth/login**, cliquez *Try it out*, envoyez :
   ```json
   { "email": "admin@cloudops.io", "password": "Admin123!" }
   ```
3. Copiez la valeur `accessToken` de la réponse.
4. Cliquez sur **Authorize** (en haut à droite), collez le token, validez.
5. Testez n'importe quelle route (ex. `GET /servers?page=1&limit=5&status=ONLINE`).

Test en ligne de commande :
```bash
TOKEN=$(curl -s -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@cloudops.io","password":"Admin123!"}' | sed -E 's/.*"accessToken":"([^"]+)".*/\1/')

curl -H "Authorization: Bearer $TOKEN" "http://localhost:3001/api/servers?limit=5"
```

Convention de réponse pour les listes : `{ "data": [...], "meta": { "total", "page", "limit", "totalPages" } }`. Paramètres communs : `page`, `limit` (max 100), `search`.

---

## 11. Lancer les tests

```bash
# Méthode 1 (recommandée, sans rien installer : tout tourne dans Docker)
docker compose --profile test run --rm tests      # tests unitaires puis test d'intégration HTTP

# Méthode 2 (Node 22 installé sur la machine)
cd backend
npm install
npm test              # unitaires : auth, serveurs, alertes, guard des rôles
npm run test:e2e      # intégration HTTP (guards, validation, pagination), Prisma mocké, sans base
npm run test:cov      # rapport de couverture dans backend/coverage/
```

Faites une **capture du résultat** et du rapport de couverture pour le rapport technique.

---

## 12. Commandes utiles

**Docker**
```bash
docker compose ps                       # état
docker compose logs -f backend          # logs API
docker compose logs -f frontend         # logs front
docker compose restart backend          # redémarrer un service
docker compose exec db psql -U cloudops -d cloudops    # console SQL
docker system prune -f                  # nettoyer les images inutilisées
```

**Prisma** (depuis `backend/`)
```bash
npx prisma generate                     # régénère le client après modification du schéma
npx prisma migrate dev --name <nom>     # nouvelle migration en dev
npx prisma migrate deploy               # applique les migrations (production)
npx prisma db seed                      # recharge comptes + données de démo
npx prisma studio                       # interface web de la base (http://localhost:5555)
npx prisma validate                     # vérifie le schéma
```

**NestJS / Next.js**
```bash
npm run build                           # compile
npm run start:dev                       # backend avec rechargement
npm run dev                             # frontend avec rechargement
```

---

## 12 bis. Réinitialiser complètement

```bash
docker compose down -v
docker compose up --build -d
cd backend && npx prisma db seed        # avec DATABASE_URL défini (voir section 7)
```

---

## 13. Travail en équipe avec Git

Le sujet exige un **historique Git reflétant la contribution de chaque étudiant** : chacun commite sous son propre nom, avec des commits fréquents.

**Convention de messages** : `feat:` (fonctionnalité), `fix:` (correction), `docs:`, `test:`, `refactor:`, `chore:`.

**Cycle de travail par fonctionnalité**
```bash
git checkout main && git pull
git checkout -b feature/alerts-page
# ... modifications ...
git add .
git commit -m "feat(alerts): ajoute la page des règles d'alerte"
git push -u origin feature/alerts-page
```
Puis sur GitHub : **Pull Request** vers `main`, relue par un coéquipier, puis *Merge*.
```bash
git checkout main && git pull           # récupérer le merge
```

**Répartition conseillée (trinôme)**

| Membre | Responsabilités |
|---|---|
| A | Backend : auth, users, projets, applications ; tests |
| B | Backend : serveurs, monitoring, alertes, dashboard ; Docker et déploiement |
| C | Frontend : toutes les pages ; documentation et rapport |

En binôme, fusionnez B et C selon la charge. Chaque membre doit pouvoir **expliquer et modifier en direct n'importe quelle partie** (modification technique demandée à la soutenance).

Vérifier les contributions :
```bash
git shortlog -sn                        # nombre de commits par auteur
git log --oneline --graph --all | head -30
```

---

## 14. Déploiement sur un VPS / VM

Ce que le sujet demande : « application déployée ou démontrable sur VM ». N'importe quel fournisseur convient (OVH, Hetzner, DigitalOcean, Scaleway, VM d'école, VirtualBox).

**1. Préparer le serveur** (Ubuntu 22.04 ou 24.04, 2 Go de RAM minimum)
```bash
ssh <utilisateur>@<IP_DU_SERVEUR>
sudo apt update && sudo apt upgrade -y
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
exit    # reconnectez-vous en SSH pour appliquer le groupe docker
```

**2. Récupérer le code**
```bash
git clone https://github.com/<VOTRE_COMPTE>/cloudops-manager.git
cd cloudops-manager
cp .env.example .env
nano .env
```

**3. Adapter `.env` à l'adresse du serveur**
```ini
POSTGRES_PASSWORD=<mot_de_passe_solide>
JWT_SECRET=<résultat de: openssl rand -hex 32>
FRONTEND_URL=http://<IP_OU_DOMAINE>:3000
NEXT_PUBLIC_API_URL=http://<IP_OU_DOMAINE>:3001/api
```
`NEXT_PUBLIC_API_URL` est figée au build : toute modification demande `docker compose up --build -d`.

**4. Pare-feu**
```bash
sudo ufw allow OpenSSH
sudo ufw allow 3000
sudo ufw allow 3001
sudo ufw enable
```
(Chez certains fournisseurs il faut aussi ouvrir les ports dans l'interface web.)

**5. Lancer**
```bash
docker compose up --build -d
docker compose ps
```

**6. Données de démo** : le seed s'exécute automatiquement au démarrage de l'API (comptes `admin@cloudops.io`, `devops@cloudops.io`, `viewer@cloudops.io` et jeu de données). Rien à lancer. Vérifiez avec `docker compose logs backend | grep Seed`.

**7. Tester** : http://<IP_OU_DOMAINE>:3000 et http://<IP_OU_DOMAINE>:3001/api/docs.

**Mettre à jour après un nouveau commit**
```bash
git pull
docker compose up --build -d
```

**Sauvegarder la base**
```bash
docker compose exec db pg_dump -U cloudops cloudops > backup.sql
```

**HTTPS (recommandé, facultatif)** : avec un nom de domaine pointant vers le serveur, placez **Caddy** devant l'application. Exemple de `Caddyfile` :
```
mondomaine.com {
    reverse_proxy localhost:3000
}
api.mondomaine.com {
    reverse_proxy localhost:3001
}
```
Dans ce cas, mettez `FRONTEND_URL=https://mondomaine.com` et `NEXT_PUBLIC_API_URL=https://api.mondomaine.com/api`, puis reconstruisez.

---

## 15. Déploiement sur AWS avec boto3 (Docker local + AWS)

C'est **la même application Docker** qui tourne sur votre PC (Docker Desktop, sections 7 à 12) **et** sur AWS. Un script Python unique, `deploy/aws/deploy.py` (boto3), construit toute l'infrastructure et déploie les versions. Le schéma est dans `docs/CloudOps-AWS-HA-Architecture.drawio` (à ouvrir avec https://app.diagrams.net : *File → Open from → Device*).

```
Votre PC (Docker Desktop)                       AWS
  docker compose up  → http://localhost:3000     Internet → ALB (/ → :3000, /api/* → :3001)
  python deploy.py … ─ boto3 ─────────────────►   → Auto Scaling Group : EC2 + Docker Compose (frontend + backend)
  docker build + push ────────────────────────►   → RDS PostgreSQL (sous-réseau privé)
                                                  ECR · S3 · Secrets Manager · IAM · Systems Manager · CloudWatch · SNS
```

### 15.1 Ce que le script crée (fondamentaux AWS couverts)

| Domaine | Services |
|---|---|
| Réseau | VPC, 2 zones de disponibilité, sous-réseaux publics / applicatifs / base, Internet Gateway, NAT Gateway, tables de routage |
| Sécurité | Security groups chaînés ALB-SG → EC2-SG → RDS-SG, rôle IAM d'instance, Secrets Manager (mot de passe BDD, JWT_SECRET), pas de SSH (Session Manager) |
| Calcul | Launch Template, Auto Scaling Group (EC2 Amazon Linux 2023 + Docker Compose) |
| Données | RDS PostgreSQL 16 chiffré, sauvegardes automatiques, sauvegarde `pg_dump` nocturne dans S3 |
| Entrée | Application Load Balancer, 2 target groups avec health checks (`/healthz`, `/api/health`) |
| Images | 2 dépôts ECR (tags immuables, analyse de sécurité, conservation des 10 dernières) |
| Exploitation | CloudWatch (logs des conteneurs, mémoire/disque, 7 alarmes), SNS (e-mail), Systems Manager (Run Command) |
| Options | HTTPS (ACM) + nom de domaine (Route 53), CloudTrail, AWS Budgets |

### 15.2 Prérequis (une seule fois)

1. **Compte AWS** avec moyen de paiement (https://aws.amazon.com). Le déploiement coûte environ **90 USD/mois si laissé allumé** (ALB, NAT Gateway, RDS, EC2) : vous le détruirez après la démonstration (15.9).
2. **Ne pas utiliser le compte root.** Console AWS → **IAM → Users → Create user** (`cloudops-deployer`) → *Attach policies directly* → **AdministratorAccess** (acceptable pour un projet de cours ; à restreindre en entreprise) → créez l'utilisateur → onglet *Security credentials* → **Create access key** (*Command Line Interface*) → notez l'*Access key ID* et la *Secret access key*.
3. **AWS CLI** : https://aws.amazon.com/cli/ puis
   ```bash
   aws configure          # Access key, Secret key, région : eu-west-3, format : json
   aws sts get-caller-identity     # doit afficher votre compte
   ```
4. **Python 3.10 ou plus** (`python --version`) et **Docker Desktop démarré** (`docker version` ne doit pas afficher d'erreur).
5. Dans la console AWS, vérifiez que la région choisie est bien `eu-west-3` (Paris) en haut à droite.

### 15.3 Installer boto3

```bash
cd cloudops-manager/deploy/aws
python -m venv .venv
# Windows PowerShell :   .\.venv\Scripts\Activate.ps1      (si bloqué : Set-ExecutionPolicy -Scope Process Bypass)
# Linux / macOS :        source .venv/bin/activate
pip install -r requirements.txt
```

### 15.4 Configurer

```bash
cp config.example.json config.json      # Windows : copy config.example.json config.json
```
Ouvrez `config.json` et mettez au minimum votre **adresse e-mail** (`alert_email`). Paramètres :

| Clé | Défaut | Rôle |
|---|---|---|
| `project` | `cloudops` | préfixe de toutes les ressources (2 à 15 caractères) |
| `region` | `eu-west-3` | région AWS |
| `instance_type` | `t3.small` | `t4g.small` (Graviton) accepté : le script construit alors en arm64 |
| `use_nat_gateway` | `true` | `false` économise ~35 USD/mois : les EC2 passent en sous-réseau public (protégées par security group) |
| `nat_per_az` | `true` | un NAT Gateway par zone (pas de point de défaillance unique) ; `false` : un seul NAT partagé, moins cher |
| `asg_min / desired / max` | `2 / 2 / 4` | 2 instances minimum réparties sur 2 zones, jusqu'à 4 (Auto Scaling sur CPU moyen à 60 %). La collecte de supervision utilise un verrou PostgreSQL : un seul leader par minute, sans doublons. Les releases sont déployées instance par instance (rolling) |
| `db_instance_class` | `db.t3.micro` | taille RDS |
| `db_multi_az` | `true` | base de secours synchrone dans l'autre zone (bascule automatique) ; `false` pour économiser ~13 USD/mois en test |
| `alert_email` | vide | destinataire des alarmes (confirmez l'e-mail reçu de SNS) |
| `domain_name`, `hosted_zone_id` | vides | HTTPS + nom de domaine (Route 53 / ACM) |
| `enable_backup_cron` | `true` | sauvegarde pg_dump chaque nuit à 02:00 UTC vers S3 |
| `enable_cloudtrail`, `budget_usd` | `false`, `0` | options d'audit et d'alerte de budget (nécessite `alert_email`) |

`config.json` et `state.json` (créé par le script, contient les identifiants des ressources) sont ignorés par Git : ne les publiez pas.

### 15.5 Déployer

```bash
python deploy.py plan        # affiche ce qui sera créé et le coût indicatif (rien n'est créé)
python deploy.py deploy      # crée l'infrastructure : 15 à 25 minutes (NAT Gateway, RDS)
python deploy.py release     # construit les images sur votre PC, les pousse dans ECR, déploie
```
`deploy` peut être relancé après une erreur : il reprend là où il s'est arrêté grâce à `state.json`.
`release` affiche l'URL à la fin (`http://<dns-alb>`). Ouvrez-la : le frontend répond sur `/`, l'API sur `/api`, Swagger sur `/api/docs`.

**Créer le premier compte administrateur** (la base de production est vide) :
```bash
python deploy.py create-admin --email admin@exemple.com        # le mot de passe est demandé
```
`python deploy.py seed` charge à la place les comptes de démonstration connus (`admin@cloudops.io`, etc.) : pratique pour la soutenance, à ne jamais laisser sur un vrai système.

### 15.6 Vérifier

```bash
python deploy.py status      # ASG, santé des cibles de l'ALB, état de RDS, release en cours
python deploy.py outputs     # URL, adresse RDS, bucket, dépôt ECR
```
Contrôles dans la console AWS : **EC2 → Target Groups** (les deux groupes en *healthy*), **CloudWatch → Log groups → /cloudops/app** (logs des conteneurs), **CloudWatch → Alarms**, **RDS** (instance *Available*, non publique), **Systems Manager → Session Manager** pour ouvrir un terminal sur l'instance sans SSH (`docker ps`, `docker logs cloudops-api`).

### 15.7 Mettre à jour, revenir en arrière, sauvegarder

```bash
python deploy.py release                 # nouvelle version : tag automatique vAAAAMMJJ-HHMMSS-<commit>
python deploy.py deploy-tag v2026...     # redéployer une version déjà présente dans ECR
python deploy.py rollback                # revient à la release précédente (2 rollback d'affilée alternent entre 2 versions : utilisez deploy-tag pour une version précise)
python deploy.py backup                  # pg_dump immédiat vers s3://<bucket>/backups/
```
Si une release n'est pas saine (contrôle de santé de 200 s), l'instance revient automatiquement à la précédente. Les tags d'images sont immuables : chaque `release` crée un nouveau tag.

### 15.8 Mesures du monitoring

Les mesures serveurs restent **simulées** (cron du backend toutes les minutes) : le sujet n'autorise la collecte réelle que sur une infrastructure de test contrôlée.

### 15.9 Supprimer pour arrêter la facturation

```bash
python deploy.py destroy        # demande de retaper le nom du projet (ou --yes)
```
Le script supprime dans l'ordre inverse (ASG, ALB, RDS, NAT, réseau, secrets, S3, ECR…), **sans snapshot final** de la base. Ensuite, vérifiez dans la console qu'il ne reste ni NAT Gateway, ni ALB, ni RDS, ni Elastic IP, et consultez *Billing*.

### 15.10 Dépannage AWS

| Symptôme | Cause probable / action |
|---|---|
| `AccessDenied` / `UnauthorizedOperation` | l'utilisateur IAM n'a pas les droits (AdministratorAccess) ou `aws configure` pointe un autre compte |
| `VcpuLimitExceeded`, `InstanceLimitExceeded` | compte neuf limité : demandez une augmentation de quota ou changez `instance_type` |
| `release` : « Aucune instance prête (Session Manager) » | l'instance n'a pas de sortie Internet (NAT / IGW) ou son profil IAM est absent ; attendez 3 à 5 minutes après `deploy`, puis relancez |
| Cibles *unhealthy* | Session Manager → `sudo tail -n 80 /var/log/cloudops-bootstrap.log` puis `docker logs cloudops-api` |
| ALB répond 503 juste après `deploy` | normal tant qu'aucune release n'est déployée : lancez `release` |
| `docker build` échoue sous Windows | Docker Desktop n'est pas démarré, ou manque de mémoire (Settings → Resources) |
| `destroy` bloqué sur un security group / subnet | des cartes réseau mettent quelques minutes à disparaître : relancez `destroy` |
| `state.json` perdu | supprimez à la main les ressources portant le tag `Project=cloudops` (console, *Resource Groups → Tag Editor*) |

### 15.11 Limites à connaître (honnêteté technique)

- Le script a été **testé hors ligne** (tests unitaires avec une fausse session AWS : enchaînement des étapes, idempotence, destruction) mais **pas exécuté sur un vrai compte AWS** par son auteur. Faites un premier essai tôt, pas la veille de la soutenance, et signalez toute erreur d'API pour correction.
- Les coûts sont des ordres de grandeur : vérifiez avec AWS Pricing Calculator.
- Étapes optionnelles (CloudTrail, Budgets, alias Route 53) : une erreur est affichée mais n'arrête pas le déploiement.
- Pour économiser en test : `asg_min`/`asg_desired`/`asg_max` à 1, `db_multi_az` à false et `nat_per_az` à false (moins de haute disponibilité).

---

## 16. CI/CD avec GitHub Actions (bonus)

Le fichier `.github/workflows/ci.yml` est déjà fourni. À chaque `push` et `pull request`, GitHub :
1. installe le backend, génère le client Prisma, lance les tests unitaires et d'intégration, compile ;
2. compile le frontend ;
3. construit les images Docker.

Pour l'activer, il suffit de pousser le dépôt sur GitHub :
```bash
git add .github && git commit -m "ci: ajoute le workflow GitHub Actions" && git push
```
Le résultat apparaît dans l'onglet **Actions** du dépôt ; ajoutez le badge dans le README si vous voulez :
```markdown
![CI](https://github.com/<VOTRE_COMPTE>/cloudops-manager/actions/workflows/ci.yml/badge.svg)
```

**Aller plus loin (déploiement automatique)** : ajoutez un job qui se connecte en SSH au serveur et exécute `git pull && docker compose up --build -d`. Stockez la clé privée et l'IP dans *Settings → Secrets and variables → Actions* (jamais en clair dans le dépôt).

---

## 17. Planning des 8 semaines

| Semaine | Livrable du sujet | Où c'est dans le projet | À faire / commandes |
|---|---|---|---|
| 1 | Analyse, UML, architecture, dépôt Git | `docs/analyse-uml.md` | `git init`, premier push, exporter les diagrammes en PNG (mermaid.live) |
| 2 | Modèles de données, entités, migrations, modules NestJS | `backend/prisma/schema.prisma`, `backend/src/*` | `npx prisma migrate dev --name init`, committer `prisma/migrations` |
| 3 | JWT, Guards, rôles, validation, Swagger | `backend/src/auth`, `common`, DTO | Tester dans Swagger les 3 rôles (200 / 401 / 403) |
| 4 | Interface Next.js, authentification, consommation API | `frontend/src/app/(auth)`, `(app)` | **Évaluation intermédiaire (30 %)** : démo login + dashboard + liste de serveurs |
| 5 | Projets, serveurs, applications finalisés | modules `projects`, `servers`, `applications` + pages | Vérifier CRUD, filtres, pagination, états de chargement/erreur |
| 6 | Supervision, graphiques, alertes, dashboard | `monitoring`, `alerts`, `dashboard` + pages | Créer une règle basse, voir l'alerte, acquitter, résoudre |
| 7 | Docker, Compose, tests, déploiement | `Dockerfile`, `docker-compose.yml`, `*.spec.ts`, `test/` | Sections 11 et 14 / 15 ; capture des tests |
| 8 | Correction, documentation, soutenance | README, rapport, présentation | Section 18 ; répétition de la démo |

Gardez toujours une **version démontrable** de l'application, même incomplète.

---

## 18. Livrables et soutenance

### Livrables à remettre

| Livrable | Où le trouver |
|---|---|
| Lien GitHub | dépôt avec historique de chaque membre |
| Application déployée ou démontrable | section 14 ou 15 (ou démo locale Docker) |
| Fichiers Docker | `backend/Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml` |
| README d'installation | ce fichier |
| Swagger | `/api/docs` (ajoutez des captures au rapport) |
| Diagramme d'architecture | `docs/analyse-uml.md` §5 |
| Modèle de données | `docs/analyse-uml.md` §3 (diagramme ER) et `schema.prisma` |
| Rapport technique (10 à 15 pages) | à rédiger (plan ci-dessous) |
| Support de présentation | à préparer (plan ci-dessous) |

### Plan du rapport technique (10 à 15 pages)

1. Introduction : contexte, objectifs, périmètre
2. Analyse des besoins : acteurs, cas d'utilisation, matrice des rôles
3. Conception : diagramme de classes / ER, séquences, architecture
4. Choix technologiques et justification (NestJS, Prisma, Next.js, Docker)
5. Réalisation backend : modules, DTO, validation, filtre d'exceptions, pagination, Swagger
6. Sécurité : JWT, bcrypt, Guards, RBAC (tableau des permissions)
7. Réalisation frontend : navigation, gestion des états, graphiques
8. Monitoring et alertes : simulation, évaluation des règles, cycle de vie d'un incident
9. Docker et déploiement : Dockerfiles multi-stage, Compose, volume de persistance, (AWS / VPS)
10. Tests : stratégie, résultats, couverture
11. Difficultés rencontrées, limites, améliorations (WebSocket, métriques réelles, HTTPS)
12. Conclusion, répartition du travail par membre, annexes (captures)

### Déroulé de la soutenance (5 + 10 + 5 minutes)

| Partie | Durée | Contenu |
|---|---|---|
| Présentation | 5 min | Problème, architecture, stack, modèle de données (4 à 6 diapositives) |
| Démonstration | 10 min | Scénario ci-dessous |
| Questions | 5 min | Questions techniques ; **une modification en direct peut être demandée à chaque membre** |

**Scénario de démo (10 min)**
1. Connexion Admin → dashboard (filtre par projet).
2. Création d'un serveur et d'une application.
3. Page d'un serveur : courbe de monitoring et disponibilité.
4. Règle « CPU > 20 % » → alerte → acquittement → résolution.
5. Connexion Viewer : boutons absents ; montrer le 403 dans Swagger.
6. Swagger : endpoints documentés ; `docker compose ps` ; URL déployée.

**Modifications en direct possibles** (entraînez-vous) : ajouter un champ à un DTO, ajouter un filtre à une liste, changer un seuil ou une règle de rôle (`@Roles(...)`), ajouter un compteur au dashboard.

**Conseils** : répétez deux fois ; préparez une base avec des données de démo (`prisma db seed`) ; ayez un plan B local si le réseau tombe ; sachez expliquer chaque fichier que vous avez écrit.

---

## 19. Dépannage

| Problème | Cause probable | Solution |
|---|---|---|
| `Cannot connect to the Docker daemon` | Docker Desktop non lancé | Lancer Docker Desktop, attendre « Running » |
| `port is already allocated` (3000, 3001, 5432) | Port déjà utilisé | Arrêter l'autre programme, ou changer le port à gauche dans `docker-compose.yml` (ex. `"3100:3000"`) |
| Page web OK mais connexion échoue (« Erreur réseau ») | `NEXT_PUBLIC_API_URL` incorrecte ou API arrêtée | `docker compose ps`, corriger `.env`, relancer avec `--build` |
| Erreur CORS dans la console du navigateur | `FRONTEND_URL` ≠ URL réelle du front | Corriger `FRONTEND_URL`, `docker compose up -d --build backend` |
| Connexion impossible avec les comptes de démo | Seed non exécuté | Section 7, étape 2 |
| `Environment variable not found: DATABASE_URL` | `backend/.env` manquant (mode local) | Ajouter la ligne `DATABASE_URL=...` |
| `P1001: Can't reach database server` | Base arrêtée ou mauvais hôte | `docker compose up -d db` ; hôte `localhost` hors Docker, `db` dans Docker |
| `P1000: Authentication failed` | Mot de passe différent de celui déjà stocké dans le volume | Aligner `POSTGRES_PASSWORD`, ou `docker compose down -v` pour recréer la base |
| `The table ... does not exist` | Schéma non créé | `docker compose restart backend` (il applique `db push`/migrations) ou `npx prisma migrate dev` |
| Seed : `Cannot find module '@prisma/client'` ou `.prisma/client` | Client non généré | `npx prisma generate` |
| Aucune mesure sur la page d'un serveur | Collecte toutes les minutes | Attendre 1 à 2 min ; un serveur `MAINTENANCE` n'est pas mesuré |
| Build du front tué (`Killed`, code 137) sur petite VM | Manque de RAM | Ajouter un swap (section 15, étape 4) ou une instance plus grande |
| `permission denied` sur `docker` (Linux) | Utilisateur hors du groupe docker | `sudo usermod -aG docker $USER`, reconnexion |
| Après avoir changé l'IP du serveur, le front appelle l'ancienne adresse | `NEXT_PUBLIC_API_URL` est figée au build | Corriger `.env`, `docker compose up --build -d` |
| Erreur de version Node (`engine`) | Node trop ancien | Installer Node 22 LTS |
| Voir les logs détaillés | — | `docker compose logs -f backend` ou `frontend` |

---

## 20. Checklist finale

**Fonctionnel**
- [ ] 3 rôles testés (Admin, DevOps, Viewer) avec permissions distinctes côté backend
- [ ] CRUD projets, serveurs, applications opérationnels, avec filtres, recherche, pagination
- [ ] Monitoring : mesures, historique, disponibilité, graphiques
- [ ] Alertes : règles, déclenchement, acquittement, résolution, historique
- [ ] Dashboard avec compteurs, graphiques et filtre

**Exigences techniques**
- [ ] 8 entités liées minimum (10 dans le schéma) et 20 endpoints documentés (42 réalisés)
- [ ] DTO + pipes de validation, filtre d'exceptions global
- [ ] Interface responsive, états de chargement et d'erreur
- [ ] Tests unitaires et d'intégration qui passent (`npm test`, `npm run test:e2e`)

**Livrables**
- [ ] Dépôt GitHub avec commits de **chaque** membre et dossier `prisma/migrations`
- [ ] Application déployée (ou démo Docker locale prête)
- [ ] Rapport technique de 10 à 15 pages
- [ ] Support de présentation, scénario de démo répété
- [ ] Diagrammes exportés en images (UML, ER, architecture)
- [ ] Secrets absents du dépôt (`.env` ignoré)

**Bonus (jusqu'à +2)**
- [ ] CI/CD GitHub Actions actif (section 16)
- [ ] Déploiement AWS EC2 (section 15)
- [ ] WebSocket / métriques temps réel (non inclus : à ajouter si le temps le permet)
