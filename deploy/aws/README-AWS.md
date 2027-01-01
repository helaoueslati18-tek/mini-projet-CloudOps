# Déploiement AWS (boto3) : aide-mémoire

Guide complet, pas à pas : **README.md à la racine, section 15**. Schéma : `docs/CloudOps-AWS-HA-Architecture.drawio`.

```bash
cd deploy/aws
python -m venv .venv && source .venv/bin/activate     # Windows : .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp config.example.json config.json                    # puis éditer alert_email
python deploy.py plan
python deploy.py deploy          # 15 à 25 min
python deploy.py release         # build local + push ECR + déploiement
python deploy.py create-admin --email admin@exemple.com
python deploy.py status
python deploy.py destroy         # arrête la facturation
```

Contenu : `deploy.py` (toute l'infrastructure et les releases), `templates/` (scripts exécutés sur l'EC2 : `user-data.sh`, `deploy.sh`, `backup.sh`, `docker-compose.aws.yml`, `cloudwatch-agent.json`), `tests/` (test hors ligne avec fausse session AWS : `python -m unittest discover -s deploy/aws/tests`).
