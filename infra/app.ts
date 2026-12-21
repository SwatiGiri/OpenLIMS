import { App } from "aws-cdk-lib";
import { environmentStacks } from "./environment.js";
const environment = process.env.DEPLOY_ENV ?? "staging";
if (environment !== "staging" && environment !== "production")
  throw Error("Invalid DEPLOY_ENV");
const app = new App();
const prefix = process.env.CLOUDFRONT_PREFIX_LIST;
const email = process.env.ADMIN_EMAIL;
if (!prefix || !/^pl-[0-9a-f]+$/.test(prefix))
  throw Error("Set CLOUDFRONT_PREFIX_LIST for the deployment region");
if (
  !email ||
  !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ||
  email.length > 254 ||
  /^(admin|lab-user)@openlims\.example$/i.test(email)
)
  throw Error("Set ADMIN_EMAIL to a non-demo address");
const zoneId = process.env.ZONE_ID;
const certificateArn = process.env.CERTIFICATE_ARN;
if ((zoneId || certificateArn) && (
  !zoneId || !/^Z[A-Z0-9]+$/.test(zoneId) ||
  !certificateArn || !/^arn:aws:acm:us-east-1:\d{12}:certificate\/[a-f0-9-]{36}$/.test(certificateArn)
)) throw Error("Set both ZONE_ID and a us-east-1 CERTIFICATE_ARN");
environmentStacks(environment, app, prefix, email, process.env.OPENROUTER_SECRET_ARN,
  zoneId && certificateArn ? { zoneId, certificateArn } : undefined,
  process.env.PAUSE_STAGING === "true",
);
