# Deploy Console API to AWS Lambda

The API and background jobs now have Lambda entry points. This repository contains the deployment configuration; creating these files does not deploy anything or change the existing database.

| Component | Handler / trigger |
| --- | --- |
| Express HTTP API | `dist/src/lambda/api.handler`, API Gateway HTTP API |
| Contact and FPO imports, campaigns, bulk sends, Meta webhooks | `dist/src/lambda/jobs.handler`, four SQS FIFO queues |
| Campaign scheduler | `dist/src/lambda/scheduler.handler`, EventBridge every minute |
| Large job payloads and uploaded spreadsheets | Private S3 bucket; queue messages contain references |
| Job progress, completed-job deduplication and continuation checkpoints | DynamoDB |

The template uses **Node.js 24 / arm64**. The repaired standalone API retains its existing Node.js 26 runtime; its worker uses Node.js 24. Existing routes, including `/v1/...`, `/health` and `/api-docs`, remain unchanged beneath the API base URL. JWT and API-key middleware remain in the application. Lambda does not start an HTTP listener, BullMQ worker or cron timer.

PostgreSQL, Firebase Storage, Meta and optional SMTP/Razorpay integrations remain external services. **Redis is not required in the Lambda deployment.** Lambda entry points default to `QUEUE_BACKEND=sqs` before loading application modules and reject an explicitly selected BullMQ backend. Missing queue, bucket or job-table settings stop initialization with the missing variable names. Local `npm start` and `npm run start:worker` still support BullMQ when `QUEUE_BACKEND` is unset or `bullmq`.

## Repair an existing standalone Lambda

Logs that show a webhook `200` followed by errors with the previous request ID on the next invocation indicate unfinished work spanning Lambda invocations. Redis `ETIMEDOUT` is a connection timeout; a `KnexTimeoutError` during duplicate detection means a model query could not acquire its database connection. The older standalone deployment also used separate database pools for health checks and models, so a successful health check did not verify the model pool.

The repair uses SQS for durable handoff and a shared, bounded PostgreSQL pool. A webhook returns `200` only after enqueue succeeds, or `503` when it fails. Do not upload this build to a standalone function without first provisioning its queue infrastructure.

To keep an existing API function and public URL, run `node scripts/prepare-existing-lambda.cjs`. It derives `template-existing-lambda.json` from the main template, retaining four job queues and their dead-letter queues, the worker, private payload storage and job state. It adds a policy to `ExistingApiRoleName`; it does not create an API endpoint or enable a scheduler. Package/deploy it using the same build and validation steps below, supplying `AppSecretArn` and `ExistingApiRoleName`.

Before updating the existing function, back up its code and configuration. Copy its application settings into the Secrets Manager JSON secret, preserving the database's existing SSL setting. Set `DATABASE_SSL=false` only when the existing database does not support SSL. Configure the existing API with `APP_SECRET_ARN`, `QUEUE_BACKEND=sqs`, `DB_POOL_MAX=2` and the six queue/storage settings listed in the stack outputs. Use handler `dist/src/lambda/api.handler`. Verify `/health`, Meta webhook verification, and a synthetic status for a nonexistent WAMID through the API and worker before testing a real WhatsApp message.

The package includes an `index.handler` compatibility entry point for staged updates of manually created functions. Keep the old application's required environment variables alongside the queue configuration until the new code is active; then switch to the Secrets Manager configuration and the explicit handler. `KRISHIVAN_INTERNAL_API_KEY` must be in the application secret for registration and catalog requests. Firebase keys accept the quoted and escaped PEM formats used by the standalone deployment.

### Existing deployment status — 11 December 2026

The `console-api-jobs` stack is deployed in `ap-south-1`, with worker `console-api-jobs-worker`. The existing `console-api` function uses `dist/src/lambda/api.handler` and the `console-api/runtime` secret; its function URL is unchanged. Public health checks pass, and a synthetic SQS webhook status completed through the worker and PostgreSQL. The expired Meta token was replaced with the valid local token verified against phone number `+91 83411 02043`.

The owner authorized a fresh rebuild of the saved flow under the **Solar Mirae admin / Solar Mierae company**. The old Render database was unavailable; old customer records, sessions, message history and catalog data were not migrated. The existing two users and two companies were preserved.

The rebuild restored `krishivan-unified.flow.json`: **156 nodes, 243 edges and 13 active trigger words**, published as chatbot `8a2074aa-d2f6-4070-be82-fa14c8146a4f`. Meta verified WABA `1772606270807355` (Krishivan Tech) and phone ID `760184003848443`. Their database records now belong to the selected admin. All 31 HTTP nodes targeting the former Render API now target the existing Lambda URL:

`https://nlnc7g62lm2rvsk7gm3gtjxug40yvclm.lambda-url.ap-south-1.on.aws`

