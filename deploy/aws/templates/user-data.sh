#!/bin/bash
# Amorçage d'une instance CloudOps (exécuté une seule fois, au premier démarrage, par cloud-init).
# Les valeurs entre doubles arobases sont remplacées par deploy.py avant l'envoi à AWS.
set -uxo pipefail
exec > >(tee /var/log/cloudops-bootstrap.log) 2>&1

PROJECT="@@PROJECT@@"
REGION="@@REGION@@"
BUCKET="@@BUCKET@@"
COMPOSE_VERSION="@@COMPOSE_VERSION@@"

# 1) Docker, cron et agent CloudWatch (Amazon Linux 2023)
dnf install -y docker cronie amazon-cloudwatch-agent
systemctl enable --now docker
systemctl enable --now crond

# 2) Plugin « docker compose »
mkdir -p /usr/local/lib/docker/cli-plugins
curl -fsSL "https://github.com/docker/compose/releases/download/${COMPOSE_VERSION}/docker-compose-linux-$(uname -m)" \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
chmod +x /usr/local/lib/docker/cli-plugins/docker-compose
usermod -aG docker ec2-user || true

# 3) Scripts et fichiers de déploiement (déposés dans S3 par deploy.py)
mkdir -p /opt/cloudops
aws s3 cp "s3://${BUCKET}/bootstrap/" /opt/cloudops/ --recursive --region "${REGION}"
chmod +x /opt/cloudops/*.sh

# 4) Métriques mémoire et disque vers CloudWatch
/opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 -s \
  -c file:/opt/cloudops/cloudwatch-agent.json

# 5) Sauvegarde nocturne de la base vers S3 (si activée)
if grep -q '^ENABLE_BACKUP_CRON=true' /opt/cloudops/settings.env; then
  echo "0 2 * * * root /opt/cloudops/backup.sh --scheduled >> /var/log/cloudops-backup.log 2>&1" > /etc/cron.d/cloudops-backup
fi

# 6) Si une release existe déjà (instance de remplacement), la déployer
TAG=$(aws ssm get-parameter --name "/${PROJECT}/release" --query Parameter.Value --output text --region "${REGION}" 2>/dev/null || true)
if [ -n "${TAG}" ] && [ "${TAG}" != "None" ]; then
  /opt/cloudops/deploy.sh "${TAG}" || true
fi

# 7) Amorçage terminé (deploy.py attend ce fichier avant de lancer une release)
touch /opt/cloudops/.bootstrap-done
