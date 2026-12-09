# AWS Lambda deployment

The Lambda handler runs the Express API behind API Gateway. It does not start
the campaign scheduler or BullMQ workers; run those separately, and use
EventBridge Scheduler or a dedicated worker for scheduled tasks.

## Build the deployment package

Build on Linux ARM64 with Node.js 24.x and the `zip` utility. This is required
because `bcrypt` includes native code. Do not package Windows `node_modules`.

```bash
bash build-lambda.sh
```

The script creates `lambda-deploy.zip` with the handler, compiled application,
production dependencies, and Swagger specification. It does not include `.env`
files.

## Lambda configuration

- Runtime: Node.js 24.x
- Architecture: arm64
- Handler: `index.handler`
- Memory: 512 MB to start
- Timeout: 15 seconds to start
- Ephemeral storage: 512 MB

Configure API Gateway as the HTTP trigger. Set production environment
variables in Lambda configuration or AWS Secrets Manager; never upload `.env`.
Ensure the Lambda can reach PostgreSQL and Redis. If they are in a VPC,
configure the required subnets and security groups.

Run database migrations as a separate deployment step; do not run migrations
from the Lambda handler. Configure CloudWatch log retention separately.
