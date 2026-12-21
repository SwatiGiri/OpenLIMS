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
  aws_cloudwatch_actions as actions,
  aws_sns as sns,
} from "aws-cdk-lib";

export function environmentStacks(
  environment: "staging" | "production",
  app: App,
  prefixList: string,
  email: string,
  routerSecret?: string,
  domain?: { zoneId: string; certificateArn: string },
  paused = false,
) {
  const production = environment === "production";
  if (production && paused) throw Error("Only staging can be paused");
  if (production && !domain) throw Error("Production requires a custom domain");
  const base = new Stack(app, production ? "OpenLimsProduction" : "OpenLimsStaging", {
    terminationProtection: production,
  });
  const web = new Stack(app, production ? "OpenLimsProductionRelease" : "OpenLimsRelease");
  for (const stack of [base, web])
    Tags.of(stack).add("Application", "OpenLIMS-" + environment);
  const vpc = new ec2.Vpc(base, "Vpc", {
    ...(production && { ipAddresses: ec2.IpAddresses.cidr("10.1.0.0/16") }),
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
    clusterName: "openlims-" + environment,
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
    backupRetention: Duration.days(production ? 7 : 1),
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
  const workerPassword = secret("WebhookWorkerPassword");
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
  const label = production ? "app" : "staging";
  const hostname = label + ".openlims.dev";
  const distribution = new cf.Distribution(base, "CloudFront", {
    ...(domain && {
      domainNames: [hostname],
      certificate: acm.Certificate.fromCertificateArn(
        base, production ? "ProductionCertificate" : "StagingCertificate", domain.certificateArn,
      ),
      minimumProtocolVersion: cf.SecurityPolicyProtocol.TLS_V1_2_2021,
    }),
    enabled: !paused,
    defaultRootObject: "index.html",
    defaultBehavior: {
      origin: origins.S3BucketOrigin.withOriginAccessControl(bucket),
      functionAssociations: [{
        eventType: cf.FunctionEventType.VIEWER_REQUEST,
        function: new cf.Function(base, "WorkspaceRoutes", {
          code: cf.FunctionCode.fromInline(`function handler(event) {
            var request = event.request;
            var section = request.uri.split('/')[1];
            var pages = ['login','overview','audit-log','samples','batches','workflows','users','integrations','inventory','instrument-runs'];
            if (pages.indexOf(section) !== -1 && request.uri.indexOf('.') === -1) {
              request.uri = '/index.html';
            }
            return request;
          }`),
        }),
      }],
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
      recordName: label,
      target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution)),
    };
    new route53.ARecord(base, production ? "ProductionIPv4" : "StagingIPv4", record);
    new route53.AaaaRecord(base, production ? "ProductionIPv6" : "StagingIPv6", record);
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
    family: "openlims-" + environment + "-migration",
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
    environment: { ...database, DB_USER: "openlims_owner", ADMIN_EMAIL: email, DEPLOY_ENV: environment },
    secrets: {
      DB_PASSWORD: ecs.Secret.fromSecretsManager(db.secret!, "password"),
      APP_PASSWORD: ecs.Secret.fromSecretsManager(password),
      WEBHOOK_WORKER_PASSWORD: ecs.Secret.fromSecretsManager(workerPassword),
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
  const signingKey = new sm.Secret(base, "WebhookKey", {
    generateSecretString: { passwordLength: 64, excludePunctuation: true },
  });
  const workerSecrets = {
    DB_PASSWORD: ecs.Secret.fromSecretsManager(password),
    OPENLIMS_WEBHOOK_KEY: ecs.Secret.fromSecretsManager(signingKey),
  };
  const secrets: Record<string, ecs.Secret> = {
    ...workerSecrets,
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
      OPENLIMS_ORIGIN: production ? url : cloudFrontUrl,
      ...(domain && !production && { OPENLIMS_CUSTOM_ORIGIN: url }),
    },
    secrets,
  });
  const service = new ecs.CfnService(web, "Service", {
    cluster: cluster.clusterArn,
    launchType: "FARGATE",
    desiredCount: paused ? 0 : 1,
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
  const worker = new ecs.FargateTaskDefinition(web, "WebhookWorker", {
    cpu: 256, memoryLimitMiB: 512,
  });
  worker.addContainer("Deliver", {
    image: image(),
    environment: { ...database, DB_USER: "openlims_delivery" },
    secrets: { ...workerSecrets, DB_PASSWORD: ecs.Secret.fromSecretsManager(workerPassword) },
    healthCheck: {
      command: ["CMD", "python", "-c", "from pathlib import Path; import time,sys; sys.exit(time.time()-Path('/tmp/openlims-worker-ready').stat().st_mtime > 60)"],
      interval: Duration.seconds(20),
      timeout: Duration.seconds(5),
      startPeriod: Duration.seconds(30),
      retries: 3,
    },
    command: ["python", "-m", "app.integrations.worker"],
    logging: ecs.LogDrivers.awsLogs({ logGroup, streamPrefix: "webhooks" }),
  });
  new ecs.CfnService(web, "WebhookService", {
    cluster: cluster.clusterArn,
    launchType: "FARGATE",
    desiredCount: paused ? 0 : 1,
    taskDefinition: worker.taskDefinitionArn,
    deploymentConfiguration: service.deploymentConfiguration,
    networkConfiguration: service.networkConfiguration,
  });
  const inbound = new ecs.FargateTaskDefinition(web, "InboundWorker", {
    cpu: 256, memoryLimitMiB: 512,
  });
  inbound.addContainer("Reconcile", {
    image: image(),
    environment: { ...database, DB_USER: "openlims_app" },
    secrets: { DB_PASSWORD: ecs.Secret.fromSecretsManager(password) },
    command: ["python", "-m", "app.integrations.inbound.worker"],
    logging: ecs.LogDrivers.awsLogs({ logGroup, streamPrefix: "inbound" }),
  });
  new ecs.CfnService(web, "InboundService", {
    cluster: cluster.clusterArn,
    launchType: "FARGATE",
    desiredCount: paused ? 0 : 1,
    taskDefinition: inbound.taskDefinitionArn,
    deploymentConfiguration: service.deploymentConfiguration,
    networkConfiguration: service.networkConfiguration,
  });
  const failures = new logs.MetricFilter(base, "WebhookErrors", {
    logGroup,
    filterPattern: logs.FilterPattern.anyTerm("webhook_dead_letter", "webhook_worker_error", "inbound_worker_error"),
    metricNamespace: "OpenLIMS/" + environment,
    metricName: "WebhookErrors",
    metricValue: "1",
  });
  const alerts = new sns.Topic(base, "WebhookAlerts", { enforceSSL: true });
  new CfnOutput(base, "WebhookAlertTopic", { value: alerts.topicArn });
  const webhookAlarm = new cw.Alarm(base, "WebhookFailures", {
    metric: failures.metric({ statistic: "Sum", period: Duration.minutes(5) }),
    threshold: 1, evaluationPeriods: 1,
    treatMissingData: cw.TreatMissingData.NOT_BREACHING,
  });
  webhookAlarm.addAlarmAction(new actions.SnsAction(alerts));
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
