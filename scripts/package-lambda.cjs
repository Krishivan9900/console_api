const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const output = path.join(root, '.lambda-package');
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output);
// Allowlist only compiled code, public docs and production dependencies.
fs.cpSync(path.join(root, 'dist'), path.join(output, 'dist'), { recursive: true });
// Keep manually created functions using index.handler compatible during rollout.
fs.writeFileSync(path.join(output, 'index.mjs'), "export { handler } from './dist/src/lambda/api.js';\n");
for (const name of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(root, name), path.join(output, name));
execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', [
  'ci', '--omit=dev', '--ignore-scripts', '--os=linux', '--cpu=arm64', '--no-audit', '--no-fund',
], { cwd: output, stdio: 'inherit' });
// bcrypt 6 ships its Linux native binaries in the package; do not copy a macOS build.
const native = path.join(output, 'node_modules/bcrypt/prebuilds/linux-arm64/bcrypt.glibc.node');
if (!fs.existsSync(native)) throw new Error('Missing Linux arm64 bcrypt binary. Build in a Linux arm64 environment.');
let bytes = 0;
function audit(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) audit(file);
    else if (entry.isFile()) {
      // Source maps are kept in the local build, not in the runtime ZIP.
      if (entry.name.endsWith('.map')) { fs.rmSync(file); continue; }
      if (entry.name === '.env' || entry.name.startsWith('.env.')) throw new Error('Environment file found in deployment package');
      bytes += fs.statSync(file).size;
    }
  }
}
audit(output);
if (bytes > 250 * 1024 * 1024) throw new Error('Package exceeds the Lambda uncompressed size limit');
console.log('Lambda package prepared:', output, '(' + (bytes / 1024 / 1024).toFixed(1) + ' MiB)');
