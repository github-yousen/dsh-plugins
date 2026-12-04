import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { cbList } from '../adapters/buddy.js';
import { buildResumePrompt } from '../data.js';

// Owned fixtures only; no reads/writes to the user's applications or profile.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-wb-bridge-test-'));
const native = path.join(root, 'native');
const legacyData = path.join(root, 'legacy');
const project = path.join(native, 'projects', 'test-project');
const history = path.join(legacyData, 'uid', 'CodeBuddyIDE', 'uid', 'history', 'project');
const cwd = path.join(root, 'workspace');
const oldAt = Date.parse('2026-11-26T11:14:43.406Z');
const recentAt = Date.parse('2026-11-30T08:48:18.793Z');
const message = (id, role, timestamp, value) => ({
  type: 'message', id, role, timestamp, cwd,
  content: [{ type: role === 'user' ? 'input_text' : 'output_text', text: value }],
});
const log = (id, rows, suffix = '') => {
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, id + '.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n' + suffix);
};
const legacy = (id, title, timestamp = oldAt) => {
  const dir = path.join(history, id);
  fs.mkdirSync(path.join(dir, 'messages'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ messages: [{ id: 'user', role: 'user' }] }));
  fs.writeFileSync(path.join(dir, 'messages', 'user.json'), JSON.stringify({
    role: 'user', createdAt: timestamp,
    message: JSON.stringify({ content: [{ type: 'text', text: `Workspace Folder: ${cwd}\n<user_query>${title}</user_query>` }] }),
  }));
};
const config = { codebuddyHome: native, codebuddyData: legacyData };

