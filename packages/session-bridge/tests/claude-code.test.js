import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { scanClaudeCode } from '../adapters/claude-code.js';

const ID = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const ID3 = '33333333-3333-4333-8333-333333333333';
const AT = '2026-10-01T10:00:00.000Z';
const LATER = '2026-10-01T10:05:00.000Z';

function owned(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-claude-code-test-'));
  const expected = path.resolve(root);
  t.after(() => {
    assert.equal(path.resolve(root), expected);
    assert.equal(path.dirname(expected), path.resolve(os.tmpdir()));
    assert.ok(path.basename(expected).startsWith('dsh-claude-code-test-'));
    fs.rmSync(expected, { recursive: true, force: true });
  });
  return root;
}

function fixture(t, slug = 'untrusted-slug-not-a-cwd') {
  const root = owned(t);
  const home = path.join(root, 'claude-home');
  const dir = path.join(home, 'projects', slug);
  fs.mkdirSync(dir, { recursive: true });
  return { root, home, dir };
}

function message(type, uuid, parentUuid, content, extra = {}) {
  return { type, uuid, parentUuid, isSidechain: false, sessionId: ID, timestamp: AT,
    message: { role: type, content }, ...extra };
}

function transcript(dir, records, id = ID, suffix = '') {
  const file = path.join(dir, id + '.jsonl');
  fs.writeFileSync(file, records.map(record => JSON.stringify(record)).join('\n') + '\n' + suffix);
  return file;
}

function scan(home, options) { return scanClaudeCode({ claudeHome: home }, options); }
const bodies = session => session.turns.map(turn => turn.text);
const has = (result, code) => result.diagnostics.some(item => item.code === code);

// All fixtures are synthetic. Tests never use a real Claude store or credentials.
test('parses official message content, title and explicit cwd, excluding generated payloads', t => {
  const { home, dir } = fixture(t);
  const file = transcript(dir, [
    { type: 'summary', summary: 'Official summary', leafUuid: 'a', sessionId: ID },
    message('user', 'u', null, [
      { type: 'text', text: '<system-reminder>private environment</system-reminder> Real question' },
      { type: 'image', source: { data: 'not-a-turn' } },
    ], { cwd: 'D:\\explicit\\workspace' }),
    message('assistant', 'a', 'u', [
      { type: 'thinking', thinking: 'never expose thinking' },
      { type: 'text', text: 'Answer text' },
      { type: 'tool_use', name: 'Read', input: { file_path: 'private path' } },
    ], { timestamp: LATER }),
    message('user', 'tools', 'a', [{ type: 'tool_result', content: 'NEVER include tool output' }],
      { timestamp: '2026-11-01T00:00:00Z' }),
    { type: 'custom-title', customTitle: 'User title', sessionId: ID },
    { type: 'cost-state', startTime: Date.parse('2026-12-01T00:00:00Z'), sessionId: ID },
  ]);
  const before = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const result = scan(home);
  assert.equal(result.sessions.length, 1);
  const session = result.sessions[0];
  assert.deepEqual(bodies(session), ['Real question', 'Answer text']);
  assert.equal(session.app, 'claude-code');
  assert.equal(session.id, ID);
  assert.equal(session.title, 'User title');
  assert.equal(session.titleSource, 'custom-title');
  assert.equal(session.cwd, 'D:\\explicit\\workspace');
  assert.equal(session.updatedAt, Date.parse(LATER));
  assert.equal(session.timestampSource, 'message');
  assert.equal(session.source, 'Claude Code JSONL');
  assert.equal(session.sourcePath, file);
  assert.deepEqual(result.roots, [home]);
  assert.ok(session.turns.every(turn => ['user', 'assistant'].includes(turn.role) && typeof turn.at === 'number'));
  assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), before, 'scan did not write transcript');
});

