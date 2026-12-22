// Replaces standard vm require-shims in tests with the shared createRequire helper.
const fs = require('node:fs');
const path = require('node:path');

const files = [
  'chatbot-condition.test.js',
  'chatbot-role-selection.test.js',
  'chatbot-trigger.test.js',
  'customer-registration-flow.test.js',
  'product-search.test.js',
  'unified-chatbot-flow.test.js',
];

const standard =
  /require\(name\) \{ assert\(Object\.hasOwn\(mocks, name\), `Unexpected dependency: \$\{name\}`\); return mocks\[name\]; \},/;

for (const name of files) {
  const full = path.join(__dirname, '..', 'tests', name);
  let text = fs.readFileSync(full, 'utf8');
  if (!standard.test(text)) {
    console.log('PATTERN NOT FOUND:', name);
    continue;
  }
  text = text.replace(standard, 'require: createRequire(file, mocks),');
  if (!text.includes('helpers/module-loader')) {
    text = "const { createRequire } = require('./helpers/module-loader');\n" + text;
  }
  fs.writeFileSync(full, text);
  console.log('updated', name);
}

// fpo-import-runtime.js lives in tests/helpers
{
  const full = path.join(__dirname, '..', 'tests', 'helpers', 'fpo-import-runtime.js');
  let text = fs.readFileSync(full, 'utf8');
  if (standard.test(text)) {
    text = text.replace(standard, 'require: createRequire(file, mocks),');
    if (!text.includes('module-loader')) {
      text = "const { createRequire } = require('./module-loader');\n" + text;
    }
    fs.writeFileSync(full, text);
    console.log('updated helpers/fpo-import-runtime.js');
  } else {
    console.log('PATTERN NOT FOUND: helpers/fpo-import-runtime.js');
  }
}