A **phone-specific Meta callback override** points to that URL's `/v1/webhooks/meta` endpoint. The app-level callback remains unchanged, so this repair does not redirect other WhatsApp numbers or app-level account/template events. Verification succeeded. A real `Hi` at 16:41 IST received the language menu, and the conversation progressed to the role/name prompt. Meta delivery statuses and PostgreSQL messages confirm the responses; no registration details or order were submitted by the repair agent.

`20261211000000_repair_saved_flow_schema.ts` adds missing chatbot edges/triggers, stored-session/assignment tables, and runtime fields for sessions, users and contacts. It retains existing rows and permits newly received contacts to remain unassigned. The legacy migration ledger differs from this checkout, so the targeted repair was applied transactionally rather than running `migrate:latest` blindly.

`scripts/rebuild-saved-flow.cjs` performs the schema repair and fresh flow insertion in one transaction. It validates Meta account/phone mappings, ownership, edge endpoints and trigger conflicts; it refuses to replace an existing matching flow. It replaces only HTTP attributes pointing at the configured old API origin. Its default mode rolls back all changes after validation; `--apply` commits. Run with `node -r ts-node/register/transpile-only` and set `REBUILD_CONFIG_FILE` to a protected JSON file with `runtimeConfigFile`, `verifiedWabaFile`, `flowFile`, `ownerUserId`, `companyId`, `phoneNumberId`, `apiBaseUrl`, `previousApiBaseUrl` and optional `resultFile`. Credentials stay in the protected runtime file. The repository's saved flow remains the portable source; URL replacement happens during rebuild.

Validation: TypeScript build, 36 product/flow tests, PostgreSQL transaction dry run, published runtime loading, and live WhatsApp greeting/menu progression. The earlier Lambda repair also passed its 149-test suite and SQS worker smoke test. Local `.env` still points to the unavailable Render database; deployed functions use Secrets Manager.

Protected original-code/configuration and pre-rebuild record backups are stored outside the project at `/Users/riteshyadav/console-api-backups/2026-12-11-lambda-repair` (directory mode 0700, files 0600). They contain credentials and must not be committed or shared. Rebuild configuration paths record the working files used during this repair; fetch the runtime secret into a protected file and update those paths before any future rebuild. Restoring an old code/configuration backup would also restore the original faults, so use it for recovery review rather than an automatic rollback.

## 1. Prerequisites and configuration

- Node.js 24, AWS CLI and [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html).
- AWS deployment credentials with CloudFormation, Lambda, IAM, API Gateway, SQS, S3, DynamoDB, EventBridge, Secrets Manager and CloudWatch permissions.
- A reachable PostgreSQL database with this application's existing migrations applied. Deployment does not run migrations or move database data.
- The existing Firebase service account and storage bucket.

Keep application settings in a **Secrets Manager JSON secret**, with string values matching the keys in `.env`. Required startup keys are `DATABASE_URL`, `JWT_SECRET`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` and `FIREBASE_BUCKET`. Set Meta tokens, `API_KEY_SALT`, API versions and any optional integration settings you use as well. `.env.example` documents the names and contains placeholders only.

Use `DATABASE_SSL=true` for a hosted TLS database. Certificate verification is enabled by default; set `DATABASE_CA_CERT` if your provider requires a custom CA. `DATABASE_SSL=false` is for local databases without TLS. Explicitly disabling certificate verification is available for providers that require it, but is not the default.

The old database password embedded in `src/database.ts` was removed. Rotate that exposed credential before production use. The application now uses `DATABASE_URL` for both models and health checks.

To create the secret from your local `.env` without printing its contents, run these commands yourself after checking its values:

```sh
SECRET_DIRECTORY=$(mktemp -d)
node scripts/export-app-secret.cjs "$SECRET_DIRECTORY/app-secret.json"
APP_SECRET_ARN=$(aws secretsmanager create-secret \
  --region ap-south-1 \
  --name console-api/production \
  --secret-string "file://$SECRET_DIRECTORY/app-secret.json" \
  --query ARN --output text)
rm "$SECRET_DIRECTORY/app-secret.json"
rmdir "$SECRET_DIRECTORY"
```

For an existing secret, use its ARN instead. If updating it, use `aws secretsmanager put-secret-value`. Secret values are cached once per warm Lambda environment; recycle the functions after rotating credentials. `NODE_ENV`, queue URLs, table/bucket names and other infrastructure settings from the template take precedence over the secret. Do not place AWS access keys in the application secret.

## 2. Build and validate

```sh
npm ci
npm run build:lambda
npm run test:lambda
npm run test:fpo-import
npm run test:product-search
sam validate --lint --template-file template.json --region ap-south-1
```

`build:lambda` cleans and compiles the TypeScript, resolves path aliases, copies Swagger assets and installs production dependencies into `.lambda-package/`. It verifies the packaged Linux arm64 bcrypt binary and checks the uncompressed size. The package contains compiled code and dependencies only; `.env`, source maps, source uploads, repository files and test fixtures are excluded. Local `dist/` retains source maps for debugging. Do not upload the project directory as a Lambda ZIP.

`template.json` is an AWS SAM/CloudFormation template. It points at the prepared `.lambda-package/` directory, so **run the build command before deployment; no separate `sam build` is required**. SAM packages and uploads that directory when deploying. If native dependencies change, rebuild and validate them for Linux arm64.

## 3. Deploy when ready

```sh
sam deploy --guided --template-file template.json \
  --stack-name console-api \
  --region ap-south-1 \
  --parameter-overrides AppSecretArn="$APP_SECRET_ARN"
