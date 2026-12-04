import fs from 'node:fs';
import assert from 'node:assert/strict';
const file = process.argv[2];
assert(file, 'Pass the npm pack --json result file path');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const files = data[0].files.map(f => f.path);
for (const required of ['index.js', 'data.js', 'schema.js', 'bridge.js', 'client.js', 'adapters/buddy.js', 'adapters/codex.js', 'adapters/claude-code.js', 'lib/shared.js', 'locale/en.json', 'locale/zh.json', 'icon.svg', 'cordis.patch.yml', 'README.md', 'README.zh.md', 'LICENSE']) assert(files.includes(required), 'Missing packed file: ' + required);
assert(!files.some(f => /(?:^|\/)(?:\.codex|\.claude|\.codebuddy|\.workbuddy|node_modules|verification|artifacts|sessions|projects)(?:\/|$)|\.db(?:-|$)|\.jsonl$|\.log$|auth\.json$/i.test(f)), 'Packed private or generated data');
console.log('PASS: packed runtime and display resources; no local histories, databases, credentials or logs (' + files.length + ' files)');
