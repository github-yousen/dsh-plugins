/** Host half of the Superagent Lite bundle. */
import { Engine, UserError } from './engine.js';

export const inject = ['sessionController', 'sessionPersistence', 'webServer', 'workingDirectory', 'tools', 'agents'];

// Config is intentionally not exported: this local bundle has no external
// dependencies, so the Loader passes the patch's `config` straight to `apply`.
// Tunables: stateDir (empty -> $DSH_HOME/superagent-lite), maxWorkers.

const API = '/superagent-lite/api/';

function json(res, status, value) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(value));
}

async function readBody(req, maxBytes = 128 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > maxBytes) throw new UserError('请求体过大', 'too-large', 413);
    chunks.push(bytes);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) ?? {}; }
  catch { throw new UserError('请求体不是合法 JSON', 'bad-json'); }
}

function sameOrigin(req) {
  const host = req.headers?.host || '';
  const origin = req.headers?.origin;
  if (origin && origin !== `http://${host}` && origin !== `https://${host}`) return false;
  return req.headers?.['x-superagent-request'] === '1';
}

export async function apply(ctx, config = {}) {
  const engine = new Engine(ctx, config);
  await engine.start();
  ctx.effect(() => engine.install(), 'superagent-lite: worker events');
  ctx.effect(() => () => engine.stop(), 'superagent-lite: engine');

  // Management API. The Web panel calls it; a Router Session may call it too.
  const disposeRoute = ctx.webServer.register({
    kind: 'prefix',
    path: '/superagent-lite',
    handler: async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (!url.pathname.startsWith(API)) { res.writeHead(404); res.end(); return; }
      if (!sameOrigin(req)) { json(res, 403, { error: 'Same-origin Superagent request required' }); return; }
      try {
        const parts = url.pathname.slice(API.length).split('/').filter(Boolean);
        const [resource, id, action] = parts;
        const method = (req.method || 'GET').toUpperCase();
        let result;
        if (resource === 'state' && method === 'GET') result = engine.view();
        else if (resource === 'tasks' && id && action === 'stop' && method === 'POST') {
          result = engine.stopTask(id, (await readBody(req)).reason);
        }
        else if (resource === 'tasks' && id && action === 'retry' && method === 'POST') {
          result = engine.retryTask(id);
        }
        else if (resource === 'tasks' && !id && method === 'POST') {
          const body = await readBody(req);
          result = engine.addTask(body.text, { note: body.note });
        }
        else if (resource === 'pause' && method === 'POST') {
          result = engine.setPaused((await readBody(req)).paused);
        }
        else if (resource === 'clear-ended' && method === 'POST') {
          result = engine.clearEnded();
        }
        else if (resource === 'router' && method === 'POST') {
          result = { routerSessionId: await engine.ensureRouter() };
        }
        else throw new UserError('未知操作', 'unknown', 404);
        json(res, 200, { ok: true, value: result });
      } catch (error) {
        const status = error instanceof UserError ? error.status : 500;
        json(res, status, { ok: false, error: error instanceof Error ? error.message : String(error) });
      }
    },
  });
  ctx.effect(() => disposeRoute, 'superagent-lite: management route');

  // One operation, two callers: register an agent tool that shares the Engine
  // methods the panel uses (see references/user-actions.md).
  const disposeTool = ctx.tools.register({
    name: 'superagent_task',
    description: '在 Superagent 统筹区里添加一张任务工单；该任务会进入队列，并由一个独立的 Worker 会话执行。与侧边栏 Superagent 面板的「添加任务」是同一个操作。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '任务描述' },
        note: { type: 'string', description: '可选补充说明' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute: async (args) => {
      const ticket = engine.addTask(String(args.text || ''), { note: String(args.note || '') });
      return { type: 'text', text: JSON.stringify({ ok: true, ticket }, null, 2) };
    },
  });
  ctx.effect(() => disposeTool, 'superagent-lite: agent tool');

  ctx.logger.info('[superagent-lite] ready; open the Superagent entry in the sidebar');
}
