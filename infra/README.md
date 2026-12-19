# OpenLIMS AWS staging

Use a dedicated staging account and synthetic data. This deployment creates billable resources including a NAT gateway, an internal ALB, one Fargate task and a single-AZ RDS instance. Stopping the task alone does not stop those charges. Choose a region supporting CloudFront VPC origins and RDS PostgreSQL 18 on db.t4g.micro.

The public endpoint uses the default CloudFront HTTPS hostname and certificate. CloudFront serves the Vite build from a private S3 bucket and routes uncached `/api/*` requests, including cookies, query strings and Origin, to the internal ALB over HTTP inside the VPC. The API uses the distribution URL for write-origin checks. Tasks have outbound access through one NAT gateway. RDS uses isolated subnets, encryption, one day of automatic backups and deletion protection. Database connections require TLS. The optional staging hostname uses the existing Route 53 zone. No production environment is provisioned.

## Optional staging domain

For an existing distribution, open **CloudFront → Domains and certificate → Add domain**, enter `staging.openlims.dev`, and choose **Create new certificate**. With the public zone in Route 53, CloudFront can request and validate the certificate automatically. This worked for the Ohio project when direct ACM requests in Virginia returned a KMS authorization error. Wait for ACM to show **Issued**, then let CDK apply the alias and DNS records instead of saving the distribution manually.

After DNS validation, set STAGING_CERTIFICATE_ARN to an issued ACM certificate for `staging.openlims.dev` in us-east-1. Set STAGING_ZONE_ID to the existing public `openlims.dev` hosted zone ID without the /hostedzone/ prefix. Supply both values on every deployment, including as GitHub Actions variables. Omitting both removes the alias and records. Keep the certificate validation CNAME for renewal. CDK manages the staging A and AAAA aliases and accepts writes from both HTTPS hostnames. The root domain remains separate.

## First deployment from a workstation

Install Node 24 with npm, AWS CLI v2, Docker with linux/amd64 support, jq and curl. Authenticate using a short-lived AWS profile with permission to bootstrap CDK and provision the stacks. Set these values for the intended account. The region below is an example.

```bash
export AWS_PROFILE=your-staging-profile
export AWS_ACCOUNT_ID=123456789012 AWS_REGION=us-east-2
export ADMIN_EMAIL=your-admin@example.org
aws sts get-caller-identity
(cd frontend && npm ci && npm run build)
cd infra
npm ci
npm run check && npm test
# Once per account and region, after checking the account above
npx cdk bootstrap "aws://$AWS_ACCOUNT_ID/$AWS_REGION" --app 'node --import tsx github.ts'
./deploy.sh
```

Use the script for releases. Deploying both stacks together bypasses the migration gate. The script verifies the account, looks up the regional CloudFront prefix list, synthesizes once and shows the diff. CDK publishes the API image to its bootstrap ECR repository. OpenLimsStaging creates the network, database, distribution and migration task definition. The script waits for that task to exit successfully before deploying OpenLimsRelease, which starts the new service revision, publishes the frontend and invalidates CloudFront. It checks the public health endpoint and homepage.

In CloudFormation, open **OpenLimsStaging → Outputs**. Open **Url** and use ADMIN_EMAIL and the password from the **AdminSecret** ARN in Secrets Manager. Restrict access to that secret. Re-running the task leaves existing admins and passwords unchanged. There are no demo accounts. The initializer adds the sample intake definition without example samples. Create a lab user in **Users**.

OpenRouter is optional. To enable assisted drafting, set OPENROUTER_SECRET_ARN to the full ARN of an existing same-region Secrets Manager secret containing the raw key, using the default Secrets Manager encryption key. Never put the key in CDK context or repository variables. Changing a secret value requires restarting tasks. Database password rotation also requires coordinating the PostgreSQL role password with its secret.

## GitHub Actions

The workflow runs verification on pull requests and pushes to main. To enable deployment, bootstrap the account as above, then from infra run the following once with operator credentials. If the account already has GitHub's IAM OIDC provider, set GITHUB_PROVIDER_ARN to its ARN first.

```bash
npx cdk deploy OpenLimsGitHub --app 'node --import tsx github.ts' --output cdk.out/github
```

The role trusts this repository's immutable GitHub subject on main. It can assume the default CDK bootstrap roles, which can have administrative deployment privileges. Protect main and workflow changes. For a fork, update github.ts using the repository's actual OIDC subject before provisioning.

Set GitHub Actions repository variables AWS_ACCOUNT_ID, AWS_REGION, STAGING_ROLE_ARN (the DeployRoleArn output), STAGING_ADMIN_EMAIL and optionally OPENROUTER_SECRET_ARN. Run **OpenLIMS staging** manually from main. Set AUTO_DEPLOY_STAGING to `true` only when every verified main push should deploy. No static AWS keys are needed. Avoid concurrent manual and automated releases.

## Verification and recovery

After the frontend build and npm install, check synthesis offline from infra with `CLOUDFRONT_PREFIX_LIST=pl-123abc ADMIN_EMAIL=staging@example.org npm run cdk -- synth --quiet`. These are test inputs only.

If migration fails, inspect the task's stopped reason and the migration stream in the LogGroup output. Correct the cause before retrying. The service circuit breaker can roll back a failed ECS deployment, but schema changes persist. Keep migrations compatible with the previous API and review database recovery before destructive changes. CloudWatch records unhealthy targets without sending notifications.

For teardown, disable automated deployment, preserve any required backups, and delete OpenLimsRelease first. Review removal of RDS deletion protection before deleting OpenLimsStaging. The database snapshot, retained S3 bucket, logs, secrets and CDK bootstrap assets may continue to incur charges. Review them separately. Remove OpenLimsGitHub when access is no longer needed.
