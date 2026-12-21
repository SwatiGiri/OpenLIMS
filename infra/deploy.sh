#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${AWS_ACCOUNT_ID:?Set the AWS account ID}" "${AWS_REGION:?Set AWS_REGION}" "${ADMIN_EMAIL:?Set ADMIN_EMAIL}"
case "${DEPLOY_ENV:?Choose staging or production}" in
  staging) base=OpenLimsStaging; release=OpenLimsRelease ;;
  production) base=OpenLimsProduction; release=OpenLimsProductionRelease ;;
  *) echo "Invalid deployment environment" >&2; exit 1 ;;
esac
: "${ZONE_ID:?Set ZONE_ID}" "${CERTIFICATE_ARN:?Set CERTIFICATE_ARN}"
[[ "$CERTIFICATE_ARN" == "arn:aws:acm:us-east-1:$AWS_ACCOUNT_ID:certificate/"* ]] || exit 1
export AWS_DEFAULT_REGION="$AWS_REGION"
[[ "$(aws sts get-caller-identity --query Account --output text)" == "$AWS_ACCOUNT_ID" ]] || { echo "Wrong AWS account" >&2; exit 1; }
export CLOUDFRONT_PREFIX_LIST
CLOUDFRONT_PREFIX_LIST=$(aws ec2 describe-managed-prefix-lists --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing --query 'PrefixLists[0].PrefixListId' --output text)
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
cdk=("./node_modules/.bin/cdk")
"${cdk[@]}" synth --quiet
if [[ "${GITHUB_ACTIONS:-}" != true ]]; then "${cdk[@]}" --app cdk.out diff --method template; fi
approval=broadening
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then approval=never; fi
"${cdk[@]}" --app cdk.out deploy "$base" --require-approval "$approval" --outputs-file "$out/base.json"
output() { jq -er --arg stack "$base" --arg key "$1" '.[$stack][$key]' "$out/base.json"; }
cluster=$(output ClusterName)
if [[ "${PAUSE_STAGING:-false}" == true ]]; then
  [[ "$DEPLOY_ENV" == staging && "$release" == OpenLimsRelease ]] || exit 1
  "${cdk[@]}" --app cdk.out deploy "$release" --exclusively --require-approval "$approval"
  echo "Staging distribution disabled and application services scaled to zero."
  exit 0
fi
task=$(aws ecs run-task --cluster "$cluster" --launch-type FARGATE --task-definition "$(output MigrationTask)" \
  --network-configuration "awsvpcConfiguration={subnets=[$(output Subnets)],securityGroups=[$(output SecurityGroup)],assignPublicIp=DISABLED}" \
  | jq -er 'if (.failures|length)>0 then error(.failures|tostring) else .tasks[0].taskArn end')
echo "Waiting for $task. Migration logs in $(output LogGroup)"
aws ecs wait tasks-stopped --cluster "$cluster" --tasks "$task"
aws ecs describe-tasks --cluster "$cluster" --tasks "$task" | jq -e '.tasks[0].containers[] | select(.name=="Migrate") | .exitCode == 0' >/dev/null
"${cdk[@]}" --app cdk.out deploy "$release" --exclusively --require-approval "$approval"
url=$(output Url)
curl --retry 6 --retry-all-errors -fsS "$url/api/health" | jq -e '.status=="ok"'
curl --retry 6 --retry-all-errors -fsS "$url/" | grep -q 'id="root"'
for route in instrument-runs inbound/v1/worklists webhooks webhooks/deliveries reports/activity reports/audit; do
  code=$(curl --retry 3 --max-time 20 -sS -o /dev/null -w '%{http_code}' "$url/api/$route")
  [[ "$code" == 401 ]] || { echo "Expected unauthenticated /api/$route to return 401, got $code" >&2; exit 1; }
done
echo "$DEPLOY_ENV is ready at $url"
