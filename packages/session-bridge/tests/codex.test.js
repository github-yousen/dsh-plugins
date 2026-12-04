import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { scanCodex } from '../adapters/codex.js';

// All stores below are synthetic, owned fixtures based on openai/codex's Rust
// protocol/rollout sources. Tests never open the user's actual ~/.codex/profile.
const START = Date.parse('2026-11-26T11:14:43.406Z');
const END = Date.parse('2026-11-30T08:48:18.793Z');
const id = (number) => `019abcde-0000-7000-8000-${number.toString(16).padStart(12, '0')}`;
const iso = (ms) => new Date(ms).toISOString();
const row = (type, payload, at = START) => ({ timestamp: iso(at), type, payload });
const meta = (number, extra = {}) => row('session_meta', {
  id: id(number), timestamp: iso(START), cwd: 'D:\\owned\\workspace',
  originator: 'codex_cli_rs', cli_version: '0.65.0', source: 'cli', ...extra,
});
const message = (role, value, at = START, extra = {}) => row('response_item', {
  type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text: value }], ...extra,
}, at);
const event = (type, value, at = START, extra = {}) => row('event_msg', { type, message: value, ...extra }, at);

function owned(t) {
  const parent = path.resolve(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'dsh-codex-test-'));
  const home = path.join(root, 'codex');
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), parent);
    assert(path.basename(root).startsWith('dsh-codex-test-'));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const write = (number, records, { archived = false, flat = false, suffix = '', day = '30', homeDir = home, name } = {}) => {
    const dir = path.join(homeDir, archived ? 'archived_sessions' : 'sessions', ...(flat ? [] : ['2026', '11', day]));
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, name || `rollout-2026-11-${day}T08-00-00-${id(number)}.jsonl`);
    fs.writeFileSync(file, records.map(r => JSON.stringify(r)).join('\n') + (records.length ? '\n' : '') + suffix);
    return file;
  };
  return { root, home, write, scan: (options = {}, config = {}) => scanCodex({ codexHome: home, ...config }, options) };
}

const codes = (result) => result.diagnostics.map(d => d.code);
const session = (result, number) => result.sessions.find(s => s.id === id(number));

test('official message shape, metadata, title index and read-only source files', (t) => {
  const f = owned(t);
  const file = f.write(1, [
    meta(1),
    message('system', 'system credentials must not appear'),
    message('developer', 'developer instructions must not appear'),
    message('user', '<environment_context><cwd>/fake</cwd></environment_context>'),
    message('user', '# AGENTS.md instructions for D:\\owned\\workspace\n<INSTRUCTIONS>hidden rules</INSTRUCTIONS>'),
    message('user', 'First human request', START + 1),
    row('response_item', { type: 'reasoning', summary: [{ type: 'summary_text', text: 'private thinking' }], encrypted_content: 'encrypted secret' }),
    row('response_item', { type: 'function_call', name: 'exec_command', arguments: 'dangerous command', call_id: 'tool-1' }),
    row('response_item', { type: 'function_call_output', call_id: 'tool-1', output: 'tool output' }),
    message('assistant', 'analysis should not appear', END - 2, { channel: 'analysis' }),
    message('assistant', 'tool-addressed text', END - 1, { recipient: 'functions.exec_command' }),
    message('assistant', 'Human-visible answer', END),
  ]);
  const index = path.join(f.home, 'session_index.jsonl');
  fs.writeFileSync(index, [
    { id: id(1), thread_name: 'Old name', updated_at: iso(END + 5000) },
    { id: id(1), thread_name: ' Newest physical name ', updated_at: iso(START) },
    { id: id(1), thread_name: ' ', updated_at: iso(END + 10000) },
  ].map(r => JSON.stringify(r)).join('\n') + '\n');
  const before = [file, index].map(p => ({ data: fs.readFileSync(p), mtime: fs.statSync(p).mtimeMs }));
  const result = f.scan();
  assert.deepEqual(result.roots, [path.resolve(f.home)]);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.sessions.length, 1);
  const s = session(result, 1);
  assert.equal(s.app, 'codex');
  assert.equal(s.title, 'Newest physical name', 'append order wins, not timestamps or blank renames');
  assert.equal(s.cwd, 'D:\\owned\\workspace');
  assert.equal(s.source, file);
  assert.equal(s.sessionSource, 'cli');
  assert.equal(s.updatedAt, END);
  assert.deepEqual(s.turns, [
    { role: 'user', text: 'First human request', at: START + 1 },
    { role: 'assistant', text: 'Human-visible answer', at: END },
  ]);
  assert(!Object.hasOwn(s, 'archived'));
  assert(!s.partial);
  [file, index].forEach((p, i) => {
    assert.deepEqual(fs.readFileSync(p), before[i].data);
    assert.equal(fs.statSync(p).mtimeMs, before[i].mtime);
  });
});

