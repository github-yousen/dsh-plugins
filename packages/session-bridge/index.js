import { normalizeConfig, APPS } from './config.js';
import { Config } from './schema.js';
import { createBridgeOperations, BridgeError } from './bridge.js';

export { Config };
export const name = 'session-bridge';
export const inject = ['connection', 'sessionController', 'sessions', 'sessionQuery', 'workspaceRegistry', 'tools'];
export const API_PATH = '/api/session-bridge';

function input(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BridgeError('Request must be a JSON object');
  if (value.app !== undefined && !APPS.includes(value.app)) throw new BridgeError('Unknown session source');
  if (value.id !== undefined && (typeof value.id !== 'string' || !value.id || value.id.length > 256)) throw new BridgeError('Invalid session id');
  if (value.query !== undefined && (typeof value.query !== 'string' || value.query.length > 200)) throw new BridgeError('Search query is too long');
  if (value.start !== undefined && typeof value.start !== 'boolean') throw new BridgeError('start must be a boolean');
  if (value.sessionId !== undefined && (typeof value.sessionId !== 'string' || !/^session-[a-zA-Z0-9-]{8,80}$/.test(value.sessionId))) throw new BridgeError('Invalid DSH session id');
  if (value.sessionIds !== undefined && (!Array.isArray(value.sessionIds) || value.sessionIds.length > 50 || value.sessionIds.some(x => typeof x !== 'string' || !/^session-[a-zA-Z0-9-]{8,80}$/.test(x)))) throw new BridgeError('Invalid DSH session id list');
  return value;
}
export function apply(ctx, config = {}) {
  const getConfig = () => normalizeConfig(config);
  const ops = createBridgeOperations(ctx, getConfig);
  async function dispatch(raw) {
    const args = input(raw);
    switch (args.action) {
      case 'list': return ops.list(args);
      case 'refresh': return ops.view();
      case 'preview':
        if (!args.app || !args.id) throw new BridgeError('app and id are required');
        return ops.preview(args);
      case 'bridge':
        if (!args.app || !args.id) throw new BridgeError('app and id are required');
        return ops.bridge(args);
      case 'attach':
        if (!args.sessionId) throw new BridgeError('sessionId is required');
        return ops.attach(args);
      case 'diagnose':
        return ops.diagnose(args);
      case 'pin':
        if (!args.sessionId) throw new BridgeError('sessionId is required');
        return ops.pin(args);
      case 'unpin':
        if (!args.sessionId) throw new BridgeError('sessionId is required');
        return ops.unpin(args);
      default: throw new BridgeError('Unknown session-bridge action');
    }
  }
  const disposeRoute = ctx.connection.fetch.register({
    path: API_PATH, methods: ['GET', 'POST'], requestBody: 'buffered',
    fetch: async request => {
      try {
        const body = request.method === 'GET' ? { action: 'refresh' } : JSON.parse(await request.text());
        const value = await dispatch(body);
        return Response.json({ ok: true, value }, { headers: { 'cache-control': 'no-store' } });
      } catch (error) {
        const known = error instanceof BridgeError;
        return Response.json({ ok: false, error: known ? error.message : 'Session bridge request failed',
          code: known ? error.code : 'session-bridge/internal' }, { status: known ? 400 : 500, headers: { 'cache-control': 'no-store' } });
      }
    },
  });
  ctx.effect(() => disposeRoute, 'session-bridge: authenticated API');
  const disposeTool = ctx.tools.register({
    name: 'session_bridge',
    description: 'List, search or preview local CodeBuddy, WorkBuddy, Codex and Claude Code conversations, or bridge one into a new DSH session with a bounded text excerpt. Bridging prepares the context and runs exactly one acknowledgement turn (the reply is only 已同步) so the session becomes visible in the sidebar; it will not analyze or continue the old work — the user asks their own question next. Pass start:false to skip even that turn (the session then stays blank and is hidden by the sidebar). Original tools and permissions are never replayed. Bridged sessions join the Workspace registered for their directory and are pinned to the top of that group.',
    parameters: { type: 'object', properties: {
      action: { type: 'string', enum: ['list', 'preview', 'bridge', 'attach', 'pin', 'unpin', 'diagnose'] },
      app: { type: 'string', enum: APPS }, id: { type: 'string' },
      query: { type: 'string', maxLength: 200 }, limit: { type: 'integer', minimum: 1, maximum: 300 },
      requestId: { type: 'string', description: 'Required for bridge; reuse the same id only when retrying that exact request' },
      start: { type: 'boolean', description: 'Default true: runs one acknowledgement turn (reply is exactly 已同步) so the session leaves the blank phase and appears in the sidebar. Set false to prepare context silently without any model call — such a session stays blank and the sidebar hides it until you open it.' },
      sessionId: { type: 'string', description: 'For attach/pin/unpin: the DSH session to act on' },
      sessionIds: { type: 'array', items: { type: 'string' }, maxItems: 50, description: 'For diagnose: DSH session ids to explain in the Host Session list' },
      workspaceId: { type: 'string', description: 'For diagnose: recompute which members the sidebar would show for this Workspace' },
    }, required: ['action'], additionalProperties: false },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }] },
    execute: async args => {
      try { return await dispatch(args); }
      catch (error) { return { ok: false, error: error instanceof BridgeError ? error.message : 'Session bridge request failed' }; }
    },
  });
  ctx.effect(() => disposeTool, 'session-bridge: agent tool');
  ctx.logger?.info?.('session-bridge ready (four read-only local sources)');
}