test('official summaries and session index firstPrompt outrank transcript fallback title', t => {
  const { home, dir } = fixture(t);
  transcript(dir, [
    message('user', 'u', null, 'Transcript fallback'),
    message('assistant', 'a', 'u', 'Answer'),
    { type: 'summary', summary: 'Wrong branch summary', leafUuid: 'absent' },
    { type: 'summary', summary: 'Official branch summary', leafUuid: 'a' },
  ]);
  fs.writeFileSync(path.join(dir, 'sessions-index.json'), JSON.stringify({ version: 1, entries: [
    { sessionId: ID, firstPrompt: 'Index prompt', projectPath: '/explicit/index/workspace',
      fullPath: '/not-followed/credentials.json', modified: '2030-01-01T00:00:00Z' },
    { sessionId: ID2, firstPrompt: 'Must not create a session', projectPath: '/ghost' },
  ] }));
  let result = scan(home);
  assert.equal(result.sessions.length, 1);
  assert.equal(result.sessions[0].title, 'Official branch summary');
  assert.equal(result.sessions[0].cwd, '/explicit/index/workspace');
  assert.equal(result.sessions[0].cwdSource, 'session-index');
  assert.equal(result.sessions[0].updatedAt, Date.parse(AT));
  transcript(dir, [message('user', 'u', null, 'Transcript fallback')]);
  result = scan(home);
  assert.equal(result.sessions[0].title, 'Index prompt');
  assert.equal(result.sessions[0].titleSource, 'session-index.firstPrompt');
});

test('metadata and system/command/compaction wrappers do not masquerade as a conversation', t => {
  const { home, dir } = fixture(t);
  transcript(dir, [
    { type: 'mode', mode: 'normal', sessionId: ID },
    { type: 'custom-title', customTitle: 'Title is not a session', sessionId: ID },
    { type: 'last-prompt', lastPrompt: 'Metadata is not a user message', sessionId: ID },
    { type: 'summary', summary: 'Not transcript body', sessionId: ID },
    message('user', 'm', null, 'Not real input', { isMeta: true }),
    message('user', 's', 'm', 'Earlier context only', { isCompactSummary: true }),
    message('user', 'cmd', 's', '<command-name>/help</command-name><command-args>ignored</command-args>'),
    message('user', 'stdout', 'cmd', '<local-command-stdout>synthetic local output</local-command-stdout>'),
    message('assistant', 'thinking', 'stdout', [{ type: 'thinking', thinking: 'hidden' }]),
    message('user', 'bad-wrapper', 'thinking', '<system-reminder>incomplete generated payload'),
  ]);
  fs.writeFileSync(path.join(dir, 'sessions-index.json'), JSON.stringify({ entries: [
    { sessionId: ID, firstPrompt: 'Even index metadata is not enough' },
  ] }));
  const result = scan(home);
  assert.deepEqual(result.sessions, []);
  assert.ok(has(result, 'empty'));
  assert.ok(!JSON.stringify(result.diagnostics).includes('incomplete generated payload'));
});

test('uses only direct UUID transcripts and excludes sidechains/subagents', t => {
  const { home, dir } = fixture(t);
  transcript(dir, [message('user', 'u', null, 'Only direct chat')]);
  transcript(dir, [message('user', 'side', null, 'Sidechain hidden', { sessionId: ID2, isSidechain: true })], ID2);
  fs.writeFileSync(path.join(dir, 'not-a-uuid.jsonl'), JSON.stringify(message('user', 'x', null, 'Ignored')));
  const nested = path.join(dir, ID, 'subagents');
  fs.mkdirSync(nested, { recursive: true });
  transcript(nested, [message('user', 'agent', null, 'Nested agent hidden', { sessionId: ID3 })], ID3);
  const result = scan(home);
  assert.equal(result.sessions.length, 1);
  assert.deepEqual(bodies(result.sessions[0]), ['Only direct chat']);
  assert.equal(result.sessions[0].cwd, '', 'slug is never decoded into an invented cwd');
});

test('rejects mismatched explicit session IDs without using their metadata', t => {
  const { home, dir } = fixture(t);
  transcript(dir, [
    { type: 'custom-title', customTitle: 'Wrong title', sessionId: ID2 },
    message('user', 'wrong', null, 'Wrong session', { sessionId: ID2, cwd: '/wrong' }),
    message('user', 'right', null, 'Matching session'),
  ]);
  const result = scan(home);
  assert.equal(result.sessions[0].title, 'Matching session');
  assert.equal(result.sessions[0].cwd, '');
  assert.ok(has(result, 'partial-session-id'));
  assert.equal(result.sessions[0].partial, true);
});

test('UUID copies are deduplicated and only latest parent branch is replayed', t => {
  const { home, dir } = fixture(t);
  transcript(dir, [
    message('user', 'root', null, 'Shared root'),
    message('assistant', 'old', 'root', 'Obsolete answer'),
    message('user', 'old-user', 'old', 'Obsolete question'),
    message('assistant', 'new', 'root', 'Replacement answer'),
    message('user', 'new-user', 'new', 'Current question'),
    message('assistant', 'new-answer', 'new-user', 'Partial answer'),
    message('assistant', 'new-answer', 'new-user', 'Completed answer', { timestamp: LATER }),
  ]);
  const session = scan(home).sessions[0];
  assert.deepEqual(bodies(session), ['Shared root', 'Replacement answer', 'Current question', 'Completed answer']);
  assert.equal(session.updatedAt, Date.parse(LATER));
});

