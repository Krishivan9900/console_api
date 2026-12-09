#!/usr/bin/env bash
set -euo pipefail

node_major=$(node -p 'process.versions.node.split(".")[0]')
if [ "$node_major" != "24" ]; then
  echo "Build with Node.js 24.x." >&2
  exit 1
fi

build_platform=$(node -p 'process.platform + "-" + process.arch')
if [ "$build_platform" != "linux-arm64" ]; then
  echo "Build in a Linux ARM64 environment for the Lambda runtime." >&2
  exit 1
fi

rm -f lambda-deploy.zip
npm ci
npm run build
cp swagger.json dist/swagger.json
npm prune --omit=dev

zip -r -X lambda-deploy.zip index.mjs dist node_modules package.json package-lock.json \
  -x '.env' '.env.*' '*/.env' '*/.env.*' '*.map' '*.tsbuildinfo'

echo "Created lambda-deploy.zip"
