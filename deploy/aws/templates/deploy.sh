#!/bin/bash
# Déploie une release sur cette instance :  /opt/cloudops/deploy.sh [TAG]
# - se connecte à ECR, lit les secrets dans Secrets Manager, écrit .env (droits 600)
# - télécharge les images, démarre docker compose, attend que l'application soit saine
# - en cas d'échec, revient automatiquement à la release précédente
set -euo pipefail
exec 9>/var/lock/cloudops-deploy.lock
flock 9   # un seul déploiement à la fois (le descripteur reste hérité lors d'un rollback)
cd /opt/cloudops
set -a
# shellcheck disable=SC1091
. ./settings.env
set +a

TAG="${1:-}"
if [ -z "${TAG}" ]; then
  TAG=$(aws ssm get-parameter --name "/${PROJECT}/release" --query Parameter.Value --output text --region "${REGION}")
fi
REGISTRY="${ACCOUNT}.dkr.ecr.${REGION}.amazonaws.com"
echo "== Déploiement de la release ${TAG}"

aws ecr get-login-password --region "${REGION}" | docker login --username AWS --password-stdin "${REGISTRY}"

DBJSON=$(aws secretsmanager get-secret-value --secret-id "${PROJECT}/db" --query SecretString --output text --region "${REGION}")
APPJSON=$(aws secretsmanager get-secret-value --secret-id "${PROJECT}/app" --query SecretString --output text --region "${REGION}")
PUBLIC_URL=$(aws ssm get-parameter --name "/${PROJECT}/public_url" --query Parameter.Value --output text --region "${REGION}" 2>/dev/null || echo "")
export DBJSON APPJSON PUBLIC_URL TAG REGISTRY

python3 - <<'PY'
import json
import os
import urllib.parse

db = json.loads(os.environ["DBJSON"])
app = json.loads(os.environ["APPJSON"])
if db.get("host") in (None, "", "pending"):
    raise SystemExit("La base RDS n'est pas encore prête (host absent du secret)")
password = urllib.parse.quote(db["password"], safe="")
url = "postgresql://%s:%s@%s:%s/%s?schema=public&sslmode=require" % (
    db["username"], password, db["host"], db["port"], db["dbname"])
registry, project, tag = os.environ["REGISTRY"], os.environ["PROJECT"], os.environ["TAG"]
lines = [
    "DATABASE_URL=" + url,
    "JWT_SECRET=" + app["JWT_SECRET"],
    "JWT_EXPIRES_IN=" + os.environ.get("JWT_EXPIRES_IN", "1d"),
    "FRONTEND_URL=" + os.environ.get("PUBLIC_URL", ""),
    "AWS_REGION=" + os.environ["REGION"],
    "LOG_GROUP=" + os.environ["LOG_GROUP"],
    "BACKEND_IMAGE=%s/%s-backend:%s" % (registry, project, tag),
    "FRONTEND_IMAGE=%s/%s-frontend:%s" % (registry, project, tag),
]
with open(".env.new", "w") as handle:
    handle.write("\n".join(lines) + "\n")
PY
chmod 600 .env.new
mv .env.new .env

if [ -f current_tag ]; then cp current_tag previous_tag; fi

docker compose -p cloudops --env-file .env -f docker-compose.yml pull
docker compose -p cloudops --env-file .env -f docker-compose.yml up -d --remove-orphans

ok=0
for _ in $(seq 1 40); do
  if curl -fsS http://127.0.0.1:3001/api/health/ready >/dev/null 2>&1 && curl -fsS http://127.0.0.1:3000/healthz >/dev/null 2>&1; then
    ok=1
    break
  fi
  sleep 5
done

if [ "${ok}" != "1" ]; then
  echo "!! La release ${TAG} n'est pas saine"
  docker compose -p cloudops --env-file .env -f docker-compose.yml ps || true
  docker logs --tail 40 cloudops-api || true
  if [ -z "${ROLLBACK:-}" ] && [ -f previous_tag ]; then
    PREV=$(cat previous_tag)
    echo "== Retour automatique à la release ${PREV}"
    ROLLBACK=1 exec ./deploy.sh "${PREV}"
  fi
  exit 1
fi

echo "${TAG}" > current_tag
echo "== Release ${TAG} en service"
