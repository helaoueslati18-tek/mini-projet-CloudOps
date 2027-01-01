"""Test hors ligne de deploy.py avec une fausse session AWS.

Vérifie l'enchaînement des étapes (deploy, release, rollback, seed, destroy), pas la forme exacte des
paramètres acceptés par les vraies API AWS : seul un essai réel sur un compte AWS le prouve.
Lancement : python -m unittest discover -s deploy/aws/tests -v
"""
import base64
import json
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import deploy  # noqa: E402


class Auto(str):
    """Valeur « permissive » : s'indexe et se lit comme un dict/une liste imbriqués."""

    def __getitem__(self, key):
        return Auto("%s.%s" % (str(self), key))

    def get(self, key, default=None):
        return Auto("%s.%s" % (str(self), key))

    def __iter__(self):
        return iter(())


class Waiter:
    def __init__(self, log, name):
        self.log, self.name = log, name

    def wait(self, **kwargs):
        self.log.append(("waiter", self.name, kwargs))


class FakeClient:
    def __init__(self, service, calls, world):
        self.service, self.calls, self.world = service, calls, world

    def get_waiter(self, name):
        return Waiter(self.calls, self.service + "." + name)

    def __getattr__(self, method):
        def call(**kwargs):
            self.calls.append((self.service, method, kwargs))
            canned = self.world.get((self.service, method))
            if callable(canned):
                return canned(kwargs)
            return canned if canned is not None else Auto("%s.%s" % (self.service, method))
        return call


class FakeSession:
    def __init__(self):
        self.calls = []
        arn_lb = "arn:aws:elasticloadbalancing:eu-west-3:123456789012:loadbalancer/app/cloudops-alb/abc"
        self.world = {
            ("sts", "get_caller_identity"): {"Account": "123456789012", "Arn": "arn:aws:iam::123456789012:user/test"},
            ("ec2", "describe_availability_zones"): {"AvailabilityZones": [{"ZoneName": "eu-west-3b"}, {"ZoneName": "eu-west-3a"}, {"ZoneName": "eu-west-3c"}]},
            ("ec2", "create_vpc"): {"Vpc": {"VpcId": "vpc-1"}},
            ("ec2", "create_internet_gateway"): {"InternetGateway": {"InternetGatewayId": "igw-1"}},
            ("ec2", "create_subnet"): lambda kw: {"Subnet": {"SubnetId": "subnet-" + kw["CidrBlock"]}},
            ("ec2", "create_route_table"): {"RouteTable": {"RouteTableId": "rtb-1"}},
            ("ec2", "associate_route_table"): {"AssociationId": "rtbassoc-1"},
            ("ec2", "allocate_address"): {"AllocationId": "eipalloc-1"},
            ("ec2", "create_nat_gateway"): {"NatGateway": {"NatGatewayId": "nat-1"}},
            ("ec2", "create_security_group"): lambda kw: {"GroupId": "sg-" + kw["GroupName"]},
            ("ssm", "get_parameter"): {"Parameter": {"Value": "ami-123"}},
            ("ssm", "describe_instance_information"): {"InstanceInformationList": [{"InstanceId": "i-1", "PingStatus": "Online"}]},
            ("ssm", "send_command"): {"Command": {"CommandId": "cmd-1"}},
            ("ssm", "get_command_invocation"): {"Status": "Success", "StandardOutputContent": "ok", "StandardErrorContent": ""},
            ("ssm", "get_parameter_history"): {"Parameters": [
                {"Value": "v1", "LastModifiedDate": datetime(2026, 1, 1)}, {"Value": "v2", "LastModifiedDate": datetime(2026, 1, 2)}]},
            ("secretsmanager", "get_secret_value"): {"SecretString": json.dumps(
                {"username": "cloudops", "password": "pw", "dbname": "cloudops", "host": "pending", "port": 5432})},
            ("rds", "describe_db_instances"): {"DBInstances": [{"DBInstanceStatus": "available", "Endpoint": {"Address": "db.example.rds.amazonaws.com", "Port": 5432}}]},
            ("elbv2", "create_load_balancer"): {"LoadBalancers": [{"LoadBalancerArn": arn_lb, "DNSName": "alb.example.com", "CanonicalHostedZoneId": "ZALB"}]},
            ("elbv2", "create_target_group"): lambda kw: {"TargetGroups": [{"TargetGroupArn": "arn:aws:elasticloadbalancing:eu-west-3:1:targetgroup/%s/x" % kw["Name"]}]},
            ("elbv2", "create_listener"): lambda kw: {"Listeners": [{"ListenerArn": "arn:listener-%s" % kw["Port"]}]},
            ("elbv2", "describe_target_health"): {"TargetHealthDescriptions": []},
            ("ecr", "get_authorization_token"): {"authorizationData": [{"authorizationToken": base64.b64encode(b"AWS:tok").decode()}]},
            ("sns", "create_topic"): {"TopicArn": "arn:aws:sns:eu-west-3:1:cloudops-alerts"},
            ("autoscaling", "describe_auto_scaling_groups"): self._asg,
            ("s3", "list_object_versions"): self._versions,
        }
        self.asg_created = False
        self.versions_calls = 0

    def _versions(self, kwargs):
        self.versions_calls += 1
        if self.versions_calls == 1:  # un objet à supprimer, puis le bucket est vide
            return {"Versions": [{"Key": "backups/x.dump", "VersionId": "null"}], "DeleteMarkers": []}
        return {"Versions": [], "DeleteMarkers": []}

    def _asg(self, kwargs):
        if not self.asg_created:
            return {"AutoScalingGroups": []}
        return {"AutoScalingGroups": [{"Instances": [{"InstanceId": "i-1", "LifecycleState": "InService"}]}]}

    def client(self, service, region_name=None):
        session = self

        class Wrapper(FakeClient):
            def __getattr__(self, method):
                if service == "autoscaling" and method == "create_auto_scaling_group":
                    session.asg_created = True
                return super().__getattr__(method)
        return Wrapper(service, self.calls, self.world)

    def names(self, service=None):
        return [(s, m) for s, m, *_ in [c for c in self.calls if c[0] != "waiter"] if service in (None, s)]

    def find(self, service, method):
        return [c[2] for c in self.calls if c[0] == service and c[1] == method]


class OfflineFlowTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.cfg = Path(self.tmp.name) / "config.json"
        self.cfg.write_text(json.dumps({"project": "cloudops", "region": "eu-west-3", "alert_email": "a@b.c", "enable_cloudtrail": True, "budget_usd": 50}))
        self.session = FakeSession()
        self.cmds = []
        patches = [mock.patch.object(deploy, "sleep", lambda s: None),
                   mock.patch.object(deploy, "run", lambda cmd, input_text=None, check=True: self.cmds.append((cmd, input_text))),
                   mock.patch.object(deploy.Deployer, "health_probe", lambda self: None)]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(self.tmp.cleanup)

    def go(self, *argv):
        deploy.main(["--config", str(self.cfg)] + list(argv), session=self.session)

    def test_plan_without_session(self):
        deploy.main(["--config", str(self.cfg), "plan"])

    def test_full_lifecycle(self):
        self.go("deploy")
        names = self.session.names()
        for expected in [("ec2", "create_vpc"), ("ec2", "create_nat_gateway"), ("ecr", "create_repository"), ("s3", "create_bucket"),
                         ("secretsmanager", "create_secret"), ("iam", "create_role"), ("rds", "create_db_instance"),
                         ("elbv2", "create_load_balancer"), ("elbv2", "create_rule"), ("ec2", "create_launch_template"),
                         ("autoscaling", "create_auto_scaling_group"), ("cloudwatch", "put_metric_alarm"),
                         ("cloudtrail", "create_trail"), ("budgets", "create_budget"), ("sns", "subscribe")]:
            self.assertIn(expected, names)
        order = [n for n in names if n[1] in ("create_vpc", "create_db_instance", "create_load_balancer", "create_auto_scaling_group")]
        self.assertEqual([m for _, m in order], ["create_vpc", "create_db_instance", "create_load_balancer", "create_auto_scaling_group"])
        # deux zones, 6 sous-réseaux, trois security groups chaînés
        self.assertEqual(len(self.session.find("ec2", "create_subnet")), 6)
        sgs = self.session.find("ec2", "authorize_security_group_ingress")
        self.assertEqual(len(sgs), 3)
        self.assertTrue(all("UserIdGroupPairs" in p for sg in sgs[1:] for p in sg["IpPermissions"]))
        # l'ASG démarre en contrôle EC2 et le secret reçoit l'adresse RDS
        self.assertEqual(self.session.find("autoscaling", "create_auto_scaling_group")[0]["HealthCheckType"], "EC2")
        self.assertIn(".bootstrap-done", base64.b64decode(self.session.find("ec2", "create_launch_template")[0]["LaunchTemplateData"]["UserData"]).decode())
        self.assertIn("db.example.rds.amazonaws.com", self.session.find("secretsmanager", "put_secret_value")[0]["SecretString"])
        # user-data : base64, aucun marqueur restant
        lt = self.session.find("ec2", "create_launch_template")[0]["LaunchTemplateData"]
        text = base64.b64decode(lt["UserData"]).decode()
        self.assertNotIn("@@", text)
        self.assertIn('BUCKET="cloudops-123456789012-eu-west-3"', text)
        self.assertEqual(lt["MetadataOptions"]["HttpPutResponseHopLimit"], 2)
        state = json.loads((Path(self.tmp.name) / "state.json").read_text())
        self.assertEqual(state["public_url"], "http://alb.example.com")

        # release : build amd64, push, SSM, bascule en contrôle ELB
        self.go("release", "--tag", "v1")
        flat = [" ".join(c) for c, _ in self.cmds]
        self.assertTrue(any("docker build --platform linux/amd64" in c and "cloudops-backend:v1" in c for c in flat))
        self.assertTrue(any("NEXT_PUBLIC_API_URL=/api" in c and "cloudops-frontend:v1" in c for c in flat))
        self.assertEqual([c for c in flat if c.startswith("docker push")].__len__(), 2)
        self.assertEqual(self.cmds[0][1], "tok")
        sent = self.session.find("ssm", "send_command")[-1]
        self.assertTrue(sent["Parameters"]["commands"][0].endswith("/opt/cloudops/deploy.sh v1"))
        self.assertIn(".bootstrap-done", sent["Parameters"]["commands"][0])
        self.assertEqual(self.session.find("autoscaling", "update_auto_scaling_group")[-1]["HealthCheckType"], "ELB")

        self.go("rollback")
        self.assertTrue(self.session.find("ssm", "send_command")[-1]["Parameters"]["commands"][0].endswith("deploy.sh v1"))
        self.go("seed")
        self.go("backup")
        self.go("create-admin", "--email", "a@b.c", "--password", "Secret123!")
        cmd = self.session.find("ssm", "send_command")[-1]["Parameters"]["commands"][0]
        self.assertIn("create-admin.js", cmd)
        self.go("status")
        self.go("outputs")

        # destruction : état supprimé, VPC supprimé en dernier
        self.go("destroy", "--yes")
        self.assertFalse((Path(self.tmp.name) / "state.json").exists())
        self.assertEqual(self.session.names()[-1], ("ec2", "delete_vpc"))
        self.assertIn(("s3", "delete_objects"), self.session.names())
        self.assertIn(("s3", "delete_bucket"), self.session.names())
        self.assertIn(("rds", "delete_db_instance"), self.session.names())

    def test_resume_is_idempotent(self):
        self.go("deploy")
        before = len(self.session.find("ec2", "create_vpc"))
        self.go("deploy")
        self.assertEqual(len(self.session.find("ec2", "create_vpc")), before)

    def test_high_availability_defaults(self):
        self.go("deploy")
        self.assertEqual(len(self.session.find("ec2", "create_nat_gateway")), 2)          # un NAT par zone
        self.assertEqual(len(self.session.find("ec2", "create_route_table")), 3)          # 1 publique + 2 privées
        asg = self.session.find("autoscaling", "create_auto_scaling_group")[0]
        self.assertEqual((asg["MinSize"], asg["MaxSize"]), (2, 4))
        self.assertEqual(len(asg["VPCZoneIdentifier"].split(",")), 2)                     # 2 zones
        self.assertEqual(self.session.find("autoscaling", "put_scaling_policy")[0]["PolicyType"], "TargetTrackingScaling")
        self.assertTrue(self.session.find("rds", "create_db_instance")[0]["MultiAZ"])

    def test_no_nat_mode(self):
        self.cfg.write_text(json.dumps({"use_nat_gateway": False}))
        self.go("deploy")
        self.assertEqual(self.session.find("ec2", "create_nat_gateway"), [])

    def test_graviton_platform(self):
        self.cfg.write_text(json.dumps({"instance_type": "t4g.small"}))
        self.go("deploy")
        self.go("release", "--tag", "v2")
        self.assertTrue(any("linux/arm64" in " ".join(c) for c, _ in self.cmds))

    def test_existing_resources_are_tolerated(self):
        err = deploy.ClientError("exists")
        err.response = {"Error": {"Code": "BucketAlreadyOwnedByYou"}}

        def boom(kwargs):
            raise err
        self.session.world[("s3", "create_bucket")] = boom
        self.go("deploy")

    def test_https_listeners(self):
        self.cfg.write_text(json.dumps({"domain_name": "app.exemple.com", "hosted_zone_id": "Z123"}))
        self.session.world[("acm", "describe_certificate")] = {"Certificate": {"DomainValidationOptions": [
            {"ResourceRecord": {"Name": "_x.app.exemple.com.", "Type": "CNAME", "Value": "_y.acm.aws."}}]}}
        self.go("deploy")
        ports = sorted(kw["Port"] for kw in self.session.find("elbv2", "create_listener"))
        self.assertEqual(ports, [80, 443])
        state = json.loads((Path(self.tmp.name) / "state.json").read_text())
        self.assertEqual(state["public_url"], "https://app.exemple.com")


if __name__ == "__main__":
    unittest.main()
