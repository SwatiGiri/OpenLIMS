import test from "node:test";
import assert from "node:assert/strict";
import { App, aws_cloudfront as cf } from "aws-cdk-lib";
import { Template, Match } from "aws-cdk-lib/assertions";
import { environmentStacks } from "./environment.js";

const stacks = environmentStacks("staging", new App(), "pl-123abc", "owner@example.org");
const base = Template.fromStack(stacks.base);
const release = Template.fromStack(stacks.web);

test("private origins and database with encrypted backups", () => {
  base.hasResourceProperties("AWS::RDS::DBInstance", {
    StorageEncrypted: true,
    PubliclyAccessible: false,
    BackupRetentionPeriod: 1,
    DeletionProtection: true,
    Engine: "postgres",
  });
  base.hasResourceProperties("AWS::ElasticLoadBalancingV2::LoadBalancer", {
    Scheme: "internal",
  });
  base.resourceCountIs("AWS::CloudFront::VpcOrigin", 1);
  base.resourceCountIs("AWS::CloudFront::OriginAccessControl", 1);
  base.hasResourceProperties("AWS::EC2::SecurityGroupIngress", {
    FromPort: 80,
    SourcePrefixListId: "pl-123abc",
  });
  base.hasResourceProperties("AWS::EC2::SecurityGroupEgress", {
    FromPort: 8000,
    DestinationSecurityGroupId: Match.anyValue(),
  });
  base.hasResourceProperties("AWS::CloudFront::Distribution", {
    DistributionConfig: {
      CacheBehaviors: Match.arrayWith([
        Match.objectLike({
          PathPattern: "api/*",
          CachePolicyId: cf.CachePolicy.CACHING_DISABLED.cachePolicyId,
          OriginRequestPolicyId:
            cf.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER
              .originRequestPolicyId,
          ViewerProtocolPolicy: "https-only",
        }),
      ]),
    },
  });
});
test("migration and API share an image but use separate credentials", () => {
  const task = (t: Template) =>
    Object.values(t.findResources("AWS::ECS::TaskDefinition"))[0].Properties
      .ContainerDefinitions[0];
  const api = task(release),
    migration = task(base);
  assert.deepEqual(api.Image, migration.Image);
  assert.match(
    migration.Command.at(-1),
    /^alembic upgrade head && python -m app.initialize_staging/,
  );
  assert.doesNotMatch(migration.Command.at(-1), /--examples/);
  assert.deepEqual(
    api.Secrets.map((s: { Name: string }) => s.Name),
    ["DB_PASSWORD", "OPENLIMS_WEBHOOK_KEY"],
  );
  assert.doesNotMatch(
    JSON.stringify(release.toJSON()),
    /InitialAdmin|openlims_owner|ADMIN_PASSWORD/,
  );
  for (const container of [api, migration])
    assert.ok(
      container.Environment.some(
        (v: { Name: string; Value: string }) =>
          v.Name === "OPENLIMS_DEMO_MODE" && v.Value === "0",
      ),
    );
  release.hasResourceProperties("AWS::ECS::Service", {
    LaunchType: "FARGATE",
    NetworkConfiguration: {
      AwsvpcConfiguration: { AssignPublicIp: "DISABLED" },
    },
    DeploymentConfiguration: {
      DeploymentCircuitBreaker: { Rollback: true, Enable: true },
    },
  });
});

test("webhooks run separately with signing credentials and an error alarm", () => {
  release.resourceCountIs("AWS::ECS::Service", 3);
  release.hasResourceProperties("AWS::ECS::TaskDefinition", {
    ContainerDefinitions: Match.arrayWith([Match.objectLike({
      Command: ["python", "-m", "app.integrations.worker"],
      HealthCheck: Match.objectLike({ Retries: 3 }),
      Environment: Match.arrayWith([{Name: "DB_USER",Value:"openlims_delivery"}]),
      Secrets: Match.arrayWith([Match.objectLike({ Name: "OPENLIMS_WEBHOOK_KEY" })]),
    })]),
  });
  release.hasResourceProperties("AWS::ECS::TaskDefinition", {
    ContainerDefinitions: Match.arrayWith([Match.objectLike({
      Command: ["python", "-m", "app.integrations.inbound.worker"],
      Environment: Match.arrayWith([{Name: "DB_USER", Value: "openlims_app"}]),
    })]),
  });
  base.hasResourceProperties("AWS::CloudWatch::Alarm", { MetricName: "WebhookErrors", AlarmActions: [Match.objectLike({ Ref: Match.stringLikeRegexp("^WebhookAlerts") })] });
});

