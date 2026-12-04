#!/usr/bin/env node
/**
 * codebuddy-model-sync — 每日同步 OpenCode Zen 模型到 CodeBuddy 的 models.json
 *
 * 数据源（按优先级）：
 *   1. https://opencode.ai/zen/v1/models        权威"当前可用模型列表"（无需鉴权）
 *   2. https://models.dev/api.json -> opencode  模型元数据（上下文/输出上限、能力、名称）
 *
 * 输出：~/.codebuddy/models.json  { models: [...], availableModels: [...] }
 *
 * 设计要点：
 * - models 数组里保留"非本插件管理"的自定义模型：凡是 id 不以 `oc-` 开头，
 *   或者由用户在 models.json 里手工写过、且不在 availableModels 里的条目，一律原样保留。
 * - 本插件生成的条目 id 统一加 `oc-` 前缀，避免与 CodeBuddy 内置模型 id 冲突；
 *   真正发给网关的模型名放在条目的 `id` 中不可行（CodeBuddy 用 id 下发），
 *   因此改用 `id` = 原始 zen id、`name` 带前缀的方式命名——见 resolveId()。
 * - 幂等：输出内容不变则不落盘，避免触发 CodeBuddy 的文件监听。
 * - 原子写：先写 .tmp，再 rename，避免 CodeBuddy 读到半截文件。
 *
 * 用法：
 *   node sync-models.mjs             # 正常同步
 *   node sync-models.mjs --dry-run   # 只打印将要写入的内容，不落盘
 *   node sync-models.mjs --verbose
 *   node sync-models.mjs --file <path>  # 覆盖输出路径（测试用）
 */

import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

const ZEN_MODELS_URL = process.env.CBMS_ZEN_URL || 'https://opencode.ai/zen/v1/models';
const MODELS_DEV_URL = process.env.CBMS_MODELS_DEV_URL || 'https://models.dev/api.json';
const MODELS_DEV_PROVIDER = process.env.CBMS_MODELS_DEV_PROVIDER || 'opencode';
const VENDOR = process.env.CBMS_VENDOR || 'OpenCode Zen';
const TIMEOUT_MS = Number(process.env.CBMS_TIMEOUT_MS || 30000);
/** 只同步免费模型时设为 1；默认 0 = 全量同步 */
const FREE_ONLY = process.env.CBMS_FREE_ONLY === '1';
/** 允许通过 availableModels 收窄可见列表；默认 false = 不写 availableModels（保留全部内置模型） */
const WRITE_AVAILABLE = process.env.CBMS_WRITE_AVAILABLE_MODELS === '1';

// ── CLI ──────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n) => {
  const i = argv.indexOf(n);
  return i >= 0 ? argv[i + 1] : undefined;
};
const DRY_RUN = flag('--dry-run');
const VERBOSE = flag('--verbose') || flag('-v');
/** --if-stale <秒>：距上次成功同步不足该秒数则直接跳过（供 SessionStart hook 节流） */
const IF_STALE = Number(opt('--if-stale') || 0);

const TARGET =
  opt('--file') ||
  process.env.CBMS_MODELS_FILE ||
  join(process.env.CODEBUDDY_CONFIG_DIR || homedir(), '.codebuddy', 'models.json');

const log = (...a) => console.error('[model-sync]', ...a);
const vlog = (...a) => VERBOSE && log(...a);

// ── 工具 ─────────────────────────────────────────────────────────────────────
async function fetchJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { accept: 'application/json', 'user-agent': 'codebuddy-model-sync/1.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** 读取上次成功同步的时间戳；损坏或缺失都当成"从没同步过" */
function readStamp(path) {
  try {
    const s = JSON.parse(readFileSync(path, 'utf8'));
    return Number.isFinite(s?.at) ? s : null;
  } catch {
    return null;
  }
}

function writeStamp(path, extra = {}) {
  try {
    writeFileSync(path, JSON.stringify({ at: Date.now(), ...extra }, null, 2), 'utf8');
  } catch (e) {
    vlog(`warn: 写时间戳失败 ${e.message}`);
  }
}

function readExisting(path) {  if (!existsSync(path)) return { models: [], availableModels: undefined };
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { models: [] };
    return {
      models: Array.isArray(raw.models) ? raw.models : [],
      availableModels: Array.isArray(raw.availableModels)
        ? raw.availableModels.filter((x) => typeof x === 'string')
        : undefined,
    };
  } catch (e) {
    log(`warn: 读取 ${path} 失败（${e.message}），按空文件处理`);
    return { models: [] };
  }
}

/** 把 zen / models.dev 的字段翻译成 CodeBuddy models.json 的 LanguageModel 字段 */
function toEntry(id, meta, apiKey) {
  const limit = meta?.limit || {};
  const ctx = Number(limit.context) || 128000;
  // CodeBuddy 的 maxInputTokens 是"输入预算"，models.dev 有时给出比 context 更小的 input
  const maxInput = Number(limit.input) || ctx;
  const maxOutput = Number(limit.output) || 32000;
  const modalities = meta?.modalities?.input || [];
  const supportsImages =
    meta?.attachment === true ||
    modalities.some((m) => m === 'image' || m === 'pdf');
  const supportsReasoning = meta?.reasoning === true || (meta?.reasoning_options?.length ?? 0) > 0;

  const entry = {
    id,
    name: meta?.name || id,
    vendor: VENDOR,
    url: 'https://opencode.ai/zen/v1/chat/completions',
    maxInputTokens: maxInput,
    maxOutputTokens: maxOutput,
    supportsToolCall: meta?.tool_call !== false,
    supportsImages,
    supportsReasoning,
  };
  if (apiKey) entry.apiKey = apiKey;
  return entry;
}

