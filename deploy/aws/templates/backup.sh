#!/bin/bash
# Sauvegarde logique de la base RDS (pg_dump) vers S3 :  /opt/cloudops/backup.sh
# Complète les sauvegardes automatiques de RDS ; lancée chaque nuit par cron si activé.
set -euo pipefail
cd /opt/cloudops
set -a
# shellcheck disable=SC1091
. ./settings.env
set +a

# Appel planifié (--scheduled) : avec plusieurs instances, une seule sauvegarde par nuit.
if [ "${1:-}" = "--scheduled" ]; then
  sleep $((RANDOM % 300))
  if [ -n "$(aws s3 ls "s3://${BUCKET}/backups/cloudops-$(date -u +%Y%m%d)-" --region "${REGION}" 2>/dev/null)" ]; then
    echo "Sauvegarde du jour déjà présente : rien à faire"
    exit 0
  fi
fi

DBJSON=$(aws secretsmanager get-secret-value --secret-id "${PROJECT}/db" --query SecretString --output text --region "${REGION}")
export DBJSON
eval "$(python3 - <<'PY'
import json
import os
import shlex

db = json.loads(os.environ["DBJSON"])
for key, value in (("PGHOST", db["host"]), ("PGPORT", str(db["port"])), ("PGUSER", db["username"]),
                   ("PGPASSWORD", db["password"]), ("PGDATABASE", db["dbname"])):
    print("export %s=%s" % (key, shlex.quote(value)))
PY
)"

STAMP=$(date -u +%Y%m%d-%H%M%S)
FILE="/tmp/cloudops-${STAMP}.dump"
docker run --rm -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGSSLMODE=require \
  postgres:16-alpine pg_dump -Fc > "${FILE}"
aws s3 cp "${FILE}" "s3://${BUCKET}/backups/cloudops-${STAMP}.dump" --region "${REGION}"
rm -f "${FILE}"
echo "Sauvegarde envoyée : s3://${BUCKET}/backups/cloudops-${STAMP}.dump"