test('last-prompt leaf pointer selects a branch, but its text is never a user turn', t => {
  const { home, dir } = fixture(t);
  transcript(dir, [
    { type: 'last-prompt', leafUuid: 'keep', lastPrompt: 'Not conversation text', sessionId: ID },
    message('user', 'root', null, 'Root'),
    message('assistant', 'keep', 'root', 'Selected answer'),
    message('assistant', 'sibling', 'root', 'Unselected sibling'),
  ]);
  assert.deepEqual(bodies(scan(home).sessions[0]), ['Root', 'Selected answer']);
  transcript(dir, [
    { type: 'last-prompt', leafUuid: 'keep', lastPrompt: 'Not conversation text', sessionId: ID },
    message('user', 'root', null, 'Root'),
    message('assistant', 'keep', 'root', 'Selected answer'),
    message('user', 'next', 'keep', 'Continued question'),
    message('assistant', 'sibling', 'root', 'Unselected sibling'),
  ]);
  assert.deepEqual(bodies(scan(home).sessions[0]), ['Root', 'Selected answer', 'Continued question']);
});

test('unknown parents and cyclic chains never join arbitrary old turns', t => {
  const { home, dir } = fixture(t);
  transcript(dir, [
    message('user', 'old', null, 'Do not join old branch'),
    message('assistant', 'latest', 'missing-parent', 'Readable disconnected tail'),
  ]);
  let result = scan(home);
  assert.deepEqual(bodies(result.sessions[0]), ['Readable disconnected tail']);
  assert.ok(has(result, 'partial-branch'));
  transcript(dir, [
    message('user', 'a', 'b', 'Cycle question'),
    message('assistant', 'b', 'a', 'Cycle answer'),
  ]);
  result = scan(home);
  assert.equal(result.sessions[0].turns.length, 2);
  assert.equal(new Set(bodies(result.sessions[0])).size, 2);
  assert.ok(has(result, 'partial-branch'));
});

test('context cap retains newest conversational turns; zero still yields a real session', t => {
  const { home, dir } = fixture(t);
  transcript(dir, [
    message('user', 'u1', null, 'First'), message('assistant', 'a1', 'u1', 'Second'),
    message('user', 'u2', 'a1', 'Third'), message('assistant', 'a2', 'u2', 'Fourth'),
  ]);
  let session = scan(home, { contextTurns: 2 }).sessions[0];
  assert.deepEqual(bodies(session), ['Third', 'Fourth']);
  assert.equal(session.contextLimited, true);
  session = scan(home, { contextTurns: 0 }).sessions[0];
  assert.deepEqual(session.turns, []);
  assert.equal(session.title, 'First');
  assert.equal(session.updatedAt, Date.parse(AT));
});

test('retains safe generated-tag surroundings and clips turn text with disclosure', t => {
  const { home, dir } = fixture(t);
  transcript(dir, [
    message('user', 'u', null, '<system-reminder>hidden</system-reminder>Visible\nquestion'),
    message('assistant', 'a', 'u', 'Readable <thinking>hidden</thinking> answer ' + 'x'.repeat(900)),
  ]);
  const session = scan(home).sessions[0];
  assert.equal(session.turns[0].text, 'Visible question');
  assert.ok(!session.turns[1].text.includes('hidden'));
  assert.equal(session.turns[1].text.length, 601);
  assert.equal(session.textTruncated, true);
});

test('uses latest chat timestamp, and mtime only when no chat timestamp exists', t => {
  const { home, dir } = fixture(t);
  const file = transcript(dir, [
    message('user', 'u', null, 'First', { timestamp: LATER }),
    message('assistant', 'a', 'u', 'Clock out-of-order', { timestamp: AT }),
    { type: 'system', timestamp: '2030-01-01T00:00:00Z', cwd: '/do-not-override' },
  ]);
  fs.utimesSync(file, new Date('2031-01-01T00:00:00Z'), new Date('2031-01-01T00:00:00Z'));
  let session = scan(home).sessions[0];
  assert.equal(session.updatedAt, Date.parse(LATER));
  assert.equal(session.timestampSource, 'message');
  transcript(dir, [message('user', 'u', null, 'No clock', { timestamp: undefined })]);
  fs.utimesSync(file, new Date(AT), new Date(AT));
  session = scan(home).sessions[0];
  assert.equal(session.updatedAt, fs.statSync(file).mtimeMs);
  assert.equal(session.timestampSource, 'mtime-fallback');
  assert.equal(session.timestampIncomplete, true);
  assert.equal(session.turns[0].at, 0);
});