test('legacy event_msg compatibility coalesces response copies without losing repeated turns', (t) => {
  const f = owned(t);
  f.write(2, [
    meta(2),
    event('user_message', 'Repeat this', START + 1),
    message('user', 'Repeat this', START + 2),
    message('assistant', 'Acknowledged', START + 3),
    event('agent_message', 'Acknowledged', START + 4),
    row('event_msg', { type: 'task_complete', last_agent_message: 'Acknowledged' }, START + 5),
    event('user_message', 'Repeat this', END),
    message('user', 'Repeat this', END + 1),
    event('agent_message', 'Acknowledged', END + 2),
    message('assistant', 'Acknowledged', END + 3),
    event('agent_reasoning', 'thinking must not appear', END + 4),
    event('agent_message_delta', 'partial delta must not appear', END + 5),
  ]);
  f.write(3, [meta(3), event('user_message', 'Event-only prompt'), event('agent_message', 'Event-only answer', END)]);
  const result = f.scan();
  assert.deepEqual(session(result, 2).turns.map(r => [r.role, r.text]), [
    ['user', 'Repeat this'], ['assistant', 'Acknowledged'],
    ['user', 'Repeat this'], ['assistant', 'Acknowledged'],
  ]);
  assert.deepEqual(session(result, 3).turns.map(r => r.text), ['Event-only prompt', 'Event-only answer']);
  assert.equal(session(result, 3).title, 'Event-only prompt');
  f.write(36, [meta(36), event('user_message', 'Same quick prompt', START + 1),
    message('user', 'Same quick prompt', START + 2), event('user_message', 'Same quick prompt', START + 3)]);
  assert.equal(session(f.scan(), 36).turns.length, 2, 'an event-only repeat is not another copy of the earlier pair');
  const none = f.scan({ contextTurns: 0 });
  assert.equal(none.sessions.length, 3, 'context=0 does not hide metadata');
  assert(none.sessions.every(s => s.turns.length === 0), 'slice(-0) must not retain all messages');
});

test('task_started boundaries preserve equal human messages from different turns', (t) => {
  const f = owned(t);
  f.write(40, [meta(40), row('event_msg', { type: 'task_started', turn_id: 'one' }, START + 1),
    message('user', 'Equal text', START + 2),
    row('event_msg', { type: 'task_started', turn_id: 'two' }, START + 3),
    event('user_message', 'Equal text', START + 4),
    row('event_msg', { type: 'turn_started', turn_id: 'three' }, START + 5),
    message('user', 'Equal text', START + 6)]);
  const result = f.scan();
  assert.equal(session(result, 40).turns.length, 3);
  assert.deepEqual(session(result, 40).turns.map(r => r.at), [START + 2, START + 4, START + 6]);
});

