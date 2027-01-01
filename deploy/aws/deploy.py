#!/usr/bin/env python3
"""CloudOps Manager - déploiement AWS complet avec boto3 (infrastructure + releases Docker).

Architecture « Option 2 » : la même application Docker tourne sur votre PC (Docker Desktop)
et sur AWS : ALB -> Auto Scaling Group (EC2 + Docker Compose) -> RDS PostgreSQL,
images dans ECR, secrets dans Secrets Manager, logs/alarmes CloudWatch, alertes SNS,
sauvegardes S3, accès administrateur par Systems Manager (sans SSH).

Commandes :
  plan                  affiche ce qui sera créé et un ordre de grandeur des coûts
  deploy                crée toute l'infrastructure (reprise possible après erreur)
  release [--tag T]     construit les images sur votre PC, les pousse dans ECR, déploie
  deploy-tag TAG        redéploie une release déjà présente dans ECR
  rollback              revient à la release précédente (deux rollback d'affilée alternent entre deux versions :
                        pour une version précise, utilisez deploy-tag)
  seed                  charge les données de démonstration (à éviter en production)
  create-admin          crée/met à jour un compte ADMIN
  backup                lance une sauvegarde pg_dump vers S3
  status                état des ressources et de la santé de l'application
  outputs               affiche l'URL et les identifiants des ressources
  destroy [--yes]       supprime tout (et arrête la facturation)

Exemple : python deploy.py deploy && python deploy.py release
"""
import argparse
import base64
import getpass
import ipaddress
import json
import re
import secrets
import shlex
import string
import subprocess
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

try:  # boto3 est requis pour toutes les commandes (pip install -r requirements.txt)
    import boto3
    from botocore.exceptions import ClientError
except ImportError:  # pragma: no cover - message clair à l'exécution
    boto3 = None

    class ClientError(Exception):  # type: ignore[no-redef]
        response = {}

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
TEMPLATES = HERE / "templates"

DEFAULTS = {
    "project": "cloudops",
    "region": "eu-west-3",
    "vpc_cidr": "10.0.0.0/16",
    "instance_type": "t3.small",
    "use_nat_gateway": True,
    "nat_per_az": True,
    "asg_min": 2,
    "asg_desired": 2,
    "asg_max": 4,
    "db_instance_class": "db.t3.micro",
    "db_engine_version": "16",
    "db_storage_gb": 20,
    "db_multi_az": True,
    "db_backup_days": 7,
    "db_name": "cloudops",
    "db_username": "cloudops",
    "jwt_expires_in": "1d",
    "alert_email": "",
    "domain_name": "",
    "hosted_zone_id": "",
    "enable_backup_cron": True,
    "enable_cloudtrail": False,
    "budget_usd": 0,
    "compose_version": "v2.29.7",
    "log_retention_days": 14,
}


def log(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


def code(exc):
    return exc.response.get("Error", {}).get("Code", "")


def run(cmd, input_text=None, check=True):
    log("$ " + " ".join(shlex.quote(c) for c in cmd))
    return subprocess.run(cmd, input=input_text, text=True, check=check)


def sleep(seconds):
    time.sleep(seconds)


def gen_password(n=24):
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(n))