test('empty, missing, unreadable and malformed stores report safe diagnostics', t => {
  const { root, home, dir } = fixture(t);
  const missing = scan(path.join(root, 'missing'));
  assert.ok(has(missing, 'missing'));
  assert.deepEqual(missing.sessions, []);
  assert.ok(has(scan(home), 'empty'));
  const wrongHome = path.join(root, 'wrong');
  fs.mkdirSync(wrongHome);
  fs.writeFileSync(path.join(wrongHome, 'projects'), 'not-a-directory');
  assert.ok(has(scan(wrongHome), 'read-error'));
  transcript(dir, [message('user', 'u', null, 'Valid record')], ID, '{"private":"NEVER echo bad raw input');
  let result = scan(home);
  assert.equal(result.sessions.length, 1);
  assert.ok(has(result, 'partial-jsonl'));
  assert.equal(result.sessions[0].partial, true);
  assert.ok(!JSON.stringify(result.diagnostics).includes('NEVER echo'));
  fs.writeFileSync(path.join(dir, 'sessions-index.json'), '{"bad":"NEVER echo index contents');
  result = scan(home);
  assert.ok(has(result, 'invalid-json'));
  assert.ok(!JSON.stringify(result.diagnostics).includes('NEVER echo'));
});

test('bounded windows survive over-limit lines without replaying the disconnected head', t => {
  const { home, dir } = fixture(t);
  transcript(dir, [
    message('user', 'head', null, 'Head from an old branch'),
    { type: 'system', payload: 'z'.repeat(400 * 1024), uuid: 'unavailable-middle' },
    message('user', 'tail', 'unavailable-middle', 'Newest question', { timestamp: LATER, cwd: '/tail/cwd' }),
    message('assistant', 'tail-answer', 'tail', 'Newest answer', { timestamp: LATER }),
  ]);
  const result = scan(home);
  assert.deepEqual(bodies(result.sessions[0]), ['Newest question', 'Newest answer']);
  assert.equal(result.sessions[0].partial, true);
  assert.equal(result.sessions[0].cwd, '/tail/cwd');
  assert.ok(has(result, 'bounded-read'));
  assert.ok(has(result, 'partial-branch'));
});

test('oversized readable record payload is omitted, and oversized-only logs are not sessions', t => {
  const { home, dir } = fixture(t);
  transcript(dir, [
    message('user', 'large', null, 'x'.repeat(270 * 1024)),
    message('assistant', 'small', 'large', 'Small usable response'),
  ]);
  let result = scan(home);
  assert.deepEqual(bodies(result.sessions[0]), ['Small usable response']);
  assert.ok(has(result, 'oversized-line'));
  transcript(dir, [message('user', 'huge', null, 'x'.repeat(500 * 1024))]);
  result = scan(home);
  assert.deepEqual(result.sessions, []);
  assert.ok(has(result, 'bounded-read'));
  assert.ok(has(result, 'empty'));
});

test('oversized index is not read and does not prevent transcript fallback', t => {
  const { home, dir } = fixture(t);
  transcript(dir, [message('user', 'u', null, 'Transcript fallback')]);
  fs.writeFileSync(path.join(dir, 'sessions-index.json'), JSON.stringify({ entries: [], unused: 'x'.repeat(270 * 1024) }));
  const result = scan(home);
  assert.equal(result.sessions[0].title, 'Transcript fallback');
  assert.ok(has(result, 'oversized'));
});

test('file I/O failures are transparent and do not expose exception secrets', t => {
  const { home, dir } = fixture(t);
  const file = transcript(dir, [message('user', 'u', null, 'Readable otherwise')]);
  const open = fs.openSync;
  t.mock.method(fs, 'openSync', function (target, ...rest) {
    if (target === file) throw Object.assign(new Error('NEVER expose a secret exception'), { code: 'EACCES' });
    return open.call(this, target, ...rest);
  });
  const result = scan(home);
  assert.deepEqual(result.sessions, []);
  assert.ok(has(result, 'read-error'));
  assert.ok(!JSON.stringify(result.diagnostics).includes('secret exception'));
});

