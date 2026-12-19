#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${AWS_ACCOUNT_ID:?Set the staging account ID}" "${AWS_REGION:?Set AWS_REGION}" "${ADMIN_EMAIL:?Set ADMIN_EMAIL}"
export AWS_DEFAULT_REGION="$AWS_REGION"
[[ "$(aws sts get-caller-identity --query Account --output text)" == "$AWS_ACCOUNT_ID" ]] || { echo "Wrong AWS account" >&2; exit 1; }
export CLOUDFRONT_PREFIX_LIST
CLOUDFRONT_PREFIX_LIST=$(aws ec2 describe-managed-prefix-lists --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing --query 'PrefixLists[0].PrefixListId' --output text)
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
cdk=("./node_modules/.bin/cdk")
"${cdk[@]}" synth --quiet
"${cdk[@]}" --app cdk.out diff --method template
approval=broadening
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then approval=never; fi
"${cdk[@]}" --app cdk.out deploy OpenLimsStaging --require-approval "$approval" --outputs-file "$out/base.json"
output() { jq -er --arg key "$1" '.OpenLimsStaging[$key]' "$out/base.json"; }
cluster=$(output ClusterName)
task=$(aws ecs run-task --cluster "$cluster" --launch-type FARGATE --task-definition "$(output MigrationTask)" \
  --network-configuration "awsvpcConfiguration={subnets=[$(output Subnets)],securityGroups=[$(output SecurityGroup)],assignPublicIp=DISABLED}" \
  | jq -er 'if (.failures|length)>0 then error(.failures|tostring) else .tasks[0].taskArn end')
echo "Waiting for $task. Migration logs in $(output LogGroup)"
aws ecs wait tasks-stopped --cluster "$cluster" --tasks "$task"
aws ecs describe-tasks --cluster "$cluster" --tasks "$task" | jq -e '.tasks[0].containers[] | select(.name=="Migrate") | .exitCode == 0' >/dev/null
"${cdk[@]}" --app cdk.out deploy OpenLimsRelease --exclusively --require-approval "$approval"
url=$(output Url)
curl --retry 6 --retry-all-errors -fsS "$url/api/health" | jq -e '.status=="ok"'
curl --retry 6 --retry-all-errors -fsS "$url/" | grep -q 'id="root"'
echo "Staging is ready at $url"