class Deployer:
    def __init__(self, config_path, session=None):
        self.config_path = Path(config_path)
        self.state_path = self.config_path.with_name("state.json")
        self.cfg = dict(DEFAULTS)
        if self.config_path.exists():
            self.cfg.update(json.loads(self.config_path.read_text(encoding="utf-8")))
        else:
            log("Aucun config.json : valeurs par défaut (copiez config.example.json pour personnaliser)")
        if not re.fullmatch(r"[a-z][a-z0-9-]{1,14}", self.cfg["project"]):
            raise SystemExit("project : 2 à 15 caractères, minuscules, chiffres ou tirets, commence par une lettre")
        self.p = self.cfg["project"]
        self.region = self.cfg["region"]
        self.state = {}
        if self.state_path.exists():
            self.state = json.loads(self.state_path.read_text(encoding="utf-8"))
        self._session = session
        self._clients = {}

    # ------------------------------------------------------------------ outils
    def save(self):
        self.state_path.write_text(json.dumps(self.state, indent=2, sort_keys=True), encoding="utf-8")

    def set(self, key, value):
        self.state[key] = value
        self.save()

    def client(self, name, region=None):
        key = (name, region or self.region)
        if key not in self._clients:
            if self._session is None:
                if boto3 is None:
                    raise SystemExit("boto3 absent : pip install -r requirements.txt")
                self._session = boto3.session.Session(region_name=self.region)
            self._clients[key] = self._session.client(name, region_name=region or self.region)
        return self._clients[key]

    def tags(self, name):
        return [{"Key": "Name", "Value": "%s-%s" % (self.p, name)}, {"Key": "Project", "Value": self.p}]

    def tag_spec(self, rtype, name):
        return [{"ResourceType": rtype, "Tags": self.tags(name)}]

    def optional(self, label, fn):
        try:
            fn()
        except Exception as exc:  # noqa: BLE001 - les options ne doivent jamais bloquer le déploiement
            log("!! Étape optionnelle ignorée (%s) : %s" % (label, exc))

    @property
    def account(self):
        if "account" not in self.state:
            self.set("account", self.client("sts").get_caller_identity()["Account"])
        return self.state["account"]

    @property
    def bucket(self):
        return ("%s-%s-%s" % (self.p, self.account, self.region)).lower()

    @property
    def log_group(self):
        return "/%s/app" % self.p

    @property
    def graviton(self):
        return re.match(r"^[a-z]+\d+g[a-z]*\.", self.cfg["instance_type"]) is not None

    @property
    def docker_platform(self):
        return "linux/arm64" if self.graviton else "linux/amd64"

    # --------------------------------------------------------------------- plan
    def plan(self):
        c = self.cfg
        nat = c["use_nat_gateway"]
        lines = [
            "Région %s, projet « %s »" % (self.region, self.p),
            "Réseau : VPC %s, 2 zones, sous-réseaux publics + applicatifs + base, %s" % (
                c["vpc_cidr"], ("%d NAT Gateway(s), un par zone" % (2 if c.get("nat_per_az", True) else 1)) if nat else "sans NAT (EC2 en sous-réseau public, restreintes par security group)"),
            "Calcul : Auto Scaling Group %s-%s instance(s) %s, Docker Compose (frontend + backend)" % (
                c["asg_min"], c["asg_max"], c["instance_type"]),
            "Base : RDS PostgreSQL %s %s, %d Go, Multi-AZ=%s" % (
                c["db_engine_version"], c["db_instance_class"], c["db_storage_gb"], c["db_multi_az"]),
            "Entrée : Application Load Balancer (/ -> :3000, /api/* -> :3001)",
            "Autres : ECR x2, S3, Secrets Manager x2, IAM, SSM, CloudWatch (logs + 7 alarmes), SNS",
            "Options : HTTPS/Route 53=%s, CloudTrail=%s, Budget=%s, sauvegarde nocturne=%s" % (
                bool(c["domain_name"] and c["hosted_zone_id"]), c["enable_cloudtrail"],
                bool(c["budget_usd"]), c["enable_backup_cron"]),
        ]
        nats = (2 if c.get("nat_per_az", True) else 1) if nat else 0
        cost = 22 * max(1, int(c["asg_min"])) + 13 + 15 + 35 * nats + (13 if c["db_multi_az"] else 0) + 4
        lines.append("Coût indicatif : environ %d USD/mois si laissé allumé (à vérifier avec AWS Pricing Calculator)." % cost)
        lines.append("Pensez à « python deploy.py destroy » après la démonstration.")
        print("\n".join(lines))

    # ------------------------------------------------------------- préparation
    def preflight(self):
        ident = self.client("sts").get_caller_identity()
        self.set("account", ident["Account"])
        log("Compte AWS %s (%s)" % (ident["Account"], ident["Arn"]))

    # ------------------------------------------------------------------ réseau
    def network(self):
        ec2 = self.client("ec2")
        if "vpc_id" not in self.state:
            vpc = ec2.create_vpc(CidrBlock=self.cfg["vpc_cidr"], TagSpecifications=self.tag_spec("vpc", "vpc"))["Vpc"]["VpcId"]
            ec2.get_waiter("vpc_available").wait(VpcIds=[vpc])
            ec2.modify_vpc_attribute(VpcId=vpc, EnableDnsSupport={"Value": True})
            ec2.modify_vpc_attribute(VpcId=vpc, EnableDnsHostnames={"Value": True})
            self.set("vpc_id", vpc)
            log("VPC %s" % vpc)
        vpc = self.state["vpc_id"]

        if "igw_id" not in self.state:
            igw = ec2.create_internet_gateway(TagSpecifications=self.tag_spec("internet-gateway", "igw"))["InternetGateway"]["InternetGatewayId"]
            ec2.attach_internet_gateway(InternetGatewayId=igw, VpcId=vpc)
            self.set("igw_id", igw)

        if "azs" not in self.state:
            zones = ec2.describe_availability_zones(Filters=[{"Name": "state", "Values": ["available"]}])["AvailabilityZones"]
            names = sorted(z["ZoneName"] for z in zones)[:2]
            if len(names) < 2:
                raise SystemExit("La région doit avoir au moins 2 zones de disponibilité")
            self.set("azs", names)

        if "subnets" not in self.state:
            blocks = list(ipaddress.ip_network(self.cfg["vpc_cidr"]).subnets(new_prefix=24))
            plan = {"public": (1, 2), "app": (11, 12), "db": (21, 22)}
            subnets = {}
            for kind, idx in plan.items():
                ids = []
                for i, az in enumerate(self.state["azs"]):
                    sid = ec2.create_subnet(VpcId=vpc, CidrBlock=str(blocks[idx[i]]), AvailabilityZone=az,
                                            TagSpecifications=self.tag_spec("subnet", "%s-%s" % (kind, "ab"[i])))["Subnet"]["SubnetId"]
                    ids.append(sid)
                subnets[kind] = ids
            self.set("subnets", subnets)
            for sid in subnets["public"]:
                ec2.modify_subnet_attribute(SubnetId=sid, MapPublicIpOnLaunch={"Value": True})
            if not self.cfg["use_nat_gateway"]:
                for sid in subnets["app"]:
                    ec2.modify_subnet_attribute(SubnetId=sid, MapPublicIpOnLaunch={"Value": True})
        subnets = self.state["subnets"]

        if "rt_public" not in self.state:
            rt = ec2.create_route_table(VpcId=vpc, TagSpecifications=self.tag_spec("route-table", "rt-public"))["RouteTable"]["RouteTableId"]
            ec2.create_route(RouteTableId=rt, DestinationCidrBlock="0.0.0.0/0", GatewayId=self.state["igw_id"])
            targets = list(subnets["public"]) + ([] if self.cfg["use_nat_gateway"] else list(subnets["app"]))
            assoc = [ec2.associate_route_table(RouteTableId=rt, SubnetId=s)["AssociationId"] for s in targets]
            self.state["rt_public_assoc"] = assoc
            self.set("rt_public", rt)

        if self.cfg["use_nat_gateway"] and not self.state.get("nat_done"):
            # Haute disponibilité : un NAT Gateway par zone (nat_per_az) ; sinon un seul, partagé.
            zones = range(len(subnets["app"])) if self.cfg.get("nat_per_az", True) else range(1)
            nats = self.state.setdefault("nat_ids", [])
            eips = self.state.setdefault("eip_allocs", [])
            rts = self.state.setdefault("rt_privates", [])
            assocs = self.state.setdefault("rt_private_assoc", [])
            for i in zones:
                if len(nats) > i:
                    continue
                eip = ec2.allocate_address(Domain="vpc", TagSpecifications=self.tag_spec("elastic-ip", "nat-eip-" + "ab"[i]))
                eips.append(eip["AllocationId"])
                self.set("eip_allocs", eips)
                nat = ec2.create_nat_gateway(SubnetId=subnets["public"][i], AllocationId=eip["AllocationId"],
                                             TagSpecifications=self.tag_spec("natgateway", "nat-" + "ab"[i]))["NatGateway"]["NatGatewayId"]
                nats.append(nat)
                self.set("nat_ids", nats)
            log("Attente des NAT Gateways (2 à 3 minutes)")
            ec2.get_waiter("nat_gateway_available").wait(NatGatewayIds=list(nats))
            for i, app_subnet in enumerate(subnets["app"]):
                if len(rts) > i:
                    continue
                nat = nats[i] if i < len(nats) else nats[0]
                rt = ec2.create_route_table(VpcId=vpc, TagSpecifications=self.tag_spec("route-table", "rt-private-" + "ab"[i]))["RouteTable"]["RouteTableId"]
                ec2.create_route(RouteTableId=rt, DestinationCidrBlock="0.0.0.0/0", NatGatewayId=nat)
                assocs.append(ec2.associate_route_table(RouteTableId=rt, SubnetId=app_subnet)["AssociationId"])
                rts.append(rt)
                self.set("rt_privates", rts)
            self.set("nat_done", True)

    def _allow(self, group_id, perms):
        try:
            self.client("ec2").authorize_security_group_ingress(GroupId=group_id, IpPermissions=perms)
        except ClientError as exc:
            if code(exc) != "InvalidPermission.Duplicate":
                raise

    def security_groups(self):
        ec2 = self.client("ec2")
        vpc = self.state["vpc_id"]
        sg = dict(self.state.get("sg", {}))
        for key, desc in (("alb", "ALB: HTTP/HTTPS depuis Internet"), ("ec2", "EC2: ports applicatifs depuis l ALB"),
                          ("rds", "RDS: PostgreSQL depuis les EC2")):
            if key in sg:
                continue
            sg[key] = ec2.create_security_group(GroupName="%s-%s-sg" % (self.p, key), Description=desc, VpcId=vpc,
                                                TagSpecifications=self.tag_spec("security-group", key + "-sg"))["GroupId"]
            self.set("sg", dict(sg))
        web = [{"IpProtocol": "tcp", "FromPort": p, "ToPort": p, "IpRanges": [{"CidrIp": "0.0.0.0/0"}]} for p in (80, 443)]
        self._allow(sg["alb"], web)
        self._allow(sg["ec2"], [{"IpProtocol": "tcp", "FromPort": p, "ToPort": p, "UserIdGroupPairs": [{"GroupId": sg["alb"]}]} for p in (3000, 3001)])
        self._allow(sg["rds"], [{"IpProtocol": "tcp", "FromPort": 5432, "ToPort": 5432, "UserIdGroupPairs": [{"GroupId": sg["ec2"]}]}])

    # -------------------------------------------------------------- ECR et S3
    def ecr(self):
        ecr = self.client("ecr")
        policy = json.dumps({"rules": [{"rulePriority": 1, "description": "garder les 10 dernières images",
                                        "selection": {"tagStatus": "any", "countType": "imageCountMoreThan", "countNumber": 10},
                                        "action": {"type": "expire"}}]})
        for name in ("backend", "frontend"):
            repo = "%s-%s" % (self.p, name)
            try:
                ecr.create_repository(repositoryName=repo, imageTagMutability="IMMUTABLE",
                                      imageScanningConfiguration={"scanOnPush": True},
                                      tags=[{"Key": "Project", "Value": self.p}])
            except ClientError as exc:
                if code(exc) != "RepositoryAlreadyExistsException":
                    raise
            ecr.put_lifecycle_policy(repositoryName=repo, lifecyclePolicyText=policy)
        self.set("ecr", True)

    def s3(self):
        s3 = self.client("s3")
        b = self.bucket
        try:
            if self.region == "us-east-1":
                s3.create_bucket(Bucket=b)
            else:
                s3.create_bucket(Bucket=b, CreateBucketConfiguration={"LocationConstraint": self.region})
        except ClientError as exc:
            if code(exc) not in ("BucketAlreadyOwnedByYou",):
                raise
        s3.put_public_access_block(Bucket=b, PublicAccessBlockConfiguration={
            "BlockPublicAcls": True, "IgnorePublicAcls": True, "BlockPublicPolicy": True, "RestrictPublicBuckets": True})
        s3.put_bucket_encryption(Bucket=b, ServerSideEncryptionConfiguration={
            "Rules": [{"ApplyServerSideEncryptionByDefault": {"SSEAlgorithm": "AES256"}}]})
        s3.put_bucket_lifecycle_configuration(Bucket=b, LifecycleConfiguration={"Rules": [
            {"ID": "expire-backups", "Status": "Enabled", "Filter": {"Prefix": "backups/"}, "Expiration": {"Days": 30}}]})
        self.set("bucket", b)

    def upload_bootstrap(self):
        s3 = self.client("s3")
        settings = "\n".join([
            "PROJECT=" + self.p, "REGION=" + self.region, "ACCOUNT=" + self.account, "BUCKET=" + self.bucket,
            "LOG_GROUP=" + self.log_group, "JWT_EXPIRES_IN=" + str(self.cfg["jwt_expires_in"]),
            "ENABLE_BACKUP_CRON=" + ("true" if self.cfg["enable_backup_cron"] else "false"), ""])
        files = {"settings.env": settings.encode(),
                 "deploy.sh": (TEMPLATES / "deploy.sh").read_bytes(),
                 "backup.sh": (TEMPLATES / "backup.sh").read_bytes(),
                 "docker-compose.yml": (TEMPLATES / "docker-compose.aws.yml").read_bytes(),
                 "cloudwatch-agent.json": (TEMPLATES / "cloudwatch-agent.json").read_bytes()}
        for name, body in files.items():
            s3.put_object(Bucket=self.bucket, Key="bootstrap/" + name, Body=body)
        log("Scripts de déploiement envoyés dans s3://%s/bootstrap/" % self.bucket)

    # ---------------------------------------------------------------- secrets
    def secrets_(self):
        sm = self.client("secretsmanager")
        db = {"username": self.cfg["db_username"], "password": gen_password(), "dbname": self.cfg["db_name"],
              "host": "pending", "port": 5432}
        app = {"JWT_SECRET": secrets.token_hex(32)}
        for suffix, value in (("db", db), ("app", app)):
            try:
                sm.create_secret(Name="%s/%s" % (self.p, suffix), SecretString=json.dumps(value),
                                 Tags=[{"Key": "Project", "Value": self.p}])
            except ClientError as exc:
                if code(exc) != "ResourceExistsException":
                    raise
                log("Secret %s/%s déjà présent : conservé" % (self.p, suffix))
        self.set("secrets", True)

    # -------------------------------------------------------------------- IAM
    def iam(self):
        iam = self.client("iam")
        role = "%s-ec2-role" % self.p
        profile = "%s-ec2-profile" % self.p
        trust = json.dumps({"Version": "2012-10-17", "Statement": [{
            "Effect": "Allow", "Principal": {"Service": "ec2.amazonaws.com"}, "Action": "sts:AssumeRole"}]})
        try:
            iam.create_role(RoleName=role, AssumeRolePolicyDocument=trust, Tags=[{"Key": "Project", "Value": self.p}])
        except ClientError as exc:
            if code(exc) != "EntityAlreadyExists":
                raise
        for arn in ("arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore", "arn:aws:iam::aws:policy/CloudWatchAgentServerPolicy"):
            iam.attach_role_policy(RoleName=role, PolicyArn=arn)
        acct, reg = self.account, self.region
        policy = {"Version": "2012-10-17", "Statement": [
            {"Effect": "Allow", "Action": "ecr:GetAuthorizationToken", "Resource": "*"},
            {"Effect": "Allow", "Action": ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:BatchCheckLayerAvailability"],
             "Resource": "arn:aws:ecr:%s:%s:repository/%s-*" % (reg, acct, self.p)},
            {"Effect": "Allow", "Action": "secretsmanager:GetSecretValue",
             "Resource": "arn:aws:secretsmanager:%s:%s:secret:%s/*" % (reg, acct, self.p)},
            {"Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject"], "Resource": "arn:aws:s3:::%s/*" % self.bucket},
            {"Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::%s" % self.bucket},
            {"Effect": "Allow", "Action": "ssm:GetParameter", "Resource": "arn:aws:ssm:%s:%s:parameter/%s/*" % (reg, acct, self.p)},
            {"Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents", "logs:CreateLogGroup"], "Resource": "*"}]}
        iam.put_role_policy(RoleName=role, PolicyName="%s-app" % self.p, PolicyDocument=json.dumps(policy))
        try:
            iam.create_instance_profile(InstanceProfileName=profile)
            iam.add_role_to_instance_profile(InstanceProfileName=profile, RoleName=role)
            log("Propagation IAM (10 s)")
            sleep(10)
        except ClientError as exc:
            if code(exc) != "EntityAlreadyExists":
                raise
        self.set("iam", {"role": role, "profile": profile})

    # -------------------------------------------------------------------- RDS
    def rds(self):
        rds = self.client("rds")
        ident = "%s-db" % self.p
        if "rds" not in self.state:
            sg_name = "%s-db-subnets" % self.p
            try:
                rds.create_db_subnet_group(DBSubnetGroupName=sg_name, DBSubnetGroupDescription="CloudOps DB subnets",
                                           SubnetIds=self.state["subnets"]["db"], Tags=[{"Key": "Project", "Value": self.p}])
            except ClientError as exc:
                if code(exc) != "DBSubnetGroupAlreadyExists":
                    raise
            secret = json.loads(self.client("secretsmanager").get_secret_value(SecretId="%s/db" % self.p)["SecretString"])
            try:
                rds.create_db_instance(
                    DBInstanceIdentifier=ident, Engine="postgres", EngineVersion=str(self.cfg["db_engine_version"]),
                    DBInstanceClass=self.cfg["db_instance_class"], AllocatedStorage=int(self.cfg["db_storage_gb"]), StorageType="gp3",
                    DBName=secret["dbname"], MasterUsername=secret["username"], MasterUserPassword=secret["password"],
                    VpcSecurityGroupIds=[self.state["sg"]["rds"]], DBSubnetGroupName=sg_name,
                    MultiAZ=bool(self.cfg["db_multi_az"]), PubliclyAccessible=False, StorageEncrypted=True,
                    BackupRetentionPeriod=int(self.cfg["db_backup_days"]), CopyTagsToSnapshot=True, DeletionProtection=False,
                    Tags=[{"Key": "Project", "Value": self.p}])
            except ClientError as exc:
                if code(exc) != "DBInstanceAlreadyExists":
                    raise
            self.set("rds", ident)
        log("Attente de RDS (10 à 15 minutes)")
        rds.get_waiter("db_instance_available").wait(DBInstanceIdentifier=ident, WaiterConfig={"Delay": 30, "MaxAttempts": 80})
        info = rds.describe_db_instances(DBInstanceIdentifier=ident)["DBInstances"][0]
        endpoint = info["Endpoint"]["Address"]
        sm = self.client("secretsmanager")
        secret = json.loads(sm.get_secret_value(SecretId="%s/db" % self.p)["SecretString"])
        secret["host"] = endpoint
        secret["port"] = info["Endpoint"]["Port"]
        sm.put_secret_value(SecretId="%s/db" % self.p, SecretString=json.dumps(secret))
        self.set("rds_endpoint", endpoint)
        log("RDS prête : %s" % endpoint)

    # --------------------------------------------------------- logs et alertes
    def logs_and_sns(self):
        logs = self.client("logs")
        try:
            logs.create_log_group(logGroupName=self.log_group, tags={"Project": self.p})
        except ClientError as exc:
            if code(exc) != "ResourceAlreadyExistsException":
                raise
        logs.put_retention_policy(logGroupName=self.log_group, retentionInDays=int(self.cfg["log_retention_days"]))
        sns = self.client("sns")
        topic = sns.create_topic(Name="%s-alerts" % self.p, Tags=[{"Key": "Project", "Value": self.p}])["TopicArn"]
        self.set("sns_topic", topic)
        if self.cfg["alert_email"]:
            sns.subscribe(TopicArn=topic, Protocol="email", Endpoint=self.cfg["alert_email"])
            log("E-mail de confirmation SNS envoyé à %s : cliquez sur le lien pour activer les alertes" % self.cfg["alert_email"])

    # -------------------------------------------------------------------- ALB
    def load_balancer(self):
        elb = self.client("elbv2")
        if "alb_arn" not in self.state:
            lb = elb.create_load_balancer(Name="%s-alb" % self.p, Subnets=self.state["subnets"]["public"],
                                          SecurityGroups=[self.state["sg"]["alb"]], Scheme="internet-facing", Type="application",
                                          IpAddressType="ipv4", Tags=self.tags("alb"))["LoadBalancers"][0]
            self.state["alb_dns"] = lb["DNSName"]
            self.state["alb_zone"] = lb["CanonicalHostedZoneId"]
            self.set("alb_arn", lb["LoadBalancerArn"])
        tgs = self.state.get("tgs", {})
        for key, port, path in (("frontend", 3000, "/healthz"), ("backend", 3001, "/api/health")):
            if key in tgs:
                continue
            tg = elb.create_target_group(Name="%s-%s" % (self.p, key[:2] + "-tg"), Protocol="HTTP", Port=port, VpcId=self.state["vpc_id"],
                                         HealthCheckProtocol="HTTP", HealthCheckPath=path, HealthCheckIntervalSeconds=15,
                                         HealthyThresholdCount=2, UnhealthyThresholdCount=3, Matcher={"HttpCode": "200"},
                                         TargetType="instance", Tags=self.tags(key + "-tg"))["TargetGroups"][0]["TargetGroupArn"]
            elb.modify_target_group_attributes(TargetGroupArn=tg, Attributes=[{"Key": "deregistration_delay.timeout_seconds", "Value": "30"}])
            tgs[key] = tg
            self.set("tgs", tgs)

        https = bool(self.cfg["domain_name"] and self.cfg["hosted_zone_id"])
        cert = None
        if https:
            cert = self._certificate()
        if "listeners" not in self.state:
            listeners = {}
            fwd_front = [{"Type": "forward", "TargetGroupArn": tgs["frontend"]}]
            api_rule = [{"Field": "path-pattern", "Values": ["/api/*"]}]
            if https:
                main = elb.create_listener(LoadBalancerArn=self.state["alb_arn"], Protocol="HTTPS", Port=443,
                                           SslPolicy="ELBSecurityPolicy-TLS13-1-2-2021-06", Certificates=[{"CertificateArn": cert}],
                                           DefaultActions=fwd_front)["Listeners"][0]["ListenerArn"]
                redirect = elb.create_listener(LoadBalancerArn=self.state["alb_arn"], Protocol="HTTP", Port=80, DefaultActions=[{
                    "Type": "redirect", "RedirectConfig": {"Protocol": "HTTPS", "Port": "443", "StatusCode": "HTTP_301"}}])["Listeners"][0]["ListenerArn"]
                listeners["redirect"] = redirect
            else:
                main = elb.create_listener(LoadBalancerArn=self.state["alb_arn"], Protocol="HTTP", Port=80,
                                           DefaultActions=fwd_front)["Listeners"][0]["ListenerArn"]
            elb.create_rule(ListenerArn=main, Priority=10, Conditions=api_rule,
                            Actions=[{"Type": "forward", "TargetGroupArn": tgs["backend"]}])
            listeners["main"] = main
            self.set("listeners", listeners)
        if https:
            self.optional("alias Route 53", self._alias_record)
        url = ("https://" + self.cfg["domain_name"]) if https else ("http://" + self.state["alb_dns"])
        self.set("public_url", url)
        self.client("ssm").put_parameter(Name="/%s/public_url" % self.p, Value=url, Type="String", Overwrite=True)
        log("URL publique : %s" % url)

    def _certificate(self):
        if "cert_arn" in self.state:
            return self.state["cert_arn"]
        acm = self.client("acm")
        r53 = self.client("route53")
        arn = acm.request_certificate(DomainName=self.cfg["domain_name"], ValidationMethod="DNS",
                                      Tags=[{"Key": "Project", "Value": self.p}])["CertificateArn"]
        self.set("cert_arn", arn)
        record = None
        for _ in range(30):
            opts = acm.describe_certificate(CertificateArn=arn)["Certificate"]["DomainValidationOptions"][0]
            record = opts.get("ResourceRecord")
            if record:
                break
            sleep(5)
        if not record:
            raise SystemExit("ACM n'a pas fourni l'enregistrement de validation DNS")
        r53.change_resource_record_sets(HostedZoneId=self.cfg["hosted_zone_id"], ChangeBatch={"Changes": [{
            "Action": "UPSERT", "ResourceRecordSet": {"Name": record["Name"], "Type": record["Type"], "TTL": 300,
                                                       "ResourceRecords": [{"Value": record["Value"]}]}}]})
        log("Attente de la validation du certificat ACM")
        acm.get_waiter("certificate_validated").wait(CertificateArn=arn, WaiterConfig={"Delay": 15, "MaxAttempts": 40})
        return arn

    def _alias_record(self):
        self.client("route53").change_resource_record_sets(HostedZoneId=self.cfg["hosted_zone_id"], ChangeBatch={"Changes": [{
            "Action": "UPSERT", "ResourceRecordSet": {"Name": self.cfg["domain_name"], "Type": "A", "AliasTarget": {
                "HostedZoneId": self.state["alb_zone"], "DNSName": self.state["alb_dns"], "EvaluateTargetHealth": True}}}]})
        self.set("alias_record", True)

    # --------------------------------------------- modèle de lancement et ASG
    def user_data(self):
        text = (TEMPLATES / "user-data.sh").read_text(encoding="utf-8")
        for key, value in (("PROJECT", self.p), ("REGION", self.region), ("BUCKET", self.bucket),
                           ("COMPOSE_VERSION", self.cfg["compose_version"])):
            text = text.replace("@@%s@@" % key, value)
        return base64.b64encode(text.encode()).decode()

    def compute(self):
        ec2 = self.client("ec2")
        asg = self.client("autoscaling")
        arch = "arm64" if self.graviton else "x86_64"
        ami = self.client("ssm").get_parameter(Name="/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-" + arch)["Parameter"]["Value"]
        data = {
            "ImageId": ami, "InstanceType": self.cfg["instance_type"],
            "IamInstanceProfile": {"Name": self.state["iam"]["profile"]},
            "SecurityGroupIds": [self.state["sg"]["ec2"]], "UserData": self.user_data(),
            "MetadataOptions": {"HttpTokens": "required", "HttpPutResponseHopLimit": 2, "HttpEndpoint": "enabled"},
            "BlockDeviceMappings": [{"DeviceName": "/dev/xvda",
                                 "Ebs": {"VolumeSize": 20, "VolumeType": "gp3", "Encrypted": True, "DeleteOnTermination": True}}],
            "TagSpecifications": [{"ResourceType": "instance", "Tags": self.tags("app")}],
        }
        lt_name = "%s-lt" % self.p
        try:
            ec2.create_launch_template(LaunchTemplateName=lt_name, LaunchTemplateData=data)
        except ClientError as exc:
            if code(exc) != "InvalidLaunchTemplateName.AlreadyExistsException":
                raise
            ver = ec2.create_launch_template_version(LaunchTemplateName=lt_name, LaunchTemplateData=data)["LaunchTemplateVersion"]["VersionNumber"]
            ec2.modify_launch_template(LaunchTemplateName=lt_name, DefaultVersion=str(ver))
        self.set("launch_template", lt_name)

        asg_name = "%s-asg" % self.p
        subnets = ",".join(self.state["subnets"]["app"])
        common = dict(MinSize=int(self.cfg["asg_min"]), MaxSize=int(self.cfg["asg_max"]), DesiredCapacity=int(self.cfg["asg_desired"]),
                      VPCZoneIdentifier=subnets, HealthCheckGracePeriod=300,
                      LaunchTemplate={"LaunchTemplateName": lt_name, "Version": "$Default"})
        existing = asg.describe_auto_scaling_groups(AutoScalingGroupNames=[asg_name])["AutoScalingGroups"]
        if existing:
            asg.update_auto_scaling_group(AutoScalingGroupName=asg_name, **common)
        else:
            # HealthCheckType EC2 tant qu'aucune release n'existe : sinon l'ASG remplacerait l'instance en boucle.
            asg.create_auto_scaling_group(AutoScalingGroupName=asg_name, HealthCheckType="EC2",
                                          TargetGroupARNs=list(self.state["tgs"].values()),
                                          Tags=[{"Key": "Name", "Value": "%s-app" % self.p, "PropagateAtLaunch": True},
                                                {"Key": "Project", "Value": self.p, "PropagateAtLaunch": True}], **common)
        if int(self.cfg["asg_max"]) > int(self.cfg["asg_min"]):
            asg.put_scaling_policy(AutoScalingGroupName=asg_name, PolicyName="%s-cpu60" % self.p, PolicyType="TargetTrackingScaling",
                                   TargetTrackingConfiguration={"PredefinedMetricSpecification": {"PredefinedMetricType": "ASGAverageCPUUtilization"},
                                                                "TargetValue": 60.0})
        self.set("asg", asg_name)
        log("Auto Scaling Group %s créé" % asg_name)

    # ----------------------------------------------------------------- alarmes
    def alarms(self):
        cw = self.client("cloudwatch")
        topic = [self.state["sns_topic"]]
        lb = self.state["alb_arn"].split("loadbalancer/")[1]
        tg_front = self.state["tgs"]["frontend"].split(":")[-1]
        tg_back = self.state["tgs"]["backend"].split(":")[-1]
        asg = self.state["asg"]

        def alarm(name, ns, metric, dims, stat, threshold, op, period=300, periods=2, treat="notBreaching"):
            cw.put_metric_alarm(AlarmName="%s-%s" % (self.p, name), Namespace=ns, MetricName=metric,
                                Dimensions=[{"Name": k, "Value": v} for k, v in dims], Statistic=stat, Period=period,
                                EvaluationPeriods=periods, Threshold=threshold, ComparisonOperator=op,
                                TreatMissingData=treat, AlarmActions=topic, OKActions=topic)

        alarm("backend-unhealthy", "AWS/ApplicationELB", "UnHealthyHostCount", [("TargetGroup", tg_back), ("LoadBalancer", lb)],
              "Maximum", 1, "GreaterThanOrEqualToThreshold", period=60)
        alarm("frontend-unhealthy", "AWS/ApplicationELB", "UnHealthyHostCount", [("TargetGroup", tg_front), ("LoadBalancer", lb)],
              "Maximum", 1, "GreaterThanOrEqualToThreshold", period=60)
        alarm("alb-5xx", "AWS/ApplicationELB", "HTTPCode_ELB_5XX_Count", [("LoadBalancer", lb)], "Sum", 10, "GreaterThanThreshold")
        alarm("ec2-cpu", "AWS/EC2", "CPUUtilization", [("AutoScalingGroupName", asg)], "Average", 80, "GreaterThanThreshold")
        alarm("ec2-memory", "CloudOps", "mem_used_percent", [("AutoScalingGroupName", asg)], "Average", 85, "GreaterThanThreshold")
        alarm("rds-cpu", "AWS/RDS", "CPUUtilization", [("DBInstanceIdentifier", self.state["rds"])], "Average", 80, "GreaterThanThreshold")
        alarm("rds-storage", "AWS/RDS", "FreeStorageSpace", [("DBInstanceIdentifier", self.state["rds"])], "Minimum",
              2 * 1024 ** 3, "LessThanThreshold")
        self.set("alarms", True)

    # ------------------------------------------------------------- options
    def cloudtrail(self):
        if not self.cfg["enable_cloudtrail"]:
            return
        s3 = self.client("s3")
        b = self.bucket
        policy = {"Version": "2012-10-17", "Statement": [
            {"Sid": "CTAcl", "Effect": "Allow", "Principal": {"Service": "cloudtrail.amazonaws.com"}, "Action": "s3:GetBucketAcl",
             "Resource": "arn:aws:s3:::%s" % b},
            {"Sid": "CTWrite", "Effect": "Allow", "Principal": {"Service": "cloudtrail.amazonaws.com"}, "Action": "s3:PutObject",
             "Resource": "arn:aws:s3:::%s/cloudtrail/AWSLogs/%s/*" % (b, self.account),
             "Condition": {"StringEquals": {"s3:x-amz-acl": "bucket-owner-full-control"}}}]}
        s3.put_bucket_policy(Bucket=b, Policy=json.dumps(policy))
        ct = self.client("cloudtrail")
        name = "%s-trail" % self.p
        ct.create_trail(Name=name, S3BucketName=b, S3KeyPrefix="cloudtrail", IsMultiRegionTrail=False)
        ct.start_logging(Name=name)
        self.set("trail", name)

    def budget(self):
        amount = float(self.cfg["budget_usd"] or 0)
        if not amount or not self.cfg["alert_email"]:
            return
        self.client("budgets", "us-east-1").create_budget(AccountId=self.account, Budget={
            "BudgetName": "%s-monthly" % self.p, "BudgetLimit": {"Amount": "%.2f" % amount, "Unit": "USD"},
            "TimeUnit": "MONTHLY", "BudgetType": "COST"}, NotificationsWithSubscribers=[{
                "Notification": {"NotificationType": "ACTUAL", "ComparisonOperator": "GREATER_THAN", "Threshold": 80,
                                 "ThresholdType": "PERCENTAGE"},
                "Subscribers": [{"SubscriptionType": "EMAIL", "Address": self.cfg["alert_email"]}]}])
        self.set("budget", "%s-monthly" % self.p)

    # ------------------------------------------------------------------ deploy
    def deploy(self):
        self.plan()
        self.preflight()
        self.network()
        self.security_groups()
        self.ecr()
        self.s3()
        self.secrets_()
        self.iam()
        self.upload_bootstrap()
        self.rds()
        self.logs_and_sns()
        self.load_balancer()
        self.compute()
        self.alarms()
        self.optional("CloudTrail", self.cloudtrail)
        self.optional("Budget", self.budget)
        self.outputs()
        log("Infrastructure prête. Étape suivante : python deploy.py release")

    # ----------------------------------------------------------------- release
    def registry(self):
        return "%s.dkr.ecr.%s.amazonaws.com" % (self.account, self.region)

    def default_tag(self):
        tag = datetime.now(timezone.utc).strftime("v%Y%m%d-%H%M%S")
        try:
            sha = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=str(ROOT), text=True, capture_output=True, check=True).stdout.strip()
            if sha:
                tag += "-" + sha
        except Exception:  # noqa: BLE001 - git est facultatif
            pass
        return tag

    def release(self, tag=None):
        if "asg" not in self.state:
            raise SystemExit("Infrastructure absente : lancez d'abord « python deploy.py deploy »")
        tag = tag or self.default_tag()
        reg = self.registry()
        token = self.client("ecr").get_authorization_token()["authorizationData"][0]["authorizationToken"]
        password = base64.b64decode(token).decode().split(":", 1)[1]
        run(["docker", "login", "--username", "AWS", "--password-stdin", reg], input_text=password)
        be = "%s/%s-backend:%s" % (reg, self.p, tag)
        fe = "%s/%s-frontend:%s" % (reg, self.p, tag)
        run(["docker", "build", "--platform", self.docker_platform, "-t", be, str(ROOT / "backend")])
        run(["docker", "build", "--platform", self.docker_platform, "--build-arg", "NEXT_PUBLIC_API_URL=/api", "-t", fe, str(ROOT / "frontend")])
        run(["docker", "push", be])
        run(["docker", "push", fe])
        self.deploy_tag(tag)

    def deploy_tag(self, tag):
        self.client("ssm").put_parameter(Name="/%s/release" % self.p, Value=tag, Type="String", Overwrite=True)
        log("Release %s déclarée dans SSM" % tag)
        ids = self.instances(wait=True)
        wait = ("for i in $(seq 1 90); do [ -f /opt/cloudops/.bootstrap-done ] && break; sleep 10; done; "
                "[ -f /opt/cloudops/.bootstrap-done ] || { echo 'amorçage de l instance non terminé'; exit 1; }; ")
        # Déploiement progressif (rolling) : une instance à la fois, les autres continuent de servir via l'ALB.
        for iid in ids:
            log("Déploiement sur %s (%d/%d)" % (iid, ids.index(iid) + 1, len(ids)))
            self.remote([iid], wait + "/opt/cloudops/deploy.sh %s" % shlex.quote(tag), timeout=1500)
        self.client("autoscaling").update_auto_scaling_group(AutoScalingGroupName=self.state["asg"], HealthCheckType="ELB")
        self.set("release", tag)
        self.health_probe()

    def rollback(self):
        hist = self.client("ssm").get_parameter_history(Name="/%s/release" % self.p)["Parameters"]
        hist.sort(key=lambda h: h["LastModifiedDate"])
        values = [h["Value"] for h in hist]
        if len(values) < 2:
            raise SystemExit("Aucune release précédente")
        log("Retour à la release %s" % values[-2])
        self.deploy_tag(values[-2])

    def instances(self, wait=False, timeout=900):
        asg = self.client("autoscaling")
        ssm = self.client("ssm")
        deadline = time.time() + timeout
        while True:
            groups = asg.describe_auto_scaling_groups(AutoScalingGroupNames=[self.state["asg"]])["AutoScalingGroups"]
            ids = [i["InstanceId"] for g in groups for i in g["Instances"] if i["LifecycleState"] == "InService"]
            if ids:
                info = ssm.describe_instance_information(Filters=[{"Key": "InstanceIds", "Values": ids}])["InstanceInformationList"]
                online = [i["InstanceId"] for i in info if i.get("PingStatus") == "Online"]
                if online or not wait:
                    return online or ids
            if not wait or time.time() > deadline:
                raise SystemExit("Aucune instance prête (Session Manager) : vérifiez l'ASG et le NAT/IGW")
            log("Attente d'une instance EC2 en service et joignable par Systems Manager")
            sleep(15)

    def remote(self, ids, command, timeout=600):
        ssm = self.client("ssm")
        cid = ssm.send_command(InstanceIds=ids, DocumentName="AWS-RunShellScript", Parameters={"commands": [command]},
                               TimeoutSeconds=max(timeout, 30), Comment="cloudops deploy.py")["Command"]["CommandId"]
        results = {}
        deadline = time.time() + timeout + 60
        for iid in ids:
            while True:
                try:
                    inv = ssm.get_command_invocation(CommandId=cid, InstanceId=iid)
                except ClientError as exc:
                    if code(exc) != "InvocationDoesNotExist":
                        raise
                    inv = {"Status": "Pending"}
                if inv["Status"] in ("Success", "Failed", "Cancelled", "TimedOut"):
                    break
                if time.time() > deadline:
                    inv = {"Status": "TimedOut", "StandardOutputContent": "", "StandardErrorContent": ""}
                    break
                sleep(5)
            results[iid] = inv["Status"]
            out = (inv.get("StandardOutputContent") or "")[-1500:]
            err = (inv.get("StandardErrorContent") or "")[-800:]
            log("[%s] %s\n%s%s" % (iid, inv["Status"], out, ("\n" + err) if err else ""))
        if any(s != "Success" for s in results.values()):
            raise SystemExit("La commande distante a échoué : %s" % results)
        return results

    def health_probe(self):
        url = self.state.get("public_url", "") + "/api/health"
        for _ in range(12):
            try:
                with urllib.request.urlopen(url, timeout=10) as resp:
                    if resp.status == 200:
                        log("Application en ligne : %s" % self.state["public_url"])
                        return
            except Exception:  # noqa: BLE001
                sleep(10)
        log("!! L'URL ne répond pas encore (l'ALB peut mettre 1 à 2 minutes) : essayez « python deploy.py status »")

    # ---------------------------------------------------------- opérations
    def seed(self):
        log("Attention : crée des comptes de démonstration connus (admin@cloudops.io ...). À éviter en production.")
        self.remote(self.instances()[:1], "docker exec cloudops-api node prisma/seed.js", timeout=300)

    def create_admin(self, email, password, first="Admin", last="CloudOps"):
        if len(password) < 8:
            raise SystemExit("Mot de passe : 8 caractères minimum")
        cmd = "docker exec -e ADMIN_EMAIL=%s -e ADMIN_PASSWORD=%s -e ADMIN_FIRST_NAME=%s -e ADMIN_LAST_NAME=%s cloudops-api node prisma/create-admin.js" % (
            shlex.quote(email), shlex.quote(password), shlex.quote(first), shlex.quote(last))
        log("Note : la commande (donc le mot de passe) reste visible dans l'historique Systems Manager ; changez-le après la première connexion.")
        self.remote(self.instances()[:1], cmd, timeout=120)

    def backup(self):
        self.remote(self.instances()[:1], "/opt/cloudops/backup.sh", timeout=900)

    def outputs(self):
        s = self.state
        print(json.dumps({"url": s.get("public_url"), "alb_dns": s.get("alb_dns"), "rds_endpoint": s.get("rds_endpoint"),
                          "bucket": s.get("bucket"), "ecr_backend": "%s/%s-backend" % (self.registry(), self.p) if s.get("account") else None,
                          "asg": s.get("asg"), "release": s.get("release")}, indent=2))

    def status(self):
        s = self.state
        if "asg" in s:
            g = self.client("autoscaling").describe_auto_scaling_groups(AutoScalingGroupNames=[s["asg"]])["AutoScalingGroups"]
            for grp in g:
                log("ASG %s : %s instance(s) %s" % (s["asg"], len(grp["Instances"]), [(i["InstanceId"], i["LifecycleState"]) for i in grp["Instances"]]))
        if "tgs" in s:
            elb = self.client("elbv2")
            for key, arn in s["tgs"].items():
                th = elb.describe_target_health(TargetGroupArn=arn)["TargetHealthDescriptions"]
                log("Cible %s : %s" % (key, [(t["Target"]["Id"], t["TargetHealth"]["State"]) for t in th] or "aucune"))
        if "rds" in s:
            info = self.client("rds").describe_db_instances(DBInstanceIdentifier=s["rds"])["DBInstances"][0]
            log("RDS %s : %s" % (s["rds"], info["DBInstanceStatus"]))
        log("Release : %s | URL : %s" % (s.get("release"), s.get("public_url")))

    # ----------------------------------------------------------------- destroy
    def _try(self, label, fn, retries=1, wait=0):
        for attempt in range(retries):
            try:
                fn()
                return True
            except Exception as exc:  # noqa: BLE001
                last = exc
                if attempt + 1 < retries:
                    sleep(wait)
        log("   (ignoré) %s : %s" % (label, last))
        return False

    def destroy(self):
        s = self.state
        ec2, elb, asg = self.client("ec2"), self.client("elbv2"), self.client("autoscaling")
        log("Suppression de toutes les ressources du projet %s" % self.p)
        if s.get("alias_record"):
            self._try("alias Route 53", lambda: self.client("route53").change_resource_record_sets(
                HostedZoneId=self.cfg["hosted_zone_id"], ChangeBatch={"Changes": [{"Action": "DELETE", "ResourceRecordSet": {
                    "Name": self.cfg["domain_name"], "Type": "A", "AliasTarget": {
                        "HostedZoneId": s["alb_zone"], "DNSName": s["alb_dns"], "EvaluateTargetHealth": True}}}]}))
        if s.get("asg"):
            self._try("ASG", lambda: asg.delete_auto_scaling_group(AutoScalingGroupName=s["asg"], ForceDelete=True))
            for _ in range(60):
                if not asg.describe_auto_scaling_groups(AutoScalingGroupNames=[s["asg"]])["AutoScalingGroups"]:
                    break
                sleep(10)
        if s.get("launch_template"):
            self._try("launch template", lambda: ec2.delete_launch_template(LaunchTemplateName=s["launch_template"]))
        for arn in (s.get("listeners") or {}).values():
            self._try("listener", lambda arn=arn: elb.delete_listener(ListenerArn=arn))
        if s.get("alb_arn"):
            self._try("ALB", lambda: elb.delete_load_balancer(LoadBalancerArn=s["alb_arn"]))
            self._try("attente ALB", lambda: elb.get_waiter("load_balancers_deleted").wait(LoadBalancerArns=[s["alb_arn"]]))
        for arn in (s.get("tgs") or {}).values():
            self._try("target group", lambda arn=arn: elb.delete_target_group(TargetGroupArn=arn), retries=6, wait=10)
        if s.get("cert_arn"):
            self._try("certificat ACM", lambda: self.client("acm").delete_certificate(CertificateArn=s["cert_arn"]), retries=6, wait=10)
        if s.get("rds"):
            rds = self.client("rds")
            self._try("RDS", lambda: rds.delete_db_instance(DBInstanceIdentifier=s["rds"], SkipFinalSnapshot=True, DeleteAutomatedBackups=True))
            log("Attente de la suppression de RDS (5 à 10 minutes)")
            self._try("attente RDS", lambda: rds.get_waiter("db_instance_deleted").wait(
                DBInstanceIdentifier=s["rds"], WaiterConfig={"Delay": 30, "MaxAttempts": 60}))
            self._try("subnet group", lambda: rds.delete_db_subnet_group(DBSubnetGroupName="%s-db-subnets" % self.p), retries=6, wait=10)
        for suffix in ("db", "app"):
            self._try("secret " + suffix, lambda suffix=suffix: self.client("secretsmanager").delete_secret(
                SecretId="%s/%s" % (self.p, suffix), ForceDeleteWithoutRecovery=True))
        if s.get("iam"):
            iam = self.client("iam")
            r, pr = s["iam"]["role"], s["iam"]["profile"]
            self._try("profil IAM", lambda: iam.remove_role_from_instance_profile(InstanceProfileName=pr, RoleName=r))
            self._try("profil IAM", lambda: iam.delete_instance_profile(InstanceProfileName=pr))
            for arn in ("arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore", "arn:aws:iam::aws:policy/CloudWatchAgentServerPolicy"):
                self._try("politique", lambda arn=arn: iam.detach_role_policy(RoleName=r, PolicyArn=arn))
            self._try("politique inline", lambda: iam.delete_role_policy(RoleName=r, PolicyName="%s-app" % self.p))
            self._try("rôle IAM", lambda: iam.delete_role(RoleName=r))
        for name in ("backend", "frontend"):
            self._try("ECR " + name, lambda name=name: self.client("ecr").delete_repository(repositoryName="%s-%s" % (self.p, name), force=True))
        if s.get("trail"):
            self._try("CloudTrail", lambda: self.client("cloudtrail").delete_trail(Name=s["trail"]))
        if s.get("bucket"):
            self._try("S3", self._empty_and_delete_bucket)
        if s.get("alarms"):
            names = ["%s-%s" % (self.p, n) for n in ("backend-unhealthy", "frontend-unhealthy", "alb-5xx", "ec2-cpu", "ec2-memory", "rds-cpu", "rds-storage")]
            self._try("alarmes", lambda: self.client("cloudwatch").delete_alarms(AlarmNames=names))
        self._try("log group", lambda: self.client("logs").delete_log_group(logGroupName=self.log_group))
        if s.get("sns_topic"):
            self._try("SNS", lambda: self.client("sns").delete_topic(TopicArn=s["sns_topic"]))
        for name in ("release", "public_url"):
            self._try("paramètre SSM", lambda name=name: self.client("ssm").delete_parameter(Name="/%s/%s" % (self.p, name)))
        if s.get("budget"):
            self._try("budget", lambda: self.client("budgets", "us-east-1").delete_budget(AccountId=self.account, BudgetName=s["budget"]))
        for nat in s.get("nat_ids") or []:
            self._try("NAT", lambda nat=nat: ec2.delete_nat_gateway(NatGatewayId=nat))
        if s.get("nat_ids"):
            self._try("attente NAT", lambda: ec2.get_waiter("nat_gateway_deleted").wait(NatGatewayIds=list(s["nat_ids"])))
        for alloc in s.get("eip_allocs") or []:
            self._try("Elastic IP", lambda alloc=alloc: ec2.release_address(AllocationId=alloc), retries=6, wait=10)
        for key in ("rt_public_assoc", "rt_private_assoc"):
            for assoc in s.get(key) or []:
                self._try("association RT", lambda assoc=assoc: ec2.disassociate_route_table(AssociationId=assoc))
        for rt in [s.get("rt_public")] + list(s.get("rt_privates") or []):
            if rt:
                self._try("table de routage", lambda rt=rt: ec2.delete_route_table(RouteTableId=rt), retries=3, wait=5)
        for key in ("rds", "ec2", "alb"):
            gid = (s.get("sg") or {}).get(key)
            if gid:
                self._try("security group " + key, lambda gid=gid: ec2.delete_security_group(GroupId=gid), retries=12, wait=15)
        for sid in [x for ids in (s.get("subnets") or {}).values() for x in ids]:
            self._try("subnet", lambda sid=sid: ec2.delete_subnet(SubnetId=sid), retries=6, wait=10)
        if s.get("igw_id") and s.get("vpc_id"):
            self._try("IGW détaché", lambda: ec2.detach_internet_gateway(InternetGatewayId=s["igw_id"], VpcId=s["vpc_id"]))
            self._try("IGW", lambda: ec2.delete_internet_gateway(InternetGatewayId=s["igw_id"]))
        if s.get("vpc_id"):
            self._try("VPC", lambda: ec2.delete_vpc(VpcId=s["vpc_id"]), retries=6, wait=10)
        self.state = {}
        if self.state_path.exists():
            self.state_path.unlink()
        log("Terminé. Vérifiez dans la console AWS (EC2, RDS, VPC, ELB) qu'il ne reste rien : une NAT Gateway ou un ALB oublié est facturé.")

    def _empty_and_delete_bucket(self):
        s3 = self.client("s3")
        b = self.state["bucket"]
        while True:
            page = s3.list_object_versions(Bucket=b)
            objs = [{"Key": v["Key"], "VersionId": v["VersionId"]} for v in page.get("Versions", []) + page.get("DeleteMarkers", [])]
            if not objs:
                break
            s3.delete_objects(Bucket=b, Delete={"Objects": objs})
        s3.delete_bucket(Bucket=b)


