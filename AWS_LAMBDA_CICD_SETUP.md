# AWS Lambda CI/CD setup

The `Deploy Lambda` workflow runs on pushes to `main`. It installs dependencies,
runs the focused test suites, builds the application on Linux ARM64 with Node.js
24, packages the ZIP, assumes an AWS role through GitHub OIDC, updates the
existing Lambda function with AWS CLI, and verifies the deployment.

`package.json` does not currently declare `engines.node`. The workflow uses
Node.js 24 to match the existing Lambda runtime configuration.

The workflow updates **code only**. It does not create AWS resources or change
the Lambda runtime, architecture, environment variables, or execution role.
Do not merge/ push to `main` until the repository settings and target function
are ready: each qualifying push will deploy code.

## 1. Prepare the Lambda function

Create or select the target Lambda function before enabling the workflow. It
must already be configured as:

- Runtime: `nodejs24.x`
- Architecture: `arm64`
- Handler: `index.handler`

Configure the application's runtime variables, including
`APP_CONFIG_SECRET_ARN` and `UPLOADS_BUCKET`. The application secret referenced
by `APP_CONFIG_SECRET_ARN` must contain the application environment variables
as a JSON object of string values. Configure the Lambda execution role to read
that secret and read/write the contact-import S3 prefix. Add VPC networking if
the database or Redis is private.

## 2. Configure GitHub repository settings

Add these repository settings:

| Setting                    | Type             | Value                                                  |
| -------------------------- | ---------------- | ------------------------------------------------------ |
| `AWS_ROLE_ARN`             | Actions secret   | ARN of the GitHub OIDC deployment role described below |
| `AWS_REGION`               | Actions variable | AWS Region containing the target Lambda                |
| `AWS_LAMBDA_FUNCTION_NAME` | Actions variable | Existing Lambda function name                          |

No AWS access key or other AWS credential is stored in GitHub. `AWS_ROLE_ARN`
identifies the role; GitHub obtains temporary credentials through OIDC.

## 3. Configure the GitHub OIDC provider and role

In the AWS account, add the IAM OIDC identity provider if it does not already
exist:

- Provider URL: `https://token.actions.githubusercontent.com`
- Audience: `sts.amazonaws.com`

Create an IAM role trusted by that provider. Restrict its trust policy to this
repository's `main` branch (replace the account ID if using a different AWS
account):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::AWS_ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": "repo:Krishivan9900/console_api:ref:refs/heads/main"
        }
      }
    }
  ]
}
```

Attach this least-privilege permissions policy to the deployment role, replacing
the Region, account ID, and function name:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["lambda:GetFunctionConfiguration", "lambda:UpdateFunctionCode"],
      "Resource": "arn:aws:lambda:AWS_REGION:AWS_ACCOUNT_ID:function:FUNCTION_NAME"
    }
  ]
}
```

The deployment role is separate from the Lambda execution role. The workflow
does not need permission to read the application's Secrets Manager secret,
access the import bucket, or change Lambda configuration.

## 4. Review the workflow behavior

Workflow file: `.github/workflows/deploy-lambda.yml`

On each push to `main`, it:

1. Uses a Linux ARM64 GitHub-hosted runner and Node.js 24.
2. Runs `npm ci`, `test:lambda-storage`, `test:fpo-import`,
   `test:product-search`, and `npm run build`.
3. Prunes development dependencies and creates `lambda-deploy.zip` with
   `index.mjs`, `dist/`, `node_modules/`, `package.json`, and
   `package-lock.json` at the archive root. It copies in `swagger.json` and
   excludes `.env` files.
4. Confirms the target function is Active and already uses `nodejs24.x` and
   `arm64`; it will fail rather than changing either setting.
5. Uses GitHub OIDC with the `AWS_ROLE_ARN` secret and runs
   `aws lambda update-function-code`.
6. Waits for the update, then verifies function state, runtime, architecture,
   and that AWS reports the same code SHA-256 as the ZIP.

The workflow fails if the ZIP exceeds Lambda's 50 MB direct-upload limit. For
larger packages, change the deployment flow to upload the artifact to S3 and
use the S3-based `update-function-code` options, granting the deployment role
only the required access to that artifact object.

## 5. Production release

Review the workflow and setup, configure the GitHub settings and AWS resources,
then merge to or push a commit to `main` to deploy. No production deployment is
run as part of preparing these files.
