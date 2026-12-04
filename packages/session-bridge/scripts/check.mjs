import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json')));
assert.equal(pkg.name, '@yousen/dsh-session-bridge');
assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
assert.equal(pkg.exports['./client'], './client.js');
assert(!pkg.scripts?.prepare && !pkg.scripts?.install && !pkg.scripts?.preinstall && !pkg.scripts?.postinstall && !pkg.scripts?.prepack);
for (const dir of ['', 'adapters', 'lib']) {
  for (const name of fs.readdirSync(path.join(root, dir))) {
    if (!name.endsWith('.js')) continue;
    const result = spawnSync(process.execPath, ['--check', path.join(root, dir, name)], { stdio: 'inherit' });
    assert.equal(result.status, 0, 'Syntax validation failed: ' + name);
  }
}
for (const lang of ['en', 'zh']) {
  const locale = JSON.parse(fs.readFileSync(path.join(root, 'locale', lang + '.json')));
  assert(locale.meta.title && locale.meta.description);
}
for (const filename of ['README.md', 'README.zh.md', 'LICENSE', 'icon.svg', 'schema.js']) assert(fs.statSync(path.join(root, filename)).isFile());
const icon = fs.readFileSync(path.join(root, 'icon.svg'), 'utf8');
assert(icon.includes('<svg') && !/<script|<image|<text|foreignObject/i.test(icon));
const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8');
assert(client.includes("id: '@yousen/dsh-session-bridge'"));
assert(!client.includes("require('@deepseek-ai/"), 'Client must not import private Harness UI modules');
assert(client.includes('data.sources'));
assert(client.includes('credentials: \'same-origin\''));
console.log('PASS: package manifest, runtime syntax, locales, icon, four-source Client registration');
