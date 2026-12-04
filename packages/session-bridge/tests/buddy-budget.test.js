import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { scanBuddy } from '../adapters/buddy.js';

test('current CodeBuddy excerpts take priority when old indexes exhaust the byte budget', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'session-bridge-budget-'));
  const home = path.join(root, 'native');
  const legacy = path.join(root, 'legacy');
  const project = path.join(home, 'projects', 'workspace');
  const history = path.join(legacy, 'uid', 'CodeBuddyIDE', 'uid', 'history', 'workspace');
  const cwd = path.join(root, 'workspace');
  fs.mkdirSync(project, { recursive: true }); fs.mkdirSync(history, { recursive: true });
  const now = 1796028498793;
  const file = path.join(project, 'current.jsonl');
  fs.writeFileSync(file, JSON.stringify({ type: 'message', id: 'latest', role: 'assistant', cwd, timestamp: now,
    content: [{ type: 'output_text', text: 'Latest native answer survives old history scans' }] }) + '\n');
  // Total legacy index bytes exceed 64 MiB, but each fixture remains under its single-file limit.
  const payload = 'x'.repeat(360000);
  for (let i = 0; i < 195; i++) {
    const dir = path.join(history, 'old-' + String(i).padStart(3, '0')); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ messages: [{ id: 'm', role: 'user' }], padding: payload }));
  }
  try {
    const result = scanBuddy('codebuddy', { codebuddyHome: home, codebuddyData: legacy }, { maxSessions: 100, contextTurns: 12, maxScanFiles: 2000 });
    const current = result.sessions.find(s => s.id === 'current');
    assert(current); assert.equal(current.updatedAt, now);
    assert.equal(current.turns[0].text, 'Latest native answer survives old history scans');
    assert(result.diagnostics.some(d => d.code === 'scan-limit'));
    assert.equal(fs.readFileSync(file, 'utf8').includes('Latest native answer'), true);
  } finally {
    assert(path.dirname(root) === os.tmpdir() && path.basename(root).startsWith('session-bridge-budget-'));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('WorkBuddy configured empty catalog never falls back to stale snapshots', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'session-bridge-wb-'));
  const home = path.join(root, 'workbuddy'); fs.mkdirSync(home);
  const uid = path.join(home, 'uid'); fs.mkdirSync(uid);
  fs.writeFileSync(path.join(uid, 'sidebar-list-snapshot.json'), JSON.stringify({ items: [{ id: 'deleted-old', title: 'stale', lastActivityAt: 1796028498793, space: { name: root } }] }));
  try {
    const db = new DatabaseSync(path.join(home, 'workbuddy.db'));
    db.exec('create table sessions (id text, deleted_at integer)'); db.close();
    const result = scanBuddy('workbuddy', { workbuddyHome: home }, {});
    assert.equal(result.sessions.length, 0);
    assert(!result.sessions.some(s => s.id === 'deleted-old'));
  } finally {
    assert(path.dirname(root) === os.tmpdir() && path.basename(root).startsWith('session-bridge-wb-'));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
