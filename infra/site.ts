import { App } from "aws-cdk-lib";
import { homepage } from "./homepage.js";

const { ZONE_ID, HOMEPAGE_CERTIFICATE_ARN } = process.env;
if (
  !ZONE_ID ||
  !/^Z[A-Z0-9]+$/.test(ZONE_ID) ||
  !HOMEPAGE_CERTIFICATE_ARN ||
  !/^arn:aws:acm:us-east-1:\d{12}:certificate\/[a-f0-9-]{36}$/.test(
    HOMEPAGE_CERTIFICATE_ARN,
  )
)
  throw Error("Set ZONE_ID and HOMEPAGE_CERTIFICATE_ARN for openlims.dev");
homepage(new App(), ZONE_ID, HOMEPAGE_CERTIFICATE_ARN);
