import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { APP_NAMES, findSession, workspaceIssue, buildResumePrompt, bridgeView } from './data.js';

/** Compare workspace paths the way the registry canonicalizes them. */
function samePath(left, right) {
  const normalize = (value) => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return normalize(left) !== '' && normalize(left) === normalize(right);
}

/**
 * Find the Workspace registered for a directory. Creating a Session with a
 * `cwd` alone leaves it ungrouped in the sidebar, so bridging prefers the
 * registered Workspace identity whenever the source directory has one.
 */
export function workspaceFor(ctx, cwd) {
  const registry = ctx.get('workspaceRegistry');
  if (!registry?.list) return undefined;
  let canonical = '';
  try { canonical = fs.realpathSync.native(cwd); } catch { canonical = String(cwd || ''); }
  for (const workspace of registry.list()) {
    if (samePath(workspace?.path, cwd) || (canonical && samePath(workspace?.path, canonical))) return workspace;
  }
  return undefined;
}

export class BridgeError extends Error {
  constructor(message, code = 'session-bridge/invalid-request') { super(message); this.code = code; }
}
export function createBridgeOperations(ctx, getConfig) {
  const ongoing = new Map();
  const receipts = new Map();
  function lookup(app, id) {
    try { return findSession(getConfig(), app, id); }
    catch (e) { throw new BridgeError(e.message, 'session-bridge/not-found'); }
  }
  const list = ({ app, query = '', limit = 100 } = {}) => {
    const view = bridgeView(getConfig());
    const selected = app ? view.sources.filter(s => s.app === app) : view.sources;
    if (app && !selected.length) throw new BridgeError('Unknown session source');
    const q = String(query).trim().toLowerCase();
    return { generatedAt: view.generatedAt, sources: selected.map(source => ({
      ...source, sessions: source.sessions.filter(s => !q || [s.title, s.cwd, s.id].some(v => String(v || '').toLowerCase().includes(q)))
        .slice(0, Math.max(1, Math.min(300, Number(limit) || 100))).map(({ turns, ...s }) => ({ ...s, excerptMessages: turns.length, canBridge: !workspaceIssue({ ...s, turns }) })),
    })) };
  };
  const preview = ({ app, id }) => {
    const s = lookup(app, id);
    return { ...s, canBridge: !workspaceIssue(s), bridgeIssue: workspaceIssue(s) };
  };
  /**
   * Read a session header from the live store, falling back to persisted
   * metadata so a cold (not currently open) session can still be grouped.
   */
  async function sessionHeader(sessionId) {
    const live = ctx.get('sessions')?.get?.(sessionId);
    if (live?.header) return live.header;
    const query = ctx.get('sessionQuery');
    if (!query?.listSessions) return undefined;
    const records = await query.listSessions();
    return records?.find?.(r => r?.header?.id === sessionId)?.header;
  }

  /**
   * Register an already-created DSH session in the Workspace its directory
   * belongs to. Bridged sessions created before Workspace grouping existed, or
   * created by another client, stay ungrouped until someone attaches them.
   */
  async function attach({ sessionId }) {
    if (typeof sessionId !== 'string' || !/^session-[a-zA-Z0-9-]{8,80}$/.test(sessionId)) throw new BridgeError('Invalid DSH session id');
    const header = await sessionHeader(sessionId);
    if (!header?.cwd) throw new BridgeError('That DSH session has no recorded workspace', 'session-bridge/not-found');
    const workspace = workspaceFor(ctx, header.cwd);
    if (!workspace) throw new BridgeError('No Workspace is registered for that directory', 'session-bridge/not-found');
    if (workspace.sessionIds.includes(sessionId)) return { sessionId, workspace: { id: workspace.id, title: workspace.title }, alreadyGrouped: true };
    await workspace.attachSession(sessionId);
    return { sessionId, workspace: { id: workspace.id, title: workspace.title }, alreadyGrouped: false };
  }
  /**
   * Pin a DSH session so it surfaces at the top of its Workspace group
   * instead of being buried behind the sidebar's "show remaining" fold.
   * Bridged sessions carry their source app's activity time, which can be
   * older than the local sessions around them; pinning works around that.
   */
  async function pin({ sessionId }) {
    if (typeof sessionId !== 'string' || !/^session-[a-zA-Z0-9-]{8,80}$/.test(sessionId)) throw new BridgeError('Invalid DSH session id');
    const controller = ctx.get('sessionController');
    const registry = ctx.get('workspaceRegistry');
    if (!controller?.pinSession && !registry?.pinSession) throw new BridgeError('Pinning is not available in this Host', 'session-bridge/unavailable');
    const header = await sessionHeader(sessionId);
    if (!header) throw new BridgeError('That DSH session was not found', 'session-bridge/not-found');
    const pinned = controller?.pinSession
      ? await controller.pinSession({ sessionId })
      : await registry.pinSession(sessionId);
    const list = Array.isArray(pinned?.pinnedSessionIds) ? pinned.pinnedSessionIds : (registry?.pinnedSessionIds ?? []);
    return { sessionId, pinned: true, isPinned: list.includes(sessionId), pinnedCount: list.length };
  }
  async function unpin({ sessionId }) {
    if (typeof sessionId !== 'string' || !/^session-[a-zA-Z0-9-]{8,80}$/.test(sessionId)) throw new BridgeError('Invalid DSH session id');
    const controller = ctx.get('sessionController');
    const registry = ctx.get('workspaceRegistry');
    if (controller?.unpinSession) await controller.unpinSession({ sessionId });
    else if (registry?.unpinSession) await registry.unpinSession(sessionId);
    else throw new BridgeError('Unpinning is not available in this Host', 'session-bridge/unavailable');
    const list = registry?.pinnedSessionIds ?? [];
    return { sessionId, pinned: false, isPinned: list.includes(sessionId) };
  }
  /**
   * Report what the Host Session list actually contains for given ids
   * (workspace membership, blank phase, archive state, ordering key) so a
   * missing sidebar row can be traced to Host state versus a stale Client.
   */
  async function diagnose({ sessionIds = [], workspaceId } = {}) {
    const ids = Array.isArray(sessionIds) ? sessionIds.filter(x => typeof x === 'string') : [];
    const query = ctx.get('sessionQuery');
    const records = query?.listSessions ? await query.listSessions() : [];
    const registry = ctx.get('workspaceRegistry');
    const archived = new Set(registry?.archivedSessionIds ?? []);
    // The authoritative sidebar inputs are the Host Session list summaries:
    // `blank` sessions are hidden unless currently open, and archived ones are filtered.
    const controller = ctx.get('sessionController');
    let summaries = [];
    try {
      const value = controller?.list ? await controller.list({}) : undefined;
      summaries = value?.items ?? [];
    } catch { summaries = []; }
    const summaryById = new Map(summaries.map(item => [item.sessionId, item]));
    // Reproduce the Client's project-row projection: members of one Workspace,
    // filtered the way the sidebar filters, ordered by recency, then counted.
    const workspaceIdInput = typeof workspaceId === 'string' ? workspaceId : undefined;
    let projection;
    if (workspaceIdInput) {
      const entity = registry?.get?.(workspaceIdInput);
      if (!entity) projection = { workspaceId: workspaceIdInput, found: false };
      else {
        const members = [];
        const hidden = [];
        for (const id of entity.sessionIds) {
          const summary = summaryById.get(id);
          if (!summary) { hidden.push({ sessionId: id, reason: 'no-summary' }); continue; }
          if (summary.origin === 'subagent') { hidden.push({ sessionId: id, reason: 'subagent' }); continue; }
          if (summary.blank) { hidden.push({ sessionId: id, reason: 'blank' }); continue; }
          if (archived.has(id)) { hidden.push({ sessionId: id, reason: 'archived' }); continue; }
          members.push({ sessionId: id, updatedAt: summary.updatedAt });
        }
        members.sort((a, b) => b.updatedAt - a.updatedAt);
        projection = {
          workspaceId: workspaceIdInput, found: true, path: entity.path,
          registered: entity.sessionIds.length, visible: members.length,
          hiddenCount: hidden.length, hidden: hidden.slice(0, 12),
          order: members.slice(0, 8),
        };
      }
    }
    return {
      listed: records.length,
      summaries: summaries.length,
      ...projection === undefined ? {} : { projection },
      sessions: ids.map(id => {
        const record = records.find(r => r?.header?.id === id);
        const summary = summaryById.get(id);
        const workspaces = (registry?.list?.() ?? []).filter(w => w.sessionIds.includes(id)).map(w => ({ id: w.id, title: w.title }));
        if (!record) return { sessionId: id, listed: false, summaries: !!summary, workspaces, archived: archived.has(id) };
        const blank = summary?.blank ?? null;
        return {
          sessionId: id, listed: true, summaries: !!summary, cwd: record.header.cwd, createdAt: record.header.createdAt,
          attached: !!record.live, workspaces, archived: archived.has(id),
          blank,
          sidebarVisible: blank === false && !archived.has(id),
        };
      }),
    };
  }
  async function run({ app, id, requestId, start = true }) {
    if (typeof requestId !== 'string' || !/^[a-zA-Z0-9_.:-]{1,120}$/.test(requestId)) throw new BridgeError('A valid unique requestId is required');
    const key = `${app}:${id}:${requestId}`;
    if (ongoing.has(key)) return ongoing.get(key);
    if (receipts.has(key)) return receipts.get(key);
    if (receipts.size + ongoing.size >= 1000) throw new BridgeError('Bridge request capacity reached for this plugin lifetime', 'session-bridge/request-limit');
    const operation = (async () => {
      const session = lookup(app, id);
      const issue = workspaceIssue(session);
      if (issue) throw new BridgeError(issue, 'session-bridge/workspace-unavailable');
      const controller = ctx.get('sessionController');
      if (!controller?.create || !controller?.resolveAgent) throw new BridgeError('DSH session creation is not available', 'session-bridge/unavailable');
      const workspace = workspaceFor(ctx, session.cwd);
      const created = await controller.create(workspace ? { workspaceId: workspace.id } : { cwd: session.cwd });
      const sessionId = created?.sessionId;
      if (!sessionId) throw new BridgeError('DSH did not return a new session id', 'session-bridge/create-failed');
      const result = { sessionId, cwd: session.cwd, app, externalId: id, title: session.title, injected: false, started: false,
        workspace: workspace ? { id: workspace.id, title: workspace.title } : null };
      // Keep the receipt even after partial failure: a retried request must not create another session.
      receipts.set(key, result);
      if (controller.rename) {
        try { await controller.rename({ sessionId, title: `[${APP_NAMES[app]}] ${session.title.slice(0, 70)}` }); }
        catch { result.warning = 'Session created; its title could not be updated'; }
      }
      let resolved;
      try { resolved = await controller.resolveAgent(sessionId); }
      catch { result.error = 'Session created, but its agent could not be resolved'; return result; }
      const agent = resolved && !resolved.error ? resolved.agent : undefined;
      if (!agent) { result.error = 'Session created, but context injection is unavailable'; return result; }
      const message = Object.freeze({ id: `session-bridge-${randomUUID()}`, role: 'user',
        content: Object.freeze([Object.freeze({ type: 'text', text: buildResumePrompt(session) })]),
        source: Object.freeze({ kind: 'session-bridge', form: 'recall', app, externalId: id }) });
      try {
        if (start) {
          if (!agent.followup) throw new Error('followup unavailable');
          await agent.followup(message);
        } else {
          if (!agent.inject) throw new Error('inject unavailable');
          agent.inject(message);
        }
        result.started = !!start;
        const sessions = ctx.get('sessions');
        if (!sessions?.flush || !agent.session) throw new Error('Durability checkpoint unavailable');
        await sessions.flush(agent.session);
        result.injected = true;
        result.durable = true;
      } catch {
        result.error = 'Session created, but durable context preparation did not complete';
      }
      // A bridged session inherits its SOURCE app's activity time, which is often
      // older than the local sessions it lands beside. The sidebar folds those
      // behind "show remaining", so a freshly bridged conversation can look like
      // it was never created. Pinning keeps it at the top of its Workspace group
      // regardless of that inherited timestamp.
      try {
        const registry = ctx.get('workspaceRegistry');
        const pinner = controller.pinSession ? (id) => controller.pinSession({ sessionId: id })
          : registry?.pinSession ? (id) => registry.pinSession(id) : undefined;
        if (pinner) { await pinner(sessionId); result.pinned = true; }
      } catch { result.pinned = false; }
      // The sidebar hides a `blank` session unless it is the one currently open,
      // and `blank` clears only on a `turn/start` event. `start:false` deliberately
      // never wakes the agent, so such a session stays invisible in the list — it
      // looks like bridging did nothing. Report that state explicitly instead of
      // letting the user hunt for a row that the Host intentionally filters.
      if (!start) {
        result.sidebarVisible = false;
        result.sidebarNote = 'Prepared without starting a turn, so the session is still blank and the sidebar hides it until you open it or send a first message.';
      } else {
        result.sidebarVisible = true;
      }
      return result;
    })();
    ongoing.set(key, operation);
    try { return await operation; }
    finally { ongoing.delete(key); }
  }
  return { list, preview, bridge: run, attach, pin, unpin, diagnose, view: () => bridgeView(getConfig()) };
}