test('updatedAt tracks real message/tool/terminal activity, not metadata or thinking', (t) => {
  const f = owned(t);
  f.write(41, [meta(41), message('user', 'Real activity', START), message('assistant', 'Real answer', END),
    row('turn_context', { cwd: '/metadata-only' }, END + 86400000),
    row('compacted', { message: 'Summary must not advance time' }, END + 172800000),
    row('event_msg', { type: 'token_count', info: {} }, END + 259200000),
    row('response_item', { type: 'reasoning', summary: [] }, END + 345600000),
    event('agent_reasoning', 'Private thinking', END + 432000000)]);
  f.write(42, [meta(42), message('user', 'Tool activity'),
    row('response_item', { type: 'function_call_output', call_id: 'tool', output: 'not replayed' }, END + 1000)]);
  f.write(43, [meta(43), message('user', 'Terminal activity'),
    row('event_msg', { type: 'task_complete', last_agent_message: null }, END + 2000)]);
  const result = f.scan();
  assert.equal(session(result, 41).updatedAt, END);
  assert.equal(session(result, 42).updatedAt, END + 1000);
  assert.equal(session(result, 43).updatedAt, END + 2000);
  assert.deepEqual(result.sessions.map(s => s.id), [id(43), id(42), id(41)]);
});

test('context limit uses recent display turns and clips text only after de-duplication', (t) => {
  const f = owned(t);
  const records = [meta(4), message('user', 'First title')];
  for (let n = 0; n < 20; n++) records.push(message(n % 2 ? 'assistant' : 'user', `Turn ${n}`, END + n));
  f.write(4, records);
  const defaults = session(f.scan(), 4);
  assert.equal(defaults.turns.length, 12);
  assert.equal(defaults.turns[0].text, 'Turn 8');
  assert.equal(defaults.title, 'First title');
  assert.deepEqual(session(f.scan({ contextTurns: 2 }), 4).turns.map(r => r.text), ['Turn 18', 'Turn 19']);
  f.write(5, [meta(5), message('user', 'IDE context\n## My request for Codex:\nA' + 'x'.repeat(1000)), message('assistant', 'z'.repeat(1500), END)]);
  const long = session(f.scan(), 5);
  assert.equal(long.title.length, 101);
  assert(long.turns.every(r => r.text.length <= 601));
  assert(long.turns[0].text.startsWith('A'));
});

test('excludes metadata-labelled children, attached threads and non-date subagent directories', (t) => {
  const f = owned(t);
  f.write(6, [meta(6), message('user', 'Root conversation')]);
  for (const [number, extra] of [
    [7, { source: { subagent: 'review' } }],
    [8, { source: { subagent: { thread_spawn: { parent_thread_id: id(6), depth: 1 } } } }],
    [9, { source: 'subagent_compact' }],
    [10, { parent_thread_id: id(6) }],
    [11, { thread_source: 'subagent' }],
    [12, { attached_thread: true, forked_from_id: id(6) }],
    [13, { source: { internal: 'memory_consolidation' } }],
  ]) f.write(number, [meta(number, extra), message('user', `Child ${number}`)]);
  f.write(14, [meta(14, { forked_from_id: id(6) }), message('user', 'Human-created independent fork')]);
  const childDir = path.join(f.home, 'sessions', '2026', '11', '30', 'subagents');
  fs.mkdirSync(childDir, { recursive: true });
  fs.writeFileSync(path.join(childDir, `rollout-child-${id(15)}.jsonl`), JSON.stringify(meta(15)) + '\n' + JSON.stringify(message('user', 'Nested child')));
  const unrelated = path.join(f.home, 'sessions', 'unknown-project');
  fs.mkdirSync(unrelated);
  fs.writeFileSync(path.join(unrelated, `rollout-other-${id(16)}.jsonl`), JSON.stringify(meta(16)) + '\n' + JSON.stringify(message('user', 'Not a known date tree')));
  assert.deepEqual(f.scan().sessions.map(s => s.id).sort(), [id(6), id(14)].sort());
});

