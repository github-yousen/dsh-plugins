import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const text = (v) => typeof v === 'string' ? v : '';
export function clip(v, max = 600) {
  const s = text(v).replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max) + '…' : s;
}
export function epoch(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : 0;
  if (typeof v !== 'string' || !v.trim()) return 0;
  const n = Number(v);
  if (Number.isFinite(n) && n > 0) return n;
  const parsed = Date.parse(v);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}
export function resolveHome(explicit, envName, defaultName) {
  let p = text(explicit).trim() || text(process.env[envName]).trim() || path.join(os.homedir(), defaultName);
  if (p === '~') p = os.homedir();
  else if (/^~[\\/]/.test(p)) p = path.join(os.homedir(), p.slice(2));
  return path.resolve(p);
}
export function addDiagnostic(diagnostics, code, file, message) {
  if (!Array.isArray(diagnostics) || diagnostics.length >= 20) return;
  // Diagnostics never include content, credentials, or a raw exception message.
  diagnostics.push({ code, path: file, message: message || code });
}
export function readJson(file, maxBytes = 1024 * 1024, diagnostics = []) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return null;
    if (stat.size > maxBytes) {
      addDiagnostic(diagnostics, 'oversized', file, 'JSON file exceeds the read limit');
      return null;
    }
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    if (e.code !== 'ENOENT') addDiagnostic(diagnostics, e instanceof SyntaxError ? 'invalid-json' : 'read-error', file, 'Could not read this JSON file');
    return null;
  }
}
export function listDir(dir, diagnostics = []) {
  try { return fs.readdirSync(dir, { withFileTypes: true }); }
  catch (e) {
    addDiagnostic(diagnostics, e.code === 'ENOENT' ? 'missing' : 'read-error', dir,
      e.code === 'ENOENT' ? 'Session directory does not exist' : 'Could not read the session directory');
    return [];
  }
}

/** Read only whole JSONL records in bounded windows, never full multi-MiB logs. */
export function readJsonl(file, options = {}) {
  const { headBytes = 64 * 1024, tailBytes = 256 * 1024, diagnostics = [] } = options;
  let fd;
  let badRecords = 0;
  try {
    fd = fs.openSync(file, 'r');
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return { records: [], mtime: 0, size: 0, truncated: false };
    const head = Math.min(Math.max(0, headBytes), stat.size);
    const tail = Math.min(Math.max(0, tailBytes), stat.size);
    const windows = stat.size <= head + tail ? [[0, stat.size]]
      : [[0, head], [stat.size - tail, tail]];
    const records = [];
    for (const [start, length] of windows) {
      if (!length) continue;
      const prefix = start > 0 ? 1 : 0;
      const b = Buffer.alloc(length + prefix);
      const count = fs.readSync(fd, b, 0, b.length, start - prefix);
      let data = b.subarray(prefix, count).toString('utf8');
      if (prefix && b[0] !== 10) {
        const nl = data.indexOf('\n');
        data = nl < 0 ? '' : data.slice(nl + 1);
      }
      if (start - prefix + count < stat.size) data = data.slice(0, data.lastIndexOf('\n') + 1);
      for (const line of data.split('\n')) {
        if (!line.trim()) continue;
        try {
          const record = JSON.parse(line.replace(/^\uFEFF/, ''));
          if (record && typeof record === 'object' && !Array.isArray(record)) records.push(record);
        } catch { badRecords++; }
      }
    }
    if (badRecords) addDiagnostic(diagnostics, 'partial-jsonl', file, 'Incomplete or invalid records were skipped');
    return { records, mtime: stat.mtimeMs, size: stat.size, truncated: stat.size > head + tail };
  } catch (e) {
    addDiagnostic(diagnostics, e.code === 'ENOENT' ? 'missing' : 'read-error', file, 'Could not read this session log');
    return { records: [], mtime: 0, size: 0, truncated: false };
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { /* read-only close */ }
  }
}
export function messageText(content) {
  if (typeof content === 'string') return content;
  return (Array.isArray(content) ? content : []).filter(p => p &&
    ['text', 'input_text', 'output_text'].includes(p.type)).map(p => text(p.text)).join('\n');
}
export function cleanUserText(v) {
  let s = text(v);
  const queries = [...s.matchAll(/<user_query>([\s\S]*?)<\/user_query>/gi)];
  if (queries.length) s = queries.at(-1)[1];
  for (const name of ['additional_data', 'manually_attached_skills', 'rules', 'user_info', 'environment_details', 'system-reminder', 'identity_context', 'local-command-caveat', 'local-command-stdout']) {
    s = s.replace(new RegExp('<' + name + '\\b[^>]*>[\\s\\S]*?<\\/' + name + '>', 'gi'), '');
  }
  return s.trim();
}
export function cleanTitle(v) {
  return clip(cleanUserText(v).replace(/@(?:image|file):\S*/gi, '').replace(/@图:\S*/g, ''), 100) || '(untitled)';
}
export function optionsOf(options = {}) {
  const number = (v, fallback, min, max) => typeof v === 'number' && Number.isFinite(v)
    ? Math.max(min, Math.min(max, Math.floor(v))) : fallback;
  return {
    maxSessions: number(options.maxSessions, 100, 1, 300),
    contextTurns: number(options.contextTurns, 12, 0, 40),
    maxScanFiles: number(options.maxScanFiles, 2000, 1, 10000),
  };
}
export function sortSessions(sessions, maxSessions = 100) {
  const byId = new Map();
  for (const s of sessions) {
    if (!s?.id) continue;
    const key = `${s.app}:${s.id}`;
    const old = byId.get(key);
    if (!old || (s.updatedAt || 0) > (old.updatedAt || 0)) byId.set(key, s);
  }
  return [...byId.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0) || a.id.localeCompare(b.id)).slice(0, maxSessions);
}