try {
  legacy('same', 'old title');
  legacy('legacy-only', 'legacy still visible');
  legacy('damaged', 'damaged native fallback');
  legacy('deleted', 'deleted must stay hidden');
  legacy('runtime-alias', 'alias must not duplicate');
  log('same', [
    { type: 'session-meta', cwd }, { type: 'ai-title', title: 'native title' },
    message('start', 'user', oldAt, 'first user'),
    { type: 'function_call_result', timestamp: recentAt - 1, output: 'not a conversation' },
    message('answer', 'assistant', recentAt, 'latest native answer'),
    { type: 'session-meta', timestamp: recentAt + 9999999, cwd },
  ], '{"type":"message","timestamp":');
  log('new-only', [message('new', 'user', recentAt + 1000, '<system-reminder>noise</system-reminder>new conversation')]);
  log('system-only', [message('system', 'system', recentAt + 999999, 'system')]);
  log('meta-only', [{ ...message('meta', 'user', recentAt + 999999, 'hidden prompt'), providerData: { isMeta: true } }]);
  log('tool-only', [{ type: 'function_call_result', cwd, timestamp: recentAt + 999999, output: 'tool' }]);
  log('runtime-alias', [message('alias', 'assistant', recentAt - 1000, 'mapped runtime answer')]);
  log('display-alias', [{ type: 'ai-title', title: 'stale native title' }, message('stale-alias', 'assistant', oldAt, 'stale alias answer')]);
  log('deleted', [message('deleted', 'user', recentAt + 2000, 'deleted')]);
  log('empty', [message('empty', 'user', recentAt + 2000, 'discovery empty')]);
  log('sidechain', [{ ...message('child', 'user', recentAt + 3000, 'child'), isSidechain: true }]);
  log('agent-child', [message('child-name', 'user', recentAt + 3000, 'child')]);
  fs.mkdirSync(path.join(project, 'same', 'subagents'), { recursive: true });
  fs.writeFileSync(path.join(project, 'same', 'subagents', 'nested.jsonl'), JSON.stringify(message('nested', 'user', recentAt + 3000, 'child')));
  log('damaged', [], 'not json');
  log('huge', [
    message('head', 'user', oldAt, 'large log title'),
    { type: 'function_call_result', timestamp: recentAt + 9999999, output: 'x'.repeat(700000) },
    message('tail', 'assistant', recentAt - 2000, 'bounded tail answer'),
  ]);
  const short = Array.from({ length: 2500 }, (_, i) => ({ type: 'context-usage', timestamp: i }));
  log('overlap', [message('first', 'user', oldAt, 'head user'), ...short, message('last', 'assistant', recentAt - 3000, 'one tail answer')]);

  fs.mkdirSync(native, { recursive: true });
  const db = new DatabaseSync(path.join(native, 'codebuddy.db'));
  db.exec('create table conversations(id text, workspace text, display_cwd text, title text, custom_title text, last_message_at integer, created_at integer, pinned integer, deleted_at integer, status text, runtime_session_id text, discovery_empty integer)');
  const insert = db.prepare('insert into conversations values(?,?,?,?,?,?,?,?,?,?,?,?)');
  insert.run('same', cwd, null, 'catalog title', 'renamed title', oldAt, oldAt, 1, null, 'Completed', 'same', 0);
  insert.run('display-alias', cwd, cwd, 'catalog alias', null, oldAt, oldAt, 0, null, 'Completed', 'runtime-alias', 0);
  insert.run('deleted', cwd, null, 'deleted', null, recentAt + 5000, oldAt, 0, recentAt, 'Completed', 'deleted', 0);
  insert.run('empty', cwd, null, 'empty', null, recentAt + 5000, oldAt, 0, null, 'Completed', 'empty', 1);
  db.close();

  const rows = cbList(config, 100, 12);
  const get = (id) => rows.find((r) => r.id === id);
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length, 'duplicate sessions');
  assert(rows.every((r, i) => !i || rows[i - 1].updatedAt >= r.updatedAt), 'recency sorting');
  assert.equal(rows[0].id, 'new-only');
  assert.equal(get('same').title, 'renamed title');
  assert.equal(get('same').cwd, cwd);
  assert.equal(get('same').updatedAt, recentAt, 'old index and newer metadata must not replace actual activity');
  assert.equal(get('same').turns.at(-1).text, 'latest native answer');
  assert(buildResumePrompt(get('same')).includes('latest native answer'));
  assert.equal(get('new-only').title, 'new conversation');
  assert.equal(get('display-alias').turns.at(-1).text, 'mapped runtime answer');
  assert.equal(get('display-alias').title, 'catalog alias', 'both canonical and runtime logs must preserve official title');
  assert(!get('runtime-alias'));
  for (const id of ['deleted', 'empty', 'sidechain', 'agent-child', 'nested', 'system-only', 'meta-only', 'tool-only']) assert(!get(id), id + ' should be excluded');
  assert.equal(get('legacy-only').updatedAt, oldAt, 'numeric legacy timestamps');
  assert.equal(get('damaged').title, 'damaged native fallback');
  assert.equal(get('huge').turns.at(-1).text, 'bounded tail answer');
  assert.equal(get('huge').updatedAt, recentAt - 2000, 'oversized record must not be parsed');
  assert.equal(get('overlap').turns.filter((r) => r.text === 'head user').length, 1, 'head/tail overlap');
  assert.equal(cbList(config, 1, 12)[0].id, 'new-only', 'cap must follow merge and sorting');

  // Missing database keeps current JSONL plus legacy usable.
  const noDb = path.join(root, 'no-db');
  fs.mkdirSync(path.join(noDb, 'projects'), { recursive: true });
  fs.cpSync(project, path.join(noDb, 'projects', 'test-project'), { recursive: true });
  assert(cbList({ ...config, codebuddyHome: noDb }, 100, 12).some((r) => r.id === 'new-only'));
  console.log('PASS: current catalog/JSONL, legacy fallback, aliases, deletion, recency, excerpts, bounded reads');
} finally {
  assert(path.dirname(root) === os.tmpdir() && path.basename(root).startsWith('cb-wb-bridge-test-'));
  fs.rmSync(root, { recursive: true, force: true });
}
