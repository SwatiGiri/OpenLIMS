// One-time setup by the AWS operator. The workflow never deploys this stack.
import { App, Stack, CfnOutput, aws_iam as iam } from "aws-cdk-lib";
const stack = new Stack(new App(), "OpenLimsGitHub");
const issuer = "token.actions.githubusercontent.com";
const provider = process.env.GITHUB_PROVIDER_ARN ||
  new iam.CfnOIDCProvider(stack, "GitHub", {
    url: "https://" + issuer,
    clientIdList: ["sts.amazonaws.com"],
  }).ref;
const arn = (service: string, resource: string) =>
  stack.formatArn({ service, resource, region: service === "iam" ? "" : stack.region });

for (const environment of ["staging", "production"]) {
  const name = environment === "production" ? "Production" : "Staging";
  const role = new iam.Role(stack, name + "Deploy", {
    assumedBy: new iam.WebIdentityPrincipal(provider, {
      StringEquals: {
        [issuer + ":aud"]: "sts.amazonaws.com",
        [issuer + ":sub"]:
          "repo:SwatiGiri@35044589/OpenLIMS@1490474130:environment:" + environment,
        [issuer + ":ref"]: "refs/heads/main",
        [issuer + ":job_workflow_ref"]:
          "SwatiGiri/OpenLIMS/.github/workflows/deploy.yml@refs/heads/main",
      },
    }),
  });
  function grant(
    actions: string[],
    resources: string[],
    conditions?: Record<string, Record<string, string>>,
  ) {
    role.addToPolicy(new iam.PolicyStatement({ actions, resources, conditions }));
  }
  // Both workflows share the same account's administrative CDK bootstrap.
  grant(["sts:AssumeRole"], ["deploy", "file-publishing", "image-publishing", "lookup"].map(
    kind => arn("iam", ["role/cdk-hnb659fds", kind, "role", stack.account, stack.region].join("-")),
  ));
  grant(["ec2:DescribeManagedPrefixLists"], ["*"]);
  const cluster = "openlims-" + environment;
  grant(["ecs:RunTask"], [arn("ecs", "task-definition/" + cluster + "-migration:*")],
    { ArnEquals: { "ecs:cluster": arn("ecs", "cluster/" + cluster) } });
  grant(["ecs:DescribeTasks"], [arn("ecs", "task/" + cluster + "/*")]);
  grant(["iam:PassRole"], [arn("iam", "role/OpenLims" + name + "-Migration*")], {
    StringEquals: { "iam:PassedToService": "ecs-tasks.amazonaws.com" },
  });
  new CfnOutput(stack, name + "RoleArn", { value: role.roleArn });
}