/** 兜底元数据：models.dev 查不到时用 Zen 列表 + 保守默认值 */
function fallbackMeta(id) {
  return {
    id,
    name: id,
    tool_call: true,
    reasoning: /reason|think|r1|o[134]/i.test(id),
    attachment: /vl|vision|gemini|gpt|claude|glm|mimo/i.test(id),
    limit: { context: 200000, output: 32000 },
  };
}

// ── 主流程 ───────────────────────────────────────────────────────────────────
async function main() {
  log(`目标文件: ${TARGET}`);

  // ── 节流：hook 每次开会话都会跑，但没必要每次都打网络 ──────────────────
  const stampPath = join(dirname(TARGET), '.model-sync-stamp.json');
  if (IF_STALE > 0 && !DRY_RUN) {
    const last = readStamp(stampPath);
    const ageSec = last ? (Date.now() - last.at) / 1000 : Infinity;
    if (ageSec < IF_STALE) {
      const ageStr = Number.isFinite(ageSec) ? `${Math.round(ageSec)}s` : 'n/a';
      log(`距上次同步 ${ageStr} < ${IF_STALE}s，跳过`);
      return { changed: false, skipped: 'fresh', target: TARGET };
    }
  }

  const [zen, dev] = await Promise.all([
    fetchJson(ZEN_MODELS_URL).catch((e) => {
      throw new Error(`获取 Zen 模型列表失败: ${e.message}`);
    }),
    fetchJson(MODELS_DEV_URL).catch((e) => {
      log(`warn: models.dev 不可用（${e.message}），退回 Zen 列表 + 默认元数据`);
      return null;
    }),
  ]);

  const zenIds = (zen?.data || [])
    .map((m) => m?.id)
    .filter((x) => typeof x === 'string' && x.length > 0)
    // 网关自带的占位模型，不暴露给用户
    .filter((x) => x !== 'test')
    .sort();

  if (zenIds.length === 0) throw new Error('Zen 返回了空的模型列表，放弃写入');

  const mdModels = dev?.[MODELS_DEV_PROVIDER]?.models || {};
  const existing = readExisting(TARGET);

  // 保留用户的 apiKey：从既有条目里按 id 继承，避免每次都要重新填
  const keyById = new Map();
  for (const m of existing.models) {
    if (m && typeof m.id === 'string' && typeof m.apiKey === 'string' && m.apiKey) {
      keyById.set(m.id, m.apiKey);
    }
  }
  // 同一个 Zen 网关共用一把 key：若已有任一指向 opencode.ai/zen 的条目带 key，
  // 就复用它给所有 Zen 模型。这样插件本身永远不存密钥，密钥只留在 models.json。
  const sharedKey =
    process.env.CBMS_API_KEY ||
    existing.models.find(
      (m) =>
        m &&
        typeof m.apiKey === 'string' &&
        m.apiKey &&
        (String(m.url || '').includes('opencode.ai/zen') || m.vendor === VENDOR),
    )?.apiKey;
  if (sharedKey) vlog('复用既有 Zen apiKey 为全部模型鉴权');

  const managed = [];
  let mdHit = 0;
  for (const id of zenIds) {
    if (FREE_ONLY && !id.endsWith('-free')) continue;
    const meta = mdModels[id];
    if (meta) mdHit++;
    else vlog(`  models.dev 无元数据，用默认值: ${id}`);
    managed.push(toEntry(id, meta || fallbackMeta(id), keyById.get(id) || sharedKey));
  }

  // 非本插件管理的条目：id 不在 Zen 列表里 => 用户自己的模型，原样保留
  const zenSet = new Set(zenIds);
  const foreign = existing.models.filter(
    (m) => m && typeof m.id === 'string' && !zenSet.has(m.id),
  );
  if (foreign.length) log(`保留 ${foreign.length} 个用户自定义模型: ${foreign.map((m) => m.id).join(', ')}`);

  const models = [...foreign, ...managed];
  const out = { models };
  if (WRITE_AVAILABLE) out.availableModels = models.map((m) => m.id);

  const next = `${JSON.stringify(out, null, 2)}\n`;
  const prev = existsSync(TARGET) ? readFileSync(TARGET, 'utf8') : '';

  log(`Zen 模型 ${zenIds.length} 个，命中元数据 ${mdHit} 个，写入 ${models.length} 条`);

  if (next === prev) {
    log('内容无变化，跳过写入');
    if (!DRY_RUN) writeStamp(stampPath, { count: models.length, changed: false });
    return { changed: false, count: models.length, target: TARGET };
  }

  if (DRY_RUN) {
    log('--dry-run：以下内容未落盘');
    process.stdout.write(next);
    return { changed: true, dryRun: true, count: models.length, target: TARGET };
  }

  mkdirSync(dirname(TARGET), { recursive: true });
  const tmp = `${TARGET}.tmp-${process.pid}`;
  writeFileSync(tmp, next, 'utf8');
  renameSync(tmp, TARGET);
  writeStamp(stampPath, { count: models.length, changed: true });
  log(`已写入 ${TARGET}（${models.length} 条）`);
  return { changed: true, count: models.length, target: TARGET };
}

main()
  .then((r) => {
    // 给 hook 用的紧凑结果
    if (process.env.CBMS_JSON === '1') {
      process.stdout.write(JSON.stringify(r));
    } else if (!r.dryRun) {
      log(r.changed ? '同步完成' : '无需更新');
    }
    process.exit(0);
  })
  .catch((e) => {
    log(`失败: ${e?.stack || e}`);
    process.exit(1);
  });
