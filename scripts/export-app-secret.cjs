const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

const destination = process.argv[2];
if (!destination) throw new Error('Usage: node scripts/export-app-secret.cjs /secure/path/app-secret.json');
const values = dotenv.parse(fs.readFileSync(path.resolve('.env')));
// Only application configuration belongs in the secret, never AWS credentials.
for (const name of Object.keys(values)) {
  if (/^(AWS_|LAMBDA_|NODE_OPTIONS$|QUEUE_BACKEND$|JOB_STATE_TABLE$|JOB_PAYLOAD_BUCKET$|.*_QUEUE_URL$)/.test(name)) delete values[name];
}
fs.writeFileSync(destination, JSON.stringify(values), { mode: 0o600, flag: 'wx' });
console.log('App secret JSON written with owner-only permissions. Values were not printed.');