def build_parser():
    ap = argparse.ArgumentParser(description="CloudOps Manager - déploiement AWS (boto3)")
    ap.add_argument("--config", default=str(HERE / "config.json"))
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("plan", "deploy", "seed", "backup", "status", "outputs", "rollback"):
        sub.add_parser(name)
    r = sub.add_parser("release")
    r.add_argument("--tag")
    d = sub.add_parser("deploy-tag")
    d.add_argument("tag")
    a = sub.add_parser("create-admin")
    a.add_argument("--email", required=True)
    a.add_argument("--password")
    x = sub.add_parser("destroy")
    x.add_argument("--yes", action="store_true")
    return ap


def main(argv=None, session=None):
    args = build_parser().parse_args(argv)
    if boto3 is None and session is None and args.cmd != "plan":
        raise SystemExit("boto3 absent : créez un environnement virtuel puis « pip install -r requirements.txt »")
    dep = Deployer(args.config, session=session)
    cmd = args.cmd
    if cmd == "plan":
        dep.plan()
    elif cmd == "deploy":
        dep.deploy()
    elif cmd == "release":
        dep.release(args.tag)
    elif cmd == "deploy-tag":
        dep.deploy_tag(args.tag)
    elif cmd == "rollback":
        dep.rollback()
    elif cmd == "seed":
        dep.seed()
    elif cmd == "create-admin":
        dep.create_admin(args.email, args.password or getpass.getpass("Mot de passe du compte ADMIN : "))
    elif cmd == "backup":
        dep.backup()
    elif cmd == "status":
        dep.status()
    elif cmd == "outputs":
        dep.outputs()
    elif cmd == "destroy":
        if not args.yes and input("Supprimer TOUT le projet %s sur AWS ? Tapez le nom du projet : " % dep.p).strip() != dep.p:
            raise SystemExit("Annulé")
        dep.destroy()


if __name__ == "__main__":
    main()
