# OpenLIMS on AWS

## Deploy from GitHub

1. Open [Deploy OpenLIMS](https://github.com/SwatiGiri/OpenLIMS/actions/workflows/deploy.yml) and choose **Run workflow**.
2. Select **main** and choose **staging** or **production**. The default is staging.
3. Check the target and select **Run workflow**. Follow the verification and release jobs, then open the environment URL.

| Target | URL | Infrastructure | API and site | Database backups |
| --- | --- | --- | --- | --- |
| staging | https://staging.openlims.dev | OpenLimsStaging | OpenLimsRelease | 1 day |
| production | https://app.openlims.dev | OpenLimsProduction | OpenLimsProductionRelease | 7 days |

Pushes and pull requests only run checks. A manual release verifies the selected revision again, then uses the matching GitHub environment. Deployments are serialized across environments because both publish to one immutable CDK image registry. Wait for the previous run to finish before dispatching another. To promote a tested build, check that main still points to the staging run's commit before running production. Each run builds from source.

Each environment has its own VPC, NAT gateway, internal load balancer, CloudFront distribution, private S3 bucket, Fargate service, secrets and encrypted single-AZ PostgreSQL database. Both run in the same Ohio account and share a Route 53 zone, CDK bootstrap and IAM administration. Each environment incurs charges even when idle. A single API task and single-AZ database limit availability. The database has deletion protection. Production also has stack termination protection on its infrastructure stack.

CloudFront serves the Vite build and forwards uncached API requests through a VPC origin to the internal ALB over HTTP. The production API accepts browser writes from https://app.openlims.dev. Staging also accepts its original CloudFront origin. Demo mode is disabled. Use synthetic data in staging.

## Pause staging

Run the deployment workflow on main with staging selected and **pause_staging** checked. This disables the staging CloudFront distribution, scales both staging ECS services to zero, and skips migrations. It preserves RDS, backups, the network and DNS. These resources can still incur costs. Run a normal staging deployment to restore service and apply migrations. Production rejects pause mode.

## First sign-in

In the target infrastructure stack, open **Outputs → AdminSecret**. Retrieve that secret's value in AWS Secrets Manager and use the email configured for that environment. Each environment generates a separate password. The migration task creates an administrator only when none exists. Rerunning it leaves existing passwords unchanged. The seed step installs the sample intake workflow without demo accounts or samples.

## Operator setup

Install Node 24 with npm, AWS CLI v2, Docker with linux/amd64 support, jq and curl. Authenticate with short-lived operator credentials. Verify the account and region. Bootstrap CDK once per account and region.

```bash
export AWS_REGION=us-east-2
export AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
cd infra
npm ci
npx cdk bootstrap "aws://$AWS_ACCOUNT_ID/$AWS_REGION" --app 'node --import tsx github.ts'
npx cdk deploy OpenLimsGitHub --app 'node --import tsx github.ts' --output cdk.out/github
```

If another stack already manages GitHub's IAM OIDC provider, set GITHUB_PROVIDER_ARN before the initial setup. The trust policy in github.ts uses this repository's immutable GitHub subject, the environment, main branch and deployment workflow. Adapt it for forks. Restrict each GitHub environment to the main branch only. Both roles can assume the same CDK deployment roles with administrative CloudFormation privileges. Restrict write access to main and review changes to workflow and deployment code. Separate accounts are needed for independent administrative boundaries.

For each hostname request a DNS-validated public ACM certificate in us-east-1 and create the validation CNAME in the existing openlims.dev zone. Keep the record for renewal. The CloudFront console's **Add domain → Create new certificate** flow can also provision it. Wait for issuance. CDK manages the distribution alias and A and AAAA records.

Configure each GitHub environment under **Settings → Environments**.

| Setting | Value |
| --- | --- |
| Variable AWS_REGION | us-east-2 |
| Secret DEPLOY_ROLE_ARN | StagingRoleArn or ProductionRoleArn output of OpenLimsGitHub |
| Secret AWS_ACCOUNT_ID | Target account number |
| Secret ADMIN_EMAIL | Initial administrator email |
| Secret ZONE_ID | Public zone ID without the /hostedzone/ prefix |
| Secret CERTIFICATE_ARN | Issued us-east-1 certificate covering this target |
| Optional secret OPENROUTER_SECRET_ARN | ARN of a same-region Secrets Manager secret containing the raw API key |

No long-lived AWS keys are required. For a workstation release, export the same settings except DEPLOY_ROLE_ARN, set DEPLOY_ENV to staging or production, authenticate with AWS_PROFILE, build frontend/dist with npm ci and npm run build in frontend, then run infra/deploy.sh. Avoid concurrent releases from workstations and Actions.

## Verification and recovery

Run npm run check and npm test in infra after building the frontend. The deploy script publishes the container image, updates infrastructure, runs Alembic and the initializer, and requires a successful migration before updating the service and publishing the site. It checks the public API and homepage. Deploying both stacks directly skips this migration gate.

For failures, check CloudFormation events and the migration task's stopped reason and logs in the LogGroup output. The ECS circuit breaker can roll back a service update but database migrations persist. Keep schema changes compatible with the previous API and review backup restoration before destructive changes. CloudWatch records unhealthy targets without sending notifications. Secret rotation requires updating dependent tasks and coordinating PostgreSQL credentials.

Before teardown, preserve backups and remove the release stack first. Review termination and database deletion protection before deleting infrastructure. Retained snapshots, site assets, logs, secrets and bootstrap resources may keep incurring charges.

## Public homepage

The standalone `OpenLimsHomepage` stack owns only the apex website and its supporting resources. It creates a private bucket, a CloudFront distribution, and apex A and AAAA aliases after publication. The existing hosted zone and DNS-validated ACM certificate for `openlims.dev` in us-east-1 are inputs. Keep the certificate validation CNAME for renewal. The application and staging release stacks are separate.

Use authenticated operator credentials for the bootstrapped region. Set `ZONE_ID` to the public openlims.dev zone ID and `HOMEPAGE_CERTIFICATE_ARN` to the apex certificate ARN. From the repository root run

```sh
(cd frontend && npm ci && npm run build:site)
cd infra
npm ci
npm run check
npm run cdk -- diff OpenLimsHomepage --app 'node --import tsx site.ts'
npm run cdk -- deploy OpenLimsHomepage --app 'node --import tsx site.ts'
```

Check the gallery at https://openlims.dev and confirm that Open app leads to https://app.openlims.dev. The public site has no API origin or application database access.
