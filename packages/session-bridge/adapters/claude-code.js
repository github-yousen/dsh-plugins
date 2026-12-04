/**
 * Read-only Claude Code transcript scanner (Node >= 24, ESM).
 *
 * Observed local format: projects/<slug>/<session UUID>.jsonl, with top-level
 * user/assistant, uuid, parentUuid, timestamp, cwd and sessionId fields;
 * summary/custom-title/last-prompt are metadata, not messages. Optional official
 * sessions-index.json entries supply a title or an explicit projectPath only.
 * Neither a slug nor an index fullPath is used to invent a cwd or open a file.
 *
 * The configured home or its dedicated projects root may be a junction.
 * Links below projects, nested agent logs, sidechains, tool results and generated
 * system/command text are excluded.
 * Whole-line reads are bounded to 64 KiB head + 256 KiB tail. A disconnected
 * tail is never joined to a possibly different branch in the head.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  text, clip, epoch, resolveHome, addDiagnostic, readJson, readJsonl,
  messageText, cleanUserText, cleanTitle, optionsOf, sortSessions,
} from '../lib/shared.js';

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const HEAD_BYTES = 64 * 1024;
const TAIL_BYTES = 256 * 1024;
const MAX_RECORD_BYTES = 256 * 1024;
const MAX_INDEX_BYTES = 256 * 1024;
const MAX_TURN_CHARS = 600;
const GENERATED_TAGS = [
  'system', 'thinking', 'tool_result', 'function_results', 'system-reminder',
  'local-command-caveat', 'local-command-stdout', 'local-command-stderr',
  'command-name', 'command-message', 'command-args', 'task-notification',
  'hook-feedback', 'hook-response', 'ide_opened_file', 'ide_selection',
];

function diagnose(diagnostics, code, file, message) {
  addDiagnostic(diagnostics, code, file, message);
}

/** Stream directory entries so non-session files cannot make discovery unbounded. */
function entries(dir, budget, diagnostics) {
  const out = [];
  let handle;
  try {
    handle = fs.opendirSync(dir);
    while (true) {
      const entry = handle.readSync();
      if (!entry) break;
      if (budget.remaining-- <= 0) {
        budget.limited = true;
        diagnose(diagnostics, 'scan-limit', dir, 'Directory discovery reached its bounded entry limit');
        break;
      }
      out.push(entry);
    }
  } catch (error) {
    diagnose(diagnostics, error?.code === 'ENOENT' ? 'missing' : 'read-error', dir,
      error?.code === 'ENOENT' ? 'Session directory does not exist' : 'Could not read the session directory');
  } finally {
    if (handle) try { handle.closeSync(); } catch { /* read-only close */ }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function ordinaryFile(file, diagnostics) {
  try {
    const stat = fs.lstatSync(file);
    return stat.isFile() && !stat.isSymbolicLink() ? stat : null;
  } catch (error) {
    diagnose(diagnostics, error?.code === 'ENOENT' ? 'missing' : 'read-error', file,
      'Could not inspect this session file');
    return null;
  }
}

function conversation(record) {
  if (!record || !['user', 'assistant'].includes(record.type) || record.isSidechain === true ||
      record.isMeta === true || record.isCompactSummary === true || record.isSummary === true) return false;
  const message = record.message;
  return message && typeof message === 'object' && !Array.isArray(message) &&
    (!message.role || message.role === record.type);
}

function conversationalText(record, oversized) {
  if (oversized || !conversation(record)) return '';
  let body = messageText(record.message.content);
  if (record.type === 'user') body = cleanUserText(body);
  for (const name of GENERATED_TAGS) {
    body = body.replace(new RegExp('<' + name + '\\b[^>]*>[\\s\\S]*?<\\/' + name + '>', 'gi'), '');
    // An incomplete generated wrapper must not leak its payload into a turn.
    body = body.replace(new RegExp('<' + name + '\\b[^>]*>[\\s\\S]*$', 'gi'), '');
  }
  return body.trim();
}

function explicitCwd(value) {
  const cwd = text(value).trim();
  return cwd && !/[\x00\r\n]/.test(cwd) ? cwd : '';
}

function indexEntries(file, diagnostics) {
  const index = readJson(file, MAX_INDEX_BYTES, diagnostics);
  const result = new Map();
  for (const row of Array.isArray(index?.entries) ? index.entries : []) {
    if (!row || typeof row !== 'object' || !UUID.test(text(row.sessionId))) continue;
    result.set(row.sessionId.toLowerCase(), row);
  }
  return result;
}

function branch(records, file, diagnostics) {
  const nodes = new Map();
  const unlinked = [];
  let hasParentLinks = false;
  for (const [order, record] of records.entries()) {
    const id = text(record.uuid).trim();
    const node = { record, order, id, parent: text(record.parentUuid).trim() };
    if (id) {
      // Repeated UUIDs are transcript copies/updates, not new turns. Keep the
      // last representation without replaying the same message more than once.
      nodes.set(id, node);
      if (Object.hasOwn(record, 'parentUuid')) hasParentLinks = true;
    } else if (conversation(record)) unlinked.push(node);
  }
  const chats = [...nodes.values()].filter(n => conversation(n.record)).sort((a, b) => a.order - b.order);
  if (!hasParentLinks || !chats.length) {
    return [...chats, ...unlinked].sort((a, b) => a.order - b.order);
  }

  let leaf = chats.at(-1);
  // last-prompt's leafUuid is an active-leaf pointer, never a replacement user
  // prompt. Continued descendants beat a stale pointer; a sibling does not.
  let explicit;
  for (const record of records) {
    if (record.type === 'last-prompt' && nodes.has(text(record.leafUuid))) {
      const candidate = nodes.get(record.leafUuid);
      if (conversation(candidate.record)) explicit = candidate;
    }
  }
  if (explicit) {
    leaf = explicit;
    for (const candidate of chats) {
      if (candidate.order <= leaf.order) continue;
      const seen = new Set();
      let cursor = candidate;
      while (cursor && !seen.has(cursor.id)) {
        if (cursor.id === explicit.id) { leaf = candidate; break; }
        seen.add(cursor.id);
        cursor = cursor.parent ? nodes.get(cursor.parent) : null;
      }
    }
  }

  const chain = [];
  const visited = new Set();
  let cursor = leaf;
  while (cursor) {
    if (visited.has(cursor.id)) {
      diagnose(diagnostics, 'partial-branch', file, 'A cyclic parent chain was stopped without replaying messages');
      break;
    }
    visited.add(cursor.id);
    chain.push(cursor);
    if (!cursor.parent) break;
    const parent = nodes.get(cursor.parent);
    if (!parent) {
      diagnose(diagnostics, 'partial-branch', file, 'An unavailable parent was not joined to another transcript branch');
      break;
    }
    cursor = parent;
  }
  if (unlinked.length) diagnose(diagnostics, 'partial-branch', file,
    'Unlinked messages were omitted from the selected parent chain');
  return chain.reverse();
}

function sessionFrom(file, id, row, limits, diagnostics) {
  const local = [];
  const digest = readJsonl(file, { headBytes: HEAD_BYTES, tailBytes: TAIL_BYTES, diagnostics: local });
  if (digest.truncated) diagnose(local, 'bounded-read', file,
    'Only bounded whole-line windows were read; middle records or over-limit lines may be omitted');
  const records = [];
  const oversized = new WeakSet();
  for (const record of digest.records) {
    if (record.isSidechain === true) continue;
    if (record.sessionId && text(record.sessionId).toLowerCase() !== id) {
      diagnose(local, 'partial-session-id', file, 'Records with a different explicit session ID were skipped');
      continue;
    }
    if (Buffer.byteLength(JSON.stringify(record), 'utf8') > MAX_RECORD_BYTES) {
      // Retain only its already-read linking metadata for branch traversal.
      oversized.add(record);
      diagnose(local, 'oversized-line', file, 'An over-limit record payload was omitted');
    }
    records.push(record);
  }
  const selected = branch(records, file, local);
  const chats = selected.map(node => ({ node, body: conversationalText(node.record, oversized.has(node.record)) }))
    .filter(item => item.body);
  const flush = () => {
    for (const item of local) diagnose(diagnostics, item.code, item.path, item.message);
  };
  if (!chats.length) {
    if (!local.some(item => ['missing', 'read-error'].includes(item.code))) {
      diagnose(local, 'empty', file, 'No readable conversational text was found; metadata is not a session');
    }
    flush();
    return null;
  }

  const chainIds = new Set(selected.map(node => node.id).filter(Boolean));
  let custom = '';
  let summary = '';
  for (const record of records) {
    if (oversized.has(record)) continue;
    if (record.type === 'custom-title') custom = text(record.customTitle).trim();
    if (record.type === 'summary' && (!record.leafUuid || chainIds.has(record.leafUuid))) {
      summary = text(record.summary).trim() || summary;
    }
  }
  const titles = [
    [custom, 'custom-title'], [summary, 'summary'],
    [text(row?.customTitle), 'session-index'], [text(row?.summary), 'session-index'],
    [text(row?.firstPrompt), 'session-index.firstPrompt'],
    [chats.find(item => item.node.record.type === 'user')?.body || '', 'first-user'],
  ];
  const title = titles.find(([value]) => cleanTitle(value) !== '(untitled)');
  let cwd = '';
  let cwdSource = '';
  for (const node of selected) {
    const value = explicitCwd(node.record.cwd);
    if (value) { cwd = value; cwdSource = 'record'; }
  }
  if (!cwd) {
    cwd = explicitCwd(row?.projectPath) || explicitCwd(row?.cwd);
    if (cwd) cwdSource = 'session-index';
  }
  if (!cwd) {
    const known = new Set(records.map(record => explicitCwd(record.cwd)).filter(Boolean));
    if (known.size === 1) { cwd = [...known][0]; cwdSource = 'unambiguous-record'; }
  }
  const at = item => epoch(item.node.record.timestamp);
  const updatedAt = chats.reduce((latest, item) => Math.max(latest, at(item)), 0);
  const recent = limits.contextTurns === 0 ? [] : chats.slice(-limits.contextTurns);
  const session = {
    id, app: 'claude-code', title: title ? cleanTitle(title[0]) : '(untitled)', cwd,
    updatedAt: updatedAt || digest.mtime,
    turns: recent.map(item => ({ role: item.node.record.type, text: clip(item.body, MAX_TURN_CHARS), at: at(item) })),
    source: 'Claude Code JSONL', sourcePath: file, titleSource: title?.[1] || 'untitled', cwdSource,
    timestampSource: updatedAt ? 'message' : 'mtime-fallback',
    timestampIncomplete: chats.some(item => !at(item)),
    partial: digest.truncated || local.some(item => item.code !== 'empty'), size: digest.size,
    contextLimited: chats.length > limits.contextTurns,
    textTruncated: recent.some(item => clip(item.body, MAX_TURN_CHARS).endsWith('…') && item.body.length > MAX_TURN_CHARS),
  };
  flush();
  return session;
}

export function scanClaudeCode(config = {}, options = {}) {
  const limits = optionsOf(options && typeof options === 'object' ? options : {});
  const home = resolveHome(config?.claudeHome, 'CLAUDE_CONFIG_DIR', '.claude');
  const projects = path.join(home, 'projects');
  const diagnostics = [];
  const sessions = [];
  const budget = { remaining: Math.max(1024, limits.maxScanFiles * 4), limited: false };
  let resolvedProjects = '';
  try {
    // This exact, dedicated source root is explicitly authorized. Installations
    // may relocate it using a junction; no links *below* it are followed.
    const stat = fs.statSync(projects);
    if (!stat.isDirectory()) {
      diagnose(diagnostics, 'read-error', projects, 'The projects source root is not a directory');
      return { sessions, diagnostics, roots: [home] };
    }
    resolvedProjects = fs.realpathSync(projects);
  } catch (error) {
    diagnose(diagnostics, error?.code === 'ENOENT' ? 'missing' : 'read-error', projects,
      error?.code === 'ENOENT' ? 'Claude Code projects directory does not exist' : 'Could not inspect the projects directory');
    return { sessions, diagnostics, roots: [home] };
  }
  let scanned = 0;
  outer: for (const project of entries(projects, budget, diagnostics)) {
    if (!project.isDirectory() || project.isSymbolicLink() || ['subagents', 'sidechain'].includes(project.name)) continue;
    const directory = path.join(projects, project.name);
    const files = entries(directory, budget, diagnostics);
    const candidates = files.filter(entry => entry.isFile() && !entry.isSymbolicLink() &&
      entry.name.toLowerCase().endsWith('.jsonl') && UUID.test(entry.name.slice(0, -6)));
    if (!candidates.length) continue;
    const indexFile = files.find(entry => entry.name === 'sessions-index.json' && entry.isFile() && !entry.isSymbolicLink());
    const index = indexFile ? indexEntries(path.join(directory, indexFile.name), diagnostics) : new Map();
    for (const entry of candidates) {
      if (scanned >= limits.maxScanFiles) {
        diagnose(diagnostics, 'scan-limit', projects, 'Session discovery reached maxScanFiles; later files were not read');
        break outer;
      }
      scanned++;
      const file = path.join(directory, entry.name);
      if (!ordinaryFile(file, diagnostics)) continue;
      const id = entry.name.slice(0, -6).toLowerCase();
      const row = index.get(id);
      if (row?.isSidechain === true) continue;
      const session = sessionFrom(file, id, row, limits, diagnostics);
      if (session) {
        session.resolvedSourcePath = path.join(resolvedProjects, project.name, entry.name);
        session.sourceRootLinked = resolvedProjects !== path.resolve(projects);
        sessions.push(session);
      }
    }
    if (budget.limited) break;
  }
  if (!sessions.length && !diagnostics.some(item => ['missing', 'read-error'].includes(item.code))) {
    diagnose(diagnostics, 'empty', projects, 'No readable Claude Code sessions were found in the bounded scan');
  }
  return { sessions: sortSessions(sessions, limits.maxSessions), diagnostics, roots: [home] };
}
