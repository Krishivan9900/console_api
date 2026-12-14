# AWS Lambda deployment

This package runs the Express API behind API Gateway. It does not start the
campaign scheduler or BullMQ workers. Run workers separately with the same
Redis URL and `UPLOADS_BUCKET`; grant the worker role `s3:GetObject` access to
the contact-import prefix.

## Build and upload

Build on Linux ARM64 with Node.js 26.x and the `zip` utility. This is required
because `bcrypt` contains native code. Do not package Windows `node_modules`.

```bash
bash build-lambda.sh
aws s3 cp lambda-deploy.zip s3://YOUR_ARTIFACT_BUCKET/console-api/releases/UNIQUE_VERSION/lambda-deploy.zip
```

The archive contains the Lambda handler, compiled application, production
dependencies, and Swagger specification. `.env` files are not included.

## Deploy the CloudFormation stack

Deploy [template.yaml](template.yaml) from the AWS CloudFormation console,
acknowledging IAM resource creation, and provide the artifact bucket/key and
the ARN of an AWS Secrets Manager secret. The secret must be a JSON object with
string values for the application's environment variables. At minimum provide
`DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `API_KEY_SALT`,
`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, and
`FIREBASE_BUCKET`; also provide `KRISHIVAN_INTERNAL_API_KEY` for the external
farmer-registration API. Add provider credentials and other settings used by
your deployment. Set `DATABASE_SSL` to `true` if the database requires TLS. Store
the secret in the same AWS Region as the Lambda. Do not put
`APP_CONFIG_SECRET_ARN`, `UPLOADS_BUCKET`, or `LAMBDA_MODE` in the secret; the
template manages those values.

The template creates an HTTP API, Lambda execution role, private S3 bucket for
contact-import files, encrypted FIFO queues for Meta webhooks (including a
dead-letter queue), and an SQS event-source mapping. The API acknowledges a
Meta POST only after SQS confirms durable acceptance; the worker retries
processing errors. Existing database and Redis services are not created by the
template. Use a new artifact key for each release so CloudFormation detects
code updates. If the secret uses a customer-managed KMS key, grant the Lambda
role `kms:Decrypt` for that key.

Set both VPC subnet and security-group parameters when PostgreSQL or Redis is
private. If Lambda is in private subnets, add an SQS VPC endpoint or NAT route
so the API can enqueue webhook events. Run `20261211000000_create_meta_webhook_events`
and other pending migrations before sending production traffic. The GitHub
Actions workflow updates Lambda code only; deploy CloudFormation changes
separately before deploying this code.

## Runtime and operations

- Runtime: Node.js 26.x; architecture: arm64; handler: `index.handler`.
- Start with 512 MB memory and 30 seconds timeout; adjust from measurements.
- API Gateway HTTP APIs have a 10 MB request payload limit. Larger media uploads
  need a direct-to-object-storage upload flow.
- Contact import files are retained in S3 for 30 days. The API function's role
  can read/write only the contact-import prefix.
- The Lambda filesystem is temporary. Contact imports use S3 so a separate
  worker can access them; other uploaded files use `/tmp` while the request is
  running.
- Use EventBridge Scheduler or a dedicated worker service for scheduled and
  BullMQ work; do not run persistent workers inside the API Lambda.
- The webhook SQS event source mapping runs at a maximum of two concurrent
  invocations. Set any function-wide reserved concurrency based on the
  PostgreSQL connection budget, including connections from other services.
- Configure CloudWatch log retention and alarms separately.
