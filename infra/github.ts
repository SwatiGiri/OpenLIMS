// One-time setup by an AWS operator in a dedicated staging account.
import { App, Stack, CfnOutput, aws_iam as iam } from "aws-cdk-lib";
const stack = new Stack(new App(), "OpenLimsGitHub");
const issuer = "token.actions.githubusercontent.com";
const provider = process.env.GITHUB_PROVIDER_ARN
  ? iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(
      stack,
      "GitHub",
      process.env.GITHUB_PROVIDER_ARN,
    )
  : new iam.OpenIdConnectProvider(stack, "GitHub", {
      url: "https://" + issuer,
      clientIds: ["sts.amazonaws.com"],
    });
const role = new iam.Role(stack, "Deploy", {
  assumedBy: new iam.WebIdentityPrincipal(provider.openIdConnectProviderArn, {
    StringEquals: {
      [issuer + ":aud"]: "sts.amazonaws.com",
      [issuer + ":sub"]:
        "repo:SwatiGiri@35044589/OpenLIMS@1490474130:ref:refs/heads/main",
    },
  }),
});
const arn = (service: string, resource: string) =>
  stack.formatArn({
    service,
    resource,
    region: service === "iam" ? "" : stack.region,
  });
function grant(
  actions: string[],
  resources: string[],
  conditions?: Record<string, Record<string, string>>,
) {
  role.addToPolicy(new iam.PolicyStatement({ actions, resources, conditions }));
}
grant(
  ["sts:AssumeRole"],
  ["deploy", "file-publishing", "image-publishing", "lookup"].map((name) =>
    arn(
      "iam",
      "role/cdk-hnb659fds-" +
        name +
        "-role-" +
        stack.account +
        "-" +
        stack.region,
    ),
  ),
);
grant(["ec2:DescribeManagedPrefixLists"], ["*"]);
grant(
  ["ecs:RunTask"],
  [arn("ecs", "task-definition/openlims-staging-migration:*")],
  { ArnEquals: { "ecs:cluster": arn("ecs", "cluster/openlims-staging") } },
);
grant(["ecs:DescribeTasks"], [arn("ecs", "task/openlims-staging/*")]);
grant(["iam:PassRole"], [arn("iam", "role/OpenLimsStaging-Migration*")], {
  StringEquals: { "iam:PassedToService": "ecs-tasks.amazonaws.com" },
});
new CfnOutput(stack, "DeployRoleArn", { value: role.roleArn });