test('archive is strictly opt-in, root-level legacy rollouts are readable, same ids merge before cap', (t) => {
  const f = owned(t);
  f.write(17, [meta(17), message('user', 'Active same id', END)], { flat: true });
  f.write(17, [meta(17), message('user', 'Older archived copy', START)], { archived: true, flat: true });
  f.write(18, [meta(18), message('user', 'Archive only', END + 1)], { archived: true });
  assert.deepEqual(f.scan().sessions.map(s => s.id), [id(17)]);
  const all = f.scan({}, { includeArchived: true });
  assert.equal(all.sessions.length, 2);
  assert.equal(session(all, 18).archived, true);
  assert(!session(all, 17).archived);
  assert.equal(session(all, 17).title, 'Active same id');
  assert.equal(f.scan({ maxSessions: 1 }, { includeArchived: true }).sessions[0].id, id(18));
});

test('root precedence is explicit config, CODEX_HOME, then mocked ~/.codex, with tilde support', (t) => {
  const f = owned(t);
  const envHome = path.join(f.root, 'environment-home');
  const defaultHome = path.join(f.root, '.codex');
  f.write(19, [meta(19), message('user', 'Explicit home')]);
  f.write(20, [meta(20), message('user', 'Environment home')], { homeDir: envHome });
  f.write(21, [meta(21), message('user', 'Default home')], { homeDir: defaultHome });
  t.mock.method(os, 'homedir', () => f.root);
  const original = process.env.CODEX_HOME;
  t.after(() => { if (original === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = original; });
  process.env.CODEX_HOME = envHome;
  assert.equal(scanCodex({ codexHome: f.home }).sessions[0].id, id(19));
  assert.equal(scanCodex().sessions[0].id, id(20));
  delete process.env.CODEX_HOME;
  assert.equal(scanCodex().sessions[0].id, id(21));
  assert.deepEqual(scanCodex({ codexHome: '~/.codex' }).roots, [defaultHome]);
});

test('malformed half-line is partial, while previous whole messages remain usable', (t) => {
  const f = owned(t);
  f.write(22, [meta(22), message('user', 'Valid prompt'), message('assistant', 'Last complete answer', END)], {
    suffix: '{"timestamp":"2026-11-30T08:48:19Z","type":"response_item","payload":',
  });
  const result = f.scan();
  assert.equal(result.sessions.length, 1);
  assert.equal(session(result, 22).turns.at(-1).text, 'Last complete answer');
  assert.equal(session(result, 22).partial, true);
  assert(codes(result).includes('partial'));
  assert(!codes(result).includes('empty'));
});

test('huge tool record is never fully read or replayed, bounded tail still supplies the last answer', (t) => {
  const f = owned(t);
  f.write(23, [
    meta(23), message('user', 'Large log first prompt'),
    row('response_item', { type: 'function_call_output', call_id: 'tool', output: 'TOOL-SECRET-' + 'x'.repeat(1024 * 1024) }, END + 999999),
    message('assistant', 'Tail answer after huge tool record', END),
  ]);
  let bytes = 0;
  const read = fs.readSync;
  t.mock.method(fs, 'readSync', (...args) => { const count = read(...args); bytes += count; return count; });
  const result = f.scan();
  assert(bytes <= 64 * 1024 + 256 * 1024 + 1, `bytes read: ${bytes}`);
  assert.equal(session(result, 23).title, 'Large log first prompt');
  assert.equal(session(result, 23).turns.at(-1).text, 'Tail answer after huge tool record');
  assert.equal(session(result, 23).updatedAt, END);
  assert.equal(session(result, 23).partial, true);
  assert(!JSON.stringify(result.sessions).includes('TOOL-SECRET'));
  assert(codes(result).includes('partial'));
});

test('overlapping head/tail allowance reads each record only once', (t) => {
  const f = owned(t);
  f.write(24, [meta(24), message('user', 'One first prompt'), ...Array.from({ length: 1300 }, () => row('event_msg', { type: 'token_count', filler: 'x'.repeat(100) })), message('assistant', 'One last answer', END)]);
  const result = f.scan();
  assert.equal(session(result, 24).turns.filter(r => r.text === 'One first prompt').length, 1);
  assert.equal(session(result, 24).turns.filter(r => r.text === 'One last answer').length, 1);
});

test('timestamps use ISO/ms, and only documented terminal-event seconds are converted', (t) => {
  const f = owned(t);
  const completedSeconds = Math.floor(END / 1000);
  f.write(25, [meta(25), { type: 'response_item', timestamp: START, payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Milliseconds' }] } }, {
    type: 'event_msg', payload: { type: 'task_complete', completed_at: completedSeconds, last_agent_message: 'Seconds-marked terminal answer' },
  }]);
  f.write(26, [meta(26), { type: 'response_item', timestamp: 1796030000, payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Numeric timestamp is milliseconds, never guessed' }] } }]);
  const result = f.scan();
  assert.equal(session(result, 25).turns[0].at, START);
  assert.equal(session(result, 25).turns[1].at, completedSeconds * 1000);
  assert.equal(session(result, 25).updatedAt, completedSeconds * 1000);
  assert.equal(session(result, 26).turns[0].at, 1796030000);
  assert.equal(session(result, 26).updatedAt, 1796030000);
});

test('missing, empty, malformed and actual I/O errors are distinguishable without leaking raw errors', (t) => {
  const f = owned(t);
  assert.deepEqual(f.scan().sessions, []);
  assert(codes(f.scan()).includes('missing'));
  fs.mkdirSync(path.join(f.home, 'sessions'), { recursive: true });
  assert.deepEqual(codes(f.scan()), ['empty']);
  f.write(27, [], { suffix: 'not valid JSON\n' });
  assert(codes(f.scan()).includes('partial'));
  assert(!codes(f.scan()).includes('empty'));
  const blockedHome = path.join(f.root, 'not-a-directory-home');
  fs.mkdirSync(blockedHome);
  fs.writeFileSync(path.join(blockedHome, 'sessions'), 'owned non-directory fixture');
  assert(codes(scanCodex({ codexHome: blockedHome })).includes('error'));
  const original = fs.opendirSync;
  t.mock.method(fs, 'opendirSync', (...args) => {
    if (args[0] === path.join(f.home, 'sessions')) throw Object.assign(new Error('RAW PRIVATE ERROR TEXT'), { code: 'EACCES' });
    return original(...args);
  });
  const failed = f.scan();
  assert.deepEqual(failed.sessions, []);
  assert(codes(failed).includes('error'));
  assert(!codes(failed).includes('empty'));
  assert(!JSON.stringify(failed).includes('RAW PRIVATE'));
});

test('file-read failures remain errors rather than successful empty scans', (t) => {
  const f = owned(t);
  f.write(28, [meta(28), message('user', 'Unreadable fixture')]);
  t.mock.method(fs, 'readSync', () => { throw Object.assign(new Error('secret original I/O text'), { code: 'EIO' }); });
  const result = f.scan();
  assert.deepEqual(result.sessions, []);
  assert(codes(result).includes('error'));
  assert(!codes(result).includes('empty'));
  assert(!JSON.stringify(result).includes('secret original'));
});

test('tool-only/meta-only logs do not become invented sessions; first metadata is canonical', (t) => {
  const f = owned(t);
  f.write(29, [meta(29), row('response_item', { type: 'function_call_output', call_id: 'x', output: 'Tool-only' })]);
  f.write(30, [meta(30)]);
  f.write(31, [meta(31), meta(32, { source: { subagent: 'review' }, cwd: '/fake' }), message('user', 'Canonical first metadata')]);
  const result = f.scan();
  assert.deepEqual(result.sessions.map(s => s.id), [id(31)]);
  assert.equal(result.sessions[0].cwd, 'D:\\owned\\workspace');
});

test('maxSessions defaults to 100 and is applied after latest-activity sorting', (t) => {
  const f = owned(t);
  for (let n = 100; n < 220; n++) f.write(n, [meta(n), message('user', `Session ${n}`, END + n)]);
  const defaults = f.scan();
  assert.equal(defaults.sessions.length, 100);
  assert.equal(defaults.sessions[0].id, id(219));
  assert(defaults.sessions.every((s, n, all) => !n || all[n - 1].updatedAt >= s.updatedAt));
  assert.equal(f.scan({ maxSessions: 1 }).sessions[0].id, id(219));
});

test('maxScanFiles is bounded and prioritizes known newest date directories', (t) => {
  const f = owned(t);
  f.write(33, [meta(33), message('user', 'Older date')], { day: '29' });
  f.write(34, [meta(34), message('user', 'Newest date', END)], { day: '30' });
  const result = f.scan({ maxScanFiles: 1 });
  assert.equal(result.sessions.length, 1);
  assert.equal(result.sessions[0].id, id(34));
  assert(codes(result).includes('partial'));
});

test('missing canonical metadata never invents identity/cwd and absent cwd is explicit', (t) => {
  const f = owned(t);
  f.write(37, [message('user', 'No session meta')]);
  f.write(38, [meta(38, { cwd: '' }), message('user', 'Cwd not known')]);
  const result = f.scan();
  assert.equal(result.sessions.length, 1);
  assert.equal(session(result, 38).cwd, '');
  assert(result.diagnostics.some(d => d.code === 'partial' && /session_meta/.test(d.message)));
  assert(result.diagnostics.some(d => d.code === 'partial' && /cwd/.test(d.message)));
});

test('directory-entry inventory remains bounded on huge or malformed directories', (t) => {
  const f = owned(t);
  const root = path.join(f.home, 'sessions');
  fs.mkdirSync(root, { recursive: true });
  let reads = 0, closed = false;
  t.mock.method(fs, 'opendirSync', () => ({
    readSync: () => {
      reads++;
      return { name: `irrelevant-${reads}`, isFile: () => true, isDirectory: () => false };
    },
    closeSync: () => { closed = true; },
  }));
  const result = f.scan();
  assert.equal(reads, 4096);
  assert(closed);
  assert.deepEqual(result.sessions, []);
  assert(codes(result).includes('partial'));
  assert(!codes(result).includes('empty'));
});

test('symlinked session root is not followed outside the selected store', (t) => {
  const f = owned(t);
  const external = path.join(f.root, 'external-owned');
  fs.mkdirSync(external);
  fs.writeFileSync(path.join(external, `rollout-linked-${id(39)}.jsonl`), JSON.stringify(meta(39)) + '\n' + JSON.stringify(message('user', 'Linked session')));
  fs.mkdirSync(f.home);
  fs.symlinkSync(external, path.join(f.home, 'sessions'), process.platform === 'win32' ? 'junction' : 'dir');
  const result = f.scan();
  assert.deepEqual(result.sessions, []);
  assert(codes(result).includes('partial'));
});

test('total read bytes remain bounded even with many individually huge rollout files', (t) => {
  const f = owned(t);
  const source = f.write(35, [meta(35), message('user', 'Many huge logs'), row('response_item', { type: 'function_call_output', output: 'x'.repeat(1024 * 1024), call_id: 'x' }), message('assistant', 'Bounded answer', END)]);
  for (let n = 0; n < 110; n++) fs.linkSync(source, path.join(path.dirname(source), `rollout-budget-${String(n).padStart(4, '0')}.jsonl`));
  const nativeRead = fs.readSync;
  let bytes = 0;
  t.mock.method(fs, 'readSync', (...args) => { const n = nativeRead(...args); bytes += n; return n; });
  const result = f.scan();
  assert(bytes <= 32 * 1024 * 1024, `global bytes read: ${bytes}`);
  assert(result.diagnostics.some(d => d.code === 'partial' && /total read byte/.test(d.message)));
  assert.equal(result.sessions.length, 1);
});
