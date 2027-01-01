# Répartition du travail

| Membre | GitHub | Branche | Périmètre |
|---|---|---|---|
| Mohamed Aziz El Hamrouni | @MohamedAzizElHamrouni | `feature/backend-core` | Backend cœur, base de données, déploiement AWS, documentation |
| Hela Oueslati | @helaoueslati18-tek | `feature/frontend` | Interface Next.js complète |
| Youssef | @yossefbh | `feature/monitoring-devops` | Supervision, alertes, tableau de bord (API), Docker, tests, CI |

## Mohamed Aziz — Backend cœur, AWS, documentation
- `backend/package.json`, `nest-cli.json`, `tsconfig.json`, `.dockerignore`
- `backend/prisma/` (schéma, migrations, seed)
- `backend/src/` : `main.ts`, `app.module.ts`, `common/`, `prisma/`, `auth/`, `users/`, `projects/`, `servers/`, `applications/`, `health/` (avec leurs tests `*.spec.ts`)
- `deploy/aws/` (script boto3, modèles, tests, README-AWS)
- `docs/` (analyse UML, schéma d'architecture AWS), `README.md`

## Hela — Frontend
- `frontend/` sauf `Dockerfile` et `.dockerignore` : `package.json`, `next.config.js`, `tsconfig.json`, `public/`
- `frontend/src/app/` (layout, login/register, dashboard, servers, projects, applications, alerts, users, profile)
- `frontend/src/components/` et `frontend/src/lib/`

## Youssef — Supervision, DevOps, tests
- `backend/src/monitoring/`, `backend/src/alerts/`, `backend/src/dashboard/` (avec leurs tests)
- `backend/test/` (tests d'intégration e2e)
- `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/.dockerignore`, `docker-compose.yml`, `.env.example`
- `.github/workflows/ci.yml`

Règle : chacun commite **sa** partie depuis **son** compte, en plusieurs commits (un par module), dans sa branche, puis ouvre une Pull Request relue par un autre membre.