```

Review the change set before confirming. `samconfig.toml` defaults to Mumbai (`ap-south-1`), the `console-api` stack and change-set confirmation. The stack provisions three functions, HTTP API, four FIFO job queues with dead-letter queues, scheduler failure queues, S3, DynamoDB, execution roles and logs. It creates billable resources; no cost estimate or production traffic sizing has been performed.

Optional parameters:

| Parameter | Use |
| --- | --- |
| `ApiConcurrency` | Defaults to 10. Each environment has a two-connection PostgreSQL pool. |
| `VpcSubnetIds`, `VpcSecurityGroupIds` | Supply both, as comma-separated lists, for private PostgreSQL. Leave empty for publicly reachable databases. |
| `SecretKmsKeyArn` | Set if the app secret is encrypted with a customer-managed KMS key. |

Private subnets need outbound connectivity to Meta, Firebase and other external APIs, usually through NAT. VPC endpoints alone do not provide internet access. Configure database ingress for the Lambda security group when using a private database. The template does not create a VPC, NAT gateway or database.

Worker concurrency is capped at 8 and scheduler concurrency at 1. Together with the default API cap and two-connection pools, budget for up to approximately 38 database connections. A new AWS account may need a concurrency quota increase. The FIFO grouping currently serializes each queue to preserve ordering; increase throughput only after considering chatbot session ordering, database capacity and Meta rate limits.

## 4. Verify and switch traffic

```sh
aws cloudformation describe-stacks --stack-name console-api --region ap-south-1 \
  --query 'Stacks[0].Outputs' --output table
```

Open the `HealthUrl` output and confirm it reports a connected database. Verify login, a small import, a small campaign, a bulk send and a real Meta webhook in a staging account before switching production traffic. Set the frontend API base URL to `ApiUrl`, and set the Meta callback to `ApiUrl/v1/webhooks/meta` with the existing verify token. Stop the old campaign scheduler when switching to EventBridge. Drain old Redis jobs before stopping the old BullMQ workers: existing Redis jobs are not automatically moved to SQS.

Watch `/aws/lambda/<stack>-api`, `-worker` and `-scheduler` logs. The API access log omits request bodies and tokens; existing application logging should be reviewed separately before handling production data.

## Execution and retry behavior

- API calls have a 28-second function timeout. The HTTP API integration limit still applies; long synchronous endpoints such as large catalog synchronization are not converted to background jobs by this migration.
- API uploads are limited to **4 MiB per file** in Lambda. API Gateway's base64 event encoding must fit Lambda's synchronous payload limit. Multiple files share that total request limit. Large media requires a separate direct-upload workflow; the previous 50 MB HTTP upload allowance cannot work through this integration. Large generated exports must likewise fit the response limit.
- Meta POST callbacks return 200 only after their individual message/status jobs are queued. Enqueue failure returns 503 so Meta can redeliver.
- Workers have a 900-second configured timeout. Campaign and bulk-send batches, contact rows and FPO row checkpoints resume in a new invocation when less than 180 seconds remain. A persisted continuation-send intent lets a retried old SQS record repair a failed continuation publication.
- SQS uses five receives before dead-lettering, partial batch failure responses and a 5,400-second visibility timeout. A failed job may therefore take roughly 90 minutes to retry. Investigate dead-letter messages and downstream state before redriving them; completed jobs are skipped by the DynamoDB job record.
- SQS processing is at least once. Stable outbound message IDs avoid resending messages already recorded as sent. A crash between an external side effect and its checkpoint can still require reconciliation; neither Meta sends nor external registration calls are transactionally committed with PostgreSQL/DynamoDB. A previously attempted outbound message with unknown delivery status is not automatically resent.
- DynamoDB job records expire after 30 days. S3 payloads expire after 45 days, with old versions expiring after 7 days. S3 and DynamoDB resources are retained on stack deletion/replacement; queue contents are not retained on deletion. Export/redrive required work before deleting a stack.

See [Lambda runtime support](https://docs.aws.amazon.com/lambda/latest/dg/lambda-nodejs.html), [SQS event-source configuration](https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-configure.html), [partial batch responses](https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-errorhandling.html) and [Lambda payload limits](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html) for the AWS behavior behind this configuration.
