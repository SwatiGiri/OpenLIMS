import { resolve } from "node:path";
import {
  App,
  Stack,
  CfnOutput,
  Duration,
  RemovalPolicy,
  Tags,
  aws_ec2 as ec2,
  aws_ecs as ecs,
  aws_ecr_assets as assets,
  aws_elasticloadbalancingv2 as elb,
  aws_cloudfront as cf,
  aws_certificatemanager as acm,
  aws_route53 as route53,
  aws_route53_targets as targets,
  aws_cloudfront_origins as origins,
  aws_s3 as s3,
  aws_s3_deployment as deploy,
  aws_logs as logs,
  aws_rds as rds,
  aws_secretsmanager as sm,
  aws_cloudwatch as cw,
} from "aws-cdk-lib";

export function staging(
  app: App,
  prefixList: string,
  email: string,
  routerSecret?: string,
  domain?: { zoneId: string; certificateArn: string },
) {
  const base = new Stack(app, "OpenLimsStaging");
  const web = new Stack(app, "OpenLimsRelease");
  for (const stack of [base, web])
    Tags.of(stack).add("Application", "OpenLIMS-staging");
  const vpc = new ec2.Vpc(base, "Vpc", {
    maxAzs: 2,
    natGateways: 1,
    subnetConfiguration: [
      { name: "Public", subnetType: ec2.SubnetType.PUBLIC },
      { name: "App", subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      { name: "Data", subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
    ],
  });
  const cluster = new ecs.Cluster(base, "Cluster", {
    vpc,
    clusterName: "openlims-staging",
  });
  const tasks = new ec2.SecurityGroup(base, "Tasks", { vpc });
  const db = new rds.DatabaseInstance(base, "Postgres", {
    engine: rds.DatabaseInstanceEngine.postgres({
      version: rds.PostgresEngineVersion.VER_18,
    }),
    instanceType: new ec2.InstanceType("t4g.micro"),
    databaseName: "openlims",
    credentials: rds.Credentials.fromGeneratedSecret("openlims_owner"),
    vpc,
    vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
    publiclyAccessible: false,
    storageEncrypted: true,
    allocatedStorage: 20,
    backupRetention: Duration.days(1),
    deletionProtection: true,
    removalPolicy: RemovalPolicy.SNAPSHOT,
    multiAz: false,
  });
  db.connections.allowDefaultPortFrom(tasks);
  const secret = (id: string) =>
    new sm.Secret(base, id, {
      generateSecretString: { passwordLength: 36, excludePunctuation: true },
    });
  const password = secret("AppPassword");
  const admin = secret("InitialAdmin");
  const bucket = new s3.Bucket(base, "Site", {
    blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    enforceSSL: true,
    encryption: s3.BucketEncryption.S3_MANAGED,
  });
  const alb = new elb.ApplicationLoadBalancer(base, "InternalAlb", {
    vpc,
    internetFacing: false,
    vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
  });
  alb.connections.allowFrom(ec2.Peer.prefixList(prefixList), ec2.Port.tcp(80));
  alb.connections.allowTo(tasks, ec2.Port.tcp(8000));
  const listener = alb.addListener("Http", { port: 80, open: false });
  const target = new elb.ApplicationTargetGroup(base, "ApiTargets", {
    vpc,
    port: 8000,
    protocol: elb.ApplicationProtocol.HTTP,
    targetType: elb.TargetType.IP,
    healthCheck: { path: "/api/health" },
    deregistrationDelay: Duration.seconds(30),
  });
  listener.addTargetGroups("Forward", { targetGroups: [target] });
  const hostname = "staging.openlims.dev";
  const distribution = new cf.Distribution(base, "CloudFront", {
    ...(domain && {
      domainNames: [hostname],
      certificate: acm.Certificate.fromCertificateArn(
        base, "StagingCertificate", domain.certificateArn,
      ),
      minimumProtocolVersion: cf.SecurityPolicyProtocol.TLS_V1_2_2021,
    }),
    defaultRootObject: "index.html",
    defaultBehavior: {
      origin: origins.S3BucketOrigin.withOriginAccessControl(bucket),
      viewerProtocolPolicy: cf.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
    },
    additionalBehaviors: {
      "api/*": {
        origin: origins.VpcOrigin.withApplicationLoadBalancer(alb, {
          protocolPolicy: cf.OriginProtocolPolicy.HTTP_ONLY,
          readTimeout: Duration.seconds(45),
        }),
        viewerProtocolPolicy: cf.ViewerProtocolPolicy.HTTPS_ONLY,
        allowedMethods: cf.AllowedMethods.ALLOW_ALL,
        cachePolicy: cf.CachePolicy.CACHING_DISABLED,
        originRequestPolicy:
          cf.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
      },
    },
  });
  const cloudFrontUrl = "https://" + distribution.distributionDomainName;
  const url = domain ? "https://" + hostname : cloudFrontUrl;
  if (domain) {
    const zone = route53.HostedZone.fromHostedZoneAttributes(base, "DomainZone", {
      zoneName: "openlims.dev",
      hostedZoneId: domain.zoneId,
    });
    const record = {
      zone,
      recordName: "staging",
      target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution)),
    };
    new route53.ARecord(base, "StagingIPv4", record);
    new route53.AaaaRecord(base, "StagingIPv6", record);
  }
  const logGroup = new logs.LogGroup(base, "Logs", {
    retention: logs.RetentionDays.TWO_WEEKS,
  });
  new cw.Alarm(base, "Unhealthy", {
    metric: target.metrics.unhealthyHostCount({ period: Duration.minutes(1) }),
    threshold: 1,
    evaluationPeriods: 3,
    comparisonOperator:
      cw.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
  });
  const image = () =>
    ecs.ContainerImage.fromAsset(resolve(import.meta.dirname, "../backend"), {
      platform: assets.Platform.LINUX_AMD64,
      exclude: [".venv", "**/__pycache__", ".ruff_cache", "tests", ".env*"],
    });
  const database = {
    DB_HOST: db.dbInstanceEndpointAddress,
    DB_NAME: "openlims",
    OPENLIMS_DEMO_MODE: "0",
  };
  const migration = new ecs.FargateTaskDefinition(base, "Migration", {
    family: "openlims-staging-migration",
    cpu: 512,
    memoryLimitMiB: 1024,
  });
  migration.addContainer("Migrate", {
    image: image(),
    logging: ecs.LogDrivers.awsLogs({ logGroup, streamPrefix: "migration" }),
    command: [
      "sh",
      "-ec",
      "alembic upgrade head && python -m app.initialize_staging && python -m app.seed",
    ],
    environment: { ...database, DB_USER: "openlims_owner", ADMIN_EMAIL: email },
    secrets: {
      DB_PASSWORD: ecs.Secret.fromSecretsManager(db.secret!, "password"),
      APP_PASSWORD: ecs.Secret.fromSecretsManager(password),
      ADMIN_PASSWORD: ecs.Secret.fromSecretsManager(admin),
    },
  });
  const subnets = vpc.privateSubnets.map((s) => s.subnetId);
  for (const [key, value] of Object.entries({
    ClusterName: cluster.clusterName,
    MigrationTask: migration.taskDefinitionArn,
    Subnets: subnets.join(","),
    SecurityGroup: tasks.securityGroupId,
    Url: url,
    AdminSecret: admin.secretArn,
    LogGroup: logGroup.logGroupName,
  }))
    new CfnOutput(base, key, { value });
  const api = new ecs.FargateTaskDefinition(web, "Api", {
    cpu: 512,
    memoryLimitMiB: 1024,
  });
  const secrets: Record<string, ecs.Secret> = {
    DB_PASSWORD: ecs.Secret.fromSecretsManager(password),
  };
  if (routerSecret)
    secrets.OPENROUTER_API_KEY = ecs.Secret.fromSecretsManager(
      sm.Secret.fromSecretCompleteArn(web, "Router", routerSecret),
    );
  api.addContainer("Api", {
    image: image(),
    portMappings: [{ containerPort: 8000 }],
    logging: ecs.LogDrivers.awsLogs({ logGroup, streamPrefix: "api" }),
    environment: {
      ...database,
      DB_USER: "openlims_app",
      OPENLIMS_ORIGIN: cloudFrontUrl,
      ...(domain && { OPENLIMS_CUSTOM_ORIGIN: url }),
    },
    secrets,
  });
  const service = new ecs.CfnService(web, "Service", {
    cluster: cluster.clusterArn,
    launchType: "FARGATE",
    desiredCount: 1,
    taskDefinition: api.taskDefinitionArn,
    deploymentConfiguration: {
      deploymentCircuitBreaker: { enable: true, rollback: true },
    },
    healthCheckGracePeriodSeconds: 60,
    networkConfiguration: {
      awsvpcConfiguration: {
        assignPublicIp: "DISABLED",
        subnets,
        securityGroups: [tasks.securityGroupId],
      },
    },
    loadBalancers: [
      {
        containerName: "Api",
        containerPort: 8000,
        targetGroupArn: target.targetGroupArn,
      },
    ],
  });
  const site = new deploy.BucketDeployment(web, "Publish", {
    sources: [
      deploy.Source.asset(resolve(import.meta.dirname, "../frontend/dist")),
    ],
    destinationBucket: bucket,
    distribution,
    distributionPaths: ["/*"],
    prune: false,
  });
  site.node.addDependency(service);
  return { base, web };
}
