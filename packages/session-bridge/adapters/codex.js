/**
 * Read-only Codex rollout adapter. No config/auth/history files are inspected.
 *
 * Verified upstream formats (not inferred from a marketing description):
 * - rust-v0.65.0/codex-rs/protocol/src/protocol.rs: RolloutLine is a timestamp
 *   plus a flattened {type, payload}; SessionMeta and legacy message events.
 * - rust-v0.65.0/codex-rs/protocol/src/models.rs: response_item/message contains
 *   role and input_text/output_text parts; reasoning/tool variants are separate.
 * - rust-v0.65.0/codex-rs/core/src/rollout/{recorder,mod}.rs: sessions/YYYY/MM/DD/
 *   rollout-*.jsonl, archived_sessions, and the first SessionMeta is canonical.
 * - main/codex-rs/rollout/src/session_index.rs: append-only
 *   {id, thread_name, updated_at}; the last nonempty name wins.
 * - main/codex-rs/protocol/src/protocol.rs: source.subagent/thread_spawn,
 *   parent_thread_id, attached_thread, context tags, and completed_at seconds.
 * Public repository: https://github.com/openai/codex
 *
 * Numeric RolloutLine.timestamp values are milliseconds, like the shared API;
 * official timestamps are RFC3339. Only terminal events' documented completed_at
 * fields are interpreted as seconds. File names never supply an assumed time/cwd.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  text, clip, epoch, resolveHome, addDiagnostic, readJsonl,
  messageText, cleanUserText, cleanTitle, optionsOf, sortSessions,
} from '../lib/shared.js';

const HEAD_BYTES = 64 * 1024;
const TAIL_BYTES = 256 * 1024;
const MAX_READ_BYTES = 32 * 1024 * 1024;
const MAX_DIRECTORIES = 4096;
const MAX_DIRECTORY_ENTRIES = 20000;
const MAX_ENTRIES_PER_DIRECTORY = 4096;
const DATE_PARTS = [/^\d{4}$/, /^(?:0[1-9]|1[0-2])$/, /^(?:0[1-9]|[12]\d|3[01])$/];
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const TERMINAL_EVENTS = new Set(['task_complete', 'turn_complete', 'turn_aborted']);
const RESPONSE_TOOLS = new Set([
  'function_call', 'function_call_output', 'local_shell_call',
  'custom_tool_call', 'custom_tool_call_output', 'web_search_call',
]);
const EVENT_TOOLS = new Set([
  'exec_command_begin', 'exec_command_end', 'mcp_tool_call_begin', 'mcp_tool_call_end',
  'apply_patch_begin', 'apply_patch_end',
]);
const CONTEXT_TAGS = [
  'user_instructions', 'environment_context', 'environments_instructions',
  'apps_instructions', 'catalog_apps_instructions', 'skills_instructions',
  'plugins_instructions', 'collaboration_mode', 'multi_agent_mode',
  'realtime_conversation', 'context_window', 'context_window_guidance',
];

const object = (v) => v && typeof v === 'object' && !Array.isArray(v);
const sessionId = (v) => {
  const id = text(v).trim();
  return !id || id.length > 128 || /[\u0000-\u001f\u007f]/.test(id) ? ''
    : UUID.test(id) ? id.toLowerCase() : id;
};

function diagnostic(diagnostics, code, file, message) {
  // Repeated limits/errors remain visible without thousands of file-path rows.
  if (diagnostics.some(d => d.code === code && d.message === message)) return;
  if (diagnostics.length >= 20 && code === 'error' && !diagnostics.some(d => d.code === 'error')) {
    diagnostics.pop(); // An actual I/O failure must not be hidden by limit warnings.
  }
  addDiagnostic(diagnostics, code, file, message);
}

function fileStat(file, diagnostics, optional = false) {
  try {
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) {
      diagnostic(diagnostics, 'partial', file, 'Symlinked Codex session paths were not followed');
      return null;
    }
    return stat;
  } catch (error) {
    if (optional && error.code === 'ENOENT') return null;
    diagnostic(diagnostics, error.code === 'ENOENT' ? 'missing' : 'error', file,
      error.code === 'ENOENT' ? 'Codex session path does not exist' : 'Could not inspect a Codex session path');
    return null;
  }
}

function directoryEntries(dir, state, diagnostics) {
  if (state.directories >= MAX_DIRECTORIES || state.entries >= MAX_DIRECTORY_ENTRIES) {
    diagnostic(diagnostics, 'partial', dir, 'Codex directory/entry scan limit was reached');
    state.stopped = true;
    return [];
  }
  const stat = fileStat(dir, diagnostics);
  if (!stat) return [];
  if (!stat.isDirectory()) {
    diagnostic(diagnostics, 'error', dir, 'Codex session directory is not a directory');
    return [];
  }
  let handle;
  const entries = [];
  try {
    state.directories++;
    handle = fs.opendirSync(dir, { bufferSize: 32 });
    while (entries.length < MAX_ENTRIES_PER_DIRECTORY && state.entries < MAX_DIRECTORY_ENTRIES) {
      const entry = handle.readSync();
      if (!entry) return entries;
      state.entries++;
      entries.push(entry);
    }
    diagnostic(diagnostics, 'partial', dir, 'Codex directory/entry scan limit was reached');
    if (state.entries >= MAX_DIRECTORY_ENTRIES) state.stopped = true;
  } catch (error) {
    diagnostic(diagnostics, error.code === 'ENOENT' ? 'missing' : 'error', dir,
      error.code === 'ENOENT' ? 'Codex session directory disappeared during scanning' : 'Could not read a Codex session directory');
  } finally {
    if (handle) {
      try { handle.closeSync(); }
      catch { diagnostic(diagnostics, 'error', dir, 'Could not close a Codex session directory reader'); }
    }
  }
  return entries;
}

function inventory(root, archived, limits, state, diagnostics) {
  const visit = (dir, depth) => {
    if (state.stopped) return;
    const entries = directoryEntries(dir, state, diagnostics);
    // Known date trees only, newest dates first. Do not descend into subagents,
    // arbitrary folders, symlinks/junctions, config directories, or credentials.
    const directories = depth < 3 ? entries.filter(e => e.isDirectory() && DATE_PARTS[depth].test(e.name)) : [];
    directories.sort((a, b) => b.name.localeCompare(a.name));
    for (const entry of directories) visit(path.join(dir, entry.name), depth + 1);
    if (state.stopped || (depth !== 0 && depth !== 3)) return;
    const files = entries.filter(e => e.isFile() && /^rollout-.+\.jsonl$/.test(e.name));
    files.sort((a, b) => b.name.localeCompare(a.name));
    for (const entry of files) {
      if (state.files.length >= limits.maxScanFiles) {
        diagnostic(diagnostics, 'partial', root, 'Codex rollout file scan limit was reached');
        state.stopped = true;
        return;
      }
      const file = path.join(dir, entry.name);
      const stat = fileStat(file, diagnostics);
      if (!stat) continue;
      if (!stat.isFile()) {
        diagnostic(diagnostics, 'error', file, 'Codex rollout path is not a regular file');
        continue;
      }
      state.files.push({ file, archived, size: stat.size, mtime: stat.mtimeMs });
    }
  };
  visit(root, 0);
}

function boundedRecords(entry, state, diagnostics, headLimit = HEAD_BYTES, tailLimit = TAIL_BYTES) {
  // Reserve fixed requested windows, including the optional newline prefix.
  // A file growing between inventory and reading cannot expand this byte budget.
  const headBytes = Math.min(entry.size, headLimit);
  const tailBytes = Math.min(Math.max(0, entry.size - headBytes), tailLimit);
  const reserved = headBytes + tailBytes + (tailBytes ? 1 : 0);
  if (state.readBytes + reserved > MAX_READ_BYTES) {
    diagnostic(diagnostics, 'partial', entry.file, 'Codex total read byte limit was reached');
    state.byteLimit = true;
    return null;
  }
  state.readBytes += reserved;
  const rawDiagnostics = [];
  const result = readJsonl(entry.file, { headBytes, tailBytes, diagnostics: rawDiagnostics });
  let failed = false;
  for (const item of rawDiagnostics) {
    const code = item.code === 'missing' ? 'missing'
      : item.code === 'read-error' ? 'error' : 'partial';
    if (code === 'missing' || code === 'error') failed = true;
    diagnostic(diagnostics, code, entry.file,
      code === 'partial' ? 'Incomplete or invalid Codex JSONL records were skipped'
        : 'Could not read a Codex session file');
  }
  if (failed) return null;
  if (!result.mtime && !result.size) {
    diagnostic(diagnostics, 'error', entry.file, 'Codex session file was not readable as a regular file');
    return null;
  }
  if (result.truncated) {
    diagnostic(diagnostics, 'partial', entry.file, 'Codex log excerpt is limited to whole records in bounded head/tail windows');
  }
  return { ...result, partial: result.truncated || rawDiagnostics.some(d => d.code === 'partial-jsonl') };
}

function titleIndex(home, state, diagnostics) {
  const file = path.join(home, 'session_index.jsonl');
  const stat = fileStat(file, diagnostics, true);
  const names = new Map();
  if (!stat) return names;
  if (!stat.isFile()) {
    diagnostic(diagnostics, 'error', file, 'Codex session index is not a regular file');
    return names;
  }
  if (!stat.size) return names;
  const data = boundedRecords({ file, size: stat.size }, state, diagnostics, 32 * 1024, TAIL_BYTES);
  for (const row of data?.records || []) {
    const id = sessionId(row.id);
    const name = text(row.thread_name).trim();
    if (id && name) names.set(id, name); // Physical append order, not clock order.
  }
  return names;
}

function isChild(meta) {
  const source = meta.source;
  return (object(source) && (Object.hasOwn(source, 'subagent') || Object.hasOwn(source, 'internal')))
    || /^subagent(?:[_-]|$)/i.test(text(source))
    || ['subagent', 'guardian_review', 'memory_consolidation'].includes(text(meta.thread_source))
    || !!text(meta.parent_thread_id).trim() || meta.attached_thread === true;
}

function userText(value) {
  let body = text(value);
  const prefix = '## My request for Codex:';
  const prefixAt = body.indexOf(prefix);
  if (prefixAt >= 0) body = body.slice(prefixAt + prefix.length);
  body = cleanUserText(body);
  for (const tag of CONTEXT_TAGS) {
    body = body.replace(new RegExp('<' + tag + '\\b[^>]*>[\\s\\S]*?<\\/' + tag + '>', 'gi'), '');
  }
  if (/^# AGENTS\.md instructions for[^\r\n]*(?:\r?\n|$)/i.test(body)) {
    body = body.replace(/^# AGENTS\.md instructions for[^\r\n]*(?:\r?\n|$)/i, '')
      .replace(/<INSTRUCTIONS\b[^>]*>[\s\S]*?<\/INSTRUCTIONS>/gi, '');
  }
  return body.trim();
}

function secondsToMs(value) {
  const number = typeof value === 'number' ? value
    : typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : 0;
  return Number.isFinite(number) && number > 0 && number <= 8.64e12 ? number * 1000 : 0;
}

function terminalAt(payload) {
  return TERMINAL_EVENTS.has(payload.type) ? secondsToMs(payload.completed_at) : 0;
}

function candidate(row) {
  const payload = row.payload;
  if (!object(payload)) return null;
  let role, body, origin;
  if (row.type === 'response_item' && payload.type === 'message' && ['user', 'assistant'].includes(payload.role)) {
    if ([payload.channel, payload.phase].some(value => ['analysis', 'reasoning'].includes(value))) return null;
    if (payload.role === 'assistant' && text(payload.recipient) && !['all', 'user'].includes(payload.recipient)) return null;
    role = payload.role;
    body = messageText(payload.content);
    origin = 'response';
  } else if (row.type === 'event_msg' && ['user_message', 'agent_message'].includes(payload.type)) {
    if ([payload.channel, payload.phase].some(value => ['analysis', 'reasoning'].includes(value))) return null;
    role = payload.type === 'user_message' ? 'user' : 'assistant';
    body = text(payload.message);
    origin = 'event';
  } else if (row.type === 'event_msg' && ['task_complete', 'turn_complete'].includes(payload.type)) {
    role = 'assistant';
    body = text(payload.last_agent_message);
    origin = 'complete';
  } else return null;
  body = role === 'user' ? userText(body) : body.trim();
  if (!body) return null;
  return { role, text: body, at: epoch(row.timestamp) || terminalAt(payload) || null, origin };
}

function conversation(entry, data, names, limits, diagnostics) {
  if (!data.size) {
    diagnostic(diagnostics, 'empty', entry.file, 'Codex rollout file is empty');
    return null;
  }
  const firstMeta = data.records.find(row => row.type === 'session_meta');
  if (!object(firstMeta?.payload) || !sessionId(firstMeta.payload.id)) {
    diagnostic(diagnostics, 'partial', entry.file, 'Codex rollout lacks a usable canonical session_meta record');
    return null; // Do not invent an identity/cwd from a path or a tool-only log.
  }
  const meta = firstMeta.payload;
  if (isChild(meta)) return null;
  const id = sessionId(meta.id);
  const turns = [];
  let firstUser = '', updatedAt = 0, boundary = 0;
  for (const row of data.records) {
    if (row.type === 'session_meta') continue;
    if (row.type === 'event_msg' && ['task_started', 'turn_started'].includes(row.payload?.type)) boundary++;
    const turn = candidate(row);
    const activity = turn || (row.type === 'response_item' && RESPONSE_TOOLS.has(row.payload?.type))
      || (row.type === 'event_msg' && (EVENT_TOOLS.has(row.payload?.type) || TERMINAL_EVENTS.has(row.payload?.type)));
    if (activity) updatedAt = Math.max(updatedAt, epoch(row.timestamp), object(row.payload) ? terminalAt(row.payload) : 0);
    if (!turn) continue;
    if (turn.role === 'user' && !firstUser) firstUser = turn.text;
    const last = turns.at(-1);
    // Legacy event_msg and response_item often describe the very same message.
    // Coalesce only neighboring display messages from different representations;
    // never collapse repeated messages from the same stream or different turns.
    const duplicate = last && !last.origins.has(turn.origin) && last.boundary === boundary
      && last.role === turn.role && last.text === turn.text
      && (!last.at || !turn.at || Math.abs(last.at - turn.at) <= 30000);
    if (duplicate) {
      last.origins.add(turn.origin);
      if (turn.origin === 'response') Object.assign(last, turn);
    } else turns.push({ ...turn, boundary, origins: new Set([turn.origin]) });
  }
  if (!turns.length) return null;
  if (!text(meta.cwd)) diagnostic(diagnostics, 'partial', entry.file, 'Codex session cwd is absent; no cwd was inferred');
  return {
    id, app: 'codex', title: cleanTitle(names.get(id) || firstUser), cwd: text(meta.cwd),
    updatedAt: updatedAt || epoch(meta.timestamp) || epoch(firstMeta.timestamp) || data.mtime,
    turns: (limits.contextTurns ? turns.slice(-limits.contextTurns) : [])
      .map(({ role, text: value, at }) => ({ role, text: clip(value, 600), at })),
    source: entry.file,
    ...(data.partial || !text(meta.cwd) ? { partial: true } : {}),
    ...(text(meta.source) ? { sessionSource: clip(meta.source, 80) } : {}),
    ...(entry.archived ? { archived: true } : {}),
  };
}

/** Synchronous, bounded read-only inventory; callers may also await its result. */
export function scanCodex(config = {}, options = {}) {
  config = object(config) ? config : {};
  const limits = optionsOf(object(options) ? options : {});
  const home = resolveHome(config.codexHome, 'CODEX_HOME', '.codex');
  const diagnostics = [];
  const state = { files: [], directories: 0, entries: 0, readBytes: 0, stopped: false, byteLimit: false };
  inventory(path.join(home, 'sessions'), false, limits, state, diagnostics);
  if (config.includeArchived === true) inventory(path.join(home, 'archived_sessions'), true, limits, state, diagnostics);
  const sessions = [];
  if (state.files.length) {
    state.files.sort((a, b) => b.mtime - a.mtime || Number(a.archived) - Number(b.archived) || a.file.localeCompare(b.file));
    const names = titleIndex(home, state, diagnostics);
    for (const entry of state.files) {
      const data = boundedRecords(entry, state, diagnostics);
      if (state.byteLimit) break;
      if (!data) continue;
      const session = conversation(entry, data, names, limits, diagnostics);
      if (session) sessions.push(session);
    }
  }
  if (!sessions.length && !diagnostics.some(d => ['missing', 'error', 'partial'].includes(d.code))) {
    diagnostic(diagnostics, 'empty', home, 'No human/assistant Codex sessions were found in the selected session directories');
  }
  return { sessions: sortSessions(sessions, limits.maxSessions), diagnostics, roots: [home] };
}