test('home and dedicated projects root junctions work, but lower project junctions are not followed', t => {
  const { root, home, dir } = fixture(t);
  transcript(dir, [message('user', 'u', null, 'Root link permitted')]);
  const linkedHome = path.join(root, 'linked-home');
  const outside = path.join(root, 'outside-project');
  fs.mkdirSync(outside);
  transcript(outside, [message('user', 'x', null, 'Linked project omitted', { sessionId: ID2 })], ID2);
  const internalLink = path.join(home, 'projects', 'linked-project');
  try {
    fs.symlinkSync(home, linkedHome, process.platform === 'win32' ? 'junction' : 'dir');
    fs.symlinkSync(outside, internalLink, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) { t.skip('Host does not allow owned-directory symlinks'); return; }
    throw error;
  }
  const result = scan(linkedHome);
  assert.equal(result.sessions.length, 1);
  assert.deepEqual(bodies(result.sessions[0]), ['Root link permitted']);
  const internalProjectsLink = path.join(root, 'home-with-internal-link');
  fs.mkdirSync(internalProjectsLink);
  fs.symlinkSync(path.join(home, 'projects'), path.join(internalProjectsLink, 'projects'),
    process.platform === 'win32' ? 'junction' : 'dir');
  const viaProjectsRoot = scan(internalProjectsLink);
  assert.equal(viaProjectsRoot.sessions.length, 1);
  assert.deepEqual(bodies(viaProjectsRoot.sessions[0]), ['Root link permitted']);
  assert.equal(viaProjectsRoot.sessions[0].sourceRootLinked, true);
  assert.equal(viaProjectsRoot.sessions[0].resolvedSourcePath, path.join(dir, ID + '.jsonl'));
  assert.equal(viaProjectsRoot.sessions[0].sourcePath,
    path.join(internalProjectsLink, 'projects', path.basename(dir), ID + '.jsonl'));
});

test('honors explicit home over CLAUDE_CONFIG_DIR and expands tilde without reading default home', t => {
  const { root, home, dir } = fixture(t);
  transcript(dir, [message('user', 'u', null, 'Explicit')]);
  const envHome = path.join(root, 'env-home');
  const envDir = path.join(envHome, 'projects', 'env');
  fs.mkdirSync(envDir, { recursive: true });
  transcript(envDir, [message('user', 'u', null, 'Environment', { sessionId: ID2 })], ID2);
  const before = process.env.CLAUDE_CONFIG_DIR;
  t.after(() => {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = before;
  });
  process.env.CLAUDE_CONFIG_DIR = envHome;
  assert.equal(scan(home).sessions[0].title, 'Explicit');
  assert.equal(scanClaudeCode().sessions[0].title, 'Environment');
  assert.deepEqual(scanClaudeCode({ claudeHome: '~/dsh-claude-code-nonexistent-test-home' }).roots,
    [path.join(os.homedir(), 'dsh-claude-code-nonexistent-test-home')]);
});

test('deduplicates session IDs across projects by message activity and honors session cap', t => {
  const { home, dir } = fixture(t);
  const dir2 = path.join(home, 'projects', 'second');
  fs.mkdirSync(dir2);
  transcript(dir, [message('user', 'u', null, 'Old copy')]);
  transcript(dir2, [message('user', 'u', null, 'New copy', { timestamp: LATER })]);
  transcript(dir, [message('user', 'v', null, 'Other session', { sessionId: ID2, timestamp: '2026-10-01T10:02:00Z' })], ID2);
  let result = scan(home);
  assert.equal(result.sessions.length, 2);
  assert.deepEqual(result.sessions.map(session => session.title), ['New copy', 'Other session']);
  result = scan(home, { maxSessions: 1 });
  assert.equal(result.sessions.length, 1);
  assert.equal(result.sessions[0].title, 'New copy');
});

test('maxScanFiles limits log reads and reports incomplete discovery', t => {
  const { home, dir } = fixture(t);
  transcript(dir, [message('user', 'u', null, 'First')]);
  transcript(dir, [message('user', 'v', null, 'Second', { sessionId: ID2, timestamp: LATER })], ID2);
  const result = scan(home, { maxScanFiles: 1 });
  assert.equal(result.sessions.length, 1);
  assert.ok(has(result, 'scan-limit'));
});
