// Rewrites .ts file references to .js inside tests/*.js
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'tests');
let changed = 0;
for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
  const full = path.join(dir, entry.name);
  const before = fs.readFileSync(full, 'utf8');
  const after = before.replace(/\.ts(['"`])/g, '.js$1');
  if (after !== before) {
    fs.writeFileSync(full, after);
    changed += 1;
    console.log('updated', entry.name);
  }
}
console.log(`done: ${changed} files`);