test("the optional staging hostname uses the existing zone and permits both origins", () => {
  base.resourceCountIs("AWS::Route53::RecordSet", 0);
  const certificateArn = "arn:aws:acm:us-east-1:123456789012:certificate/12345678-1234-1234-1234-123456789012";
  const custom = environmentStacks("staging", new App(), "pl-123abc", "owner@example.org", undefined, {
    zoneId: "ZEXAMPLE",
    certificateArn,
  });
  const infra = Template.fromStack(custom.base);
  infra.resourceCountIs("AWS::Route53::HostedZone", 0);
  infra.hasResourceProperties("AWS::CloudFront::Distribution", {
    DistributionConfig: {
      Aliases: ["staging.openlims.dev"],
      ViewerCertificate: { AcmCertificateArn: certificateArn },
    },
  });
  for (const Type of ["A", "AAAA"]) {
    infra.hasResourceProperties("AWS::Route53::RecordSet", {
      Type, Name: "staging.openlims.dev.", HostedZoneId: "ZEXAMPLE",
      AliasTarget: Match.anyValue(),
    });
  }
  Template.fromStack(custom.web).hasResourceProperties("AWS::ECS::TaskDefinition", {
    ContainerDefinitions: Match.arrayWith([Match.objectLike({
      Environment: Match.arrayWith([
        { Name: "OPENLIMS_ORIGIN", Value: Match.anyValue() },
        { Name: "OPENLIMS_CUSTOM_ORIGIN", Value: "https://staging.openlims.dev" },
      ]),
    })]),
  });
});

test("production isolates resources and requires its own domain", () => {
  assert.throws(() => environmentStacks("production", new App(), "pl-123abc", "owner@example.org"));
  const stacks = environmentStacks("production", new App(), "pl-123abc", "owner@example.org", undefined, {
    zoneId: "ZEXAMPLE",
    certificateArn: "arn:aws:acm:us-east-1:123456789012:certificate/12345678-1234-1234-1234-123456789012",
  });
  assert.equal(stacks.base.stackName, "OpenLimsProduction");
  assert.equal(stacks.web.stackName, "OpenLimsProductionRelease");
  const prod = Template.fromStack(stacks.base);
  prod.hasResourceProperties("AWS::RDS::DBInstance", {
    BackupRetentionPeriod: 7, DeletionProtection: true, StorageEncrypted: true, PubliclyAccessible: false,
  });
  prod.hasResourceProperties("AWS::ECS::Cluster", { ClusterName: "openlims-production" });
  prod.hasResourceProperties("AWS::ECS::TaskDefinition", { Family: "openlims-production-migration" });
  prod.hasResourceProperties("AWS::CloudFront::Distribution", {
    DistributionConfig: { Aliases: ["app.openlims.dev"] },
  });
  for (const Type of ["A", "AAAA"])
    prod.hasResourceProperties("AWS::Route53::RecordSet", { Type, Name: "app.openlims.dev." });
  const api = Template.fromStack(stacks.web);
  api.hasResourceProperties("AWS::ECS::TaskDefinition", {
    ContainerDefinitions: Match.arrayWith([Match.objectLike({
      Environment: Match.arrayWith([
        { Name: "OPENLIMS_DEMO_MODE", Value: "0" },
        { Name: "OPENLIMS_ORIGIN", Value: "https://app.openlims.dev" },
      ]),
    })]),
  });
  assert.doesNotMatch(JSON.stringify(api.toJSON()), /OpenLimsStaging|staging.openlims.dev|ADMIN_PASSWORD/);
});

test("workspace deep links load the SPA without rewriting API or asset paths", () => {
  base.hasResourceProperties("AWS::CloudFront::Distribution", {
    DistributionConfig: {
      DefaultCacheBehavior: {
        FunctionAssociations: [{ EventType: "viewer-request", FunctionARN: Match.anyValue() }],
      },
    },
  });
  const [routeFunction] = Object.values(base.findResources("AWS::CloudFront::Function"));
  const handler = new Function("event", routeFunction.Properties.FunctionCode + "\nreturn handler(event);");
  for (const uri of ["/instrument-runs", "/integrations", "/workflows/3/edit", "/batches/5/samples/7", "/login", "/inventory/reagents/12"]) {
    assert.equal(handler({ request: { uri } }).uri, "/index.html");
  }
  for (const uri of ["/api/samples", "/assets/index.js", "/samples/file.csv", "/mark.svg"]) {
    assert.equal(handler({ request: { uri } }).uri, uri);
  }
});

test("pausing staging disables ingress and tasks while preserving storage", () => {
  const paused = environmentStacks("staging", new App(), "pl-123abc", "owner@example.org", undefined, undefined, true);
  const infra = Template.fromStack(paused.base);
  infra.hasResourceProperties("AWS::CloudFront::Distribution", { DistributionConfig: { Enabled: false } });
  infra.hasResourceProperties("AWS::RDS::DBInstance", { DeletionProtection: true });
  Template.fromStack(paused.web).resourcePropertiesCountIs("AWS::ECS::Service", { DesiredCount: 0 }, 3);
  assert.throws(() => environmentStacks("production", new App(), "pl-123abc", "owner@example.org", undefined, undefined, true), /Only staging/);
});
