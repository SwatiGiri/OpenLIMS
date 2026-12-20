import { resolve } from "node:path";
import {
  App,
  Stack,
  CfnOutput,
  aws_certificatemanager as acm,
  aws_cloudfront as cf,
  aws_cloudfront_origins as origins,
  aws_route53 as dns,
  aws_route53_targets as targets,
  aws_s3 as s3,
  aws_s3_deployment as deploy,
} from "aws-cdk-lib";

export function homepage(app: App, zoneId: string, certificateArn: string) {
  const domain = "openlims.dev";
  const stack = new Stack(app, "OpenLimsHomepage");
  const zone = dns.HostedZone.fromHostedZoneAttributes(stack, "Zone", {
    hostedZoneId: zoneId,
    zoneName: domain,
  });
  const bucket = new s3.Bucket(stack, "Homepage", {
    blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    enforceSSL: true,
    encryption: s3.BucketEncryption.S3_MANAGED,
  });
  const distribution = new cf.Distribution(stack, "HomepageCDN", {
    domainNames: [domain],
    certificate: acm.Certificate.fromCertificateArn(
      stack,
      "Certificate",
      certificateArn,
    ),
    minimumProtocolVersion: cf.SecurityPolicyProtocol.TLS_V1_2_2021,
    defaultRootObject: "index.html",
    defaultBehavior: {
      origin: origins.S3BucketOrigin.withOriginAccessControl(bucket),
      viewerProtocolPolicy: cf.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      responseHeadersPolicy: cf.ResponseHeadersPolicy.SECURITY_HEADERS,
      compress: true,
    },
  });
  const publish = new deploy.BucketDeployment(stack, "PublishHomepage", {
    sources: [
      deploy.Source.asset(
        resolve(import.meta.dirname, "../frontend/site-dist"),
      ),
    ],
    destinationBucket: bucket,
    distribution,
    distributionPaths: ["/*"],
    prune: false,
  });
  const alias = dns.RecordTarget.fromAlias(
    new targets.CloudFrontTarget(distribution),
  );
  for (const entry of [
    new dns.ARecord(stack, "ApexIPv4", { zone, target: alias }),
    new dns.AaaaRecord(stack, "ApexIPv6", { zone, target: alias }),
  ])
    entry.node.addDependency(publish);
  new CfnOutput(stack, "Url", { value: "https://" + domain });
  return stack;
}
