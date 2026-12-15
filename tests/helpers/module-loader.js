// Shared require shim for vm-based module tests.
// Resolves @surefy/* aliases and relative specifiers (with or without .js)
// to canonical repo-relative paths so mocks match emitted CommonJS requires.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

function normalize(p) {
  return p.split(path.sep).join('/').replace(/\\/g, '/');
}

function stripJs(p) {
  return p.replace(/\.js$/, '');
}

function existsAsJs(candidate) {
  return fs.existsSync(path.join(ROOT, candidate + '.js'));
}

function resolveSpecifier(spec, fromFile) {
  if (spec.startsWith('@surefy/console/')) {
    const rest = spec.slice('@surefy/console/'.length);
    for (const base of ['src', path.join('src', 'app')]) {
      const candidate = stripJs(normalize(path.join(base, rest)));
      if (existsAsJs(candidate)) return candidate;
    }
    return stripJs(normalize(path.join('src', rest)));
  }
  if (spec.startsWith('@surefy/')) {
    const rest = spec.slice('@surefy/'.length);
    return stripJs(normalize(path.join('library/surefy/src', rest)));
  }
  let p = spec;
  if (p.startsWith('.')) {
    p = path.join(path.dirname(fromFile), p);
  }
  return stripJs(normalize(p));
}

function createRequire(file, mocks) {
  const resolved = new Map();
  for (const [key, value] of Object.entries(mocks)) {
    resolved.set(resolveSpecifier(key, file), value);
  }
  return function require(name) {
    const key = resolveSpecifier(name, file);
    if (resolved.has(key)) return resolved.get(key);
    if (resolved.has(name)) return resolved.get(name);
    throw new Error(`Unexpected dependency: ${name}`);
  };
}

module.exports = { createRequire, resolveSpecifier };
