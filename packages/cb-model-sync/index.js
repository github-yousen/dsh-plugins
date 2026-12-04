import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { execSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { gunzipSync } from 'node:zlib'
import { isDeepStrictEqual } from 'node:util'

const STATE_KEY = 'Tencent-Cloud.coding-copilot'
const CB_APP_DIR = join('CodeBuddy CN', 'User', 'globalStorage')
const SOURCE_PRIORITY = ['ide', 'workbuddy', 'cli']

function appDataDir() {
  return process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
}

function defaultDbPath() {
  return join(appDataDir(), CB_APP_DIR, 'state.vscdb')
}

function defaultWorkBuddyDir() {
  return join(homedir(), '.workbuddy', 'cache')
}

function decodeIdeCache(raw) {
  const buf = Buffer.from(raw, 'base64')
  try {
    return JSON.parse(gunzipSync(buf).toString('utf8'))
  } catch {
    return JSON.parse(buf.toString('utf8'))
  }
}

function readIdeConfig(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true, timeout: 3000 })
  try {
    const row = db.prepare('SELECT value FROM ItemTable WHERE key = ?').get(STATE_KEY)
    if (!row) return null
    const value = typeof row.value === 'string'
      ? row.value
      : Buffer.from(row.value).toString('utf8')
    const state = JSON.parse(value)
    const cacheKeys = Object.keys(state)
      .filter(key => key.startsWith('CodeBuddy-Product-Cache'))
      .sort()
    for (const key of cacheKeys.reverse()) {
      try {
        const cfg = decodeIdeCache(state[key])
        if (Array.isArray(cfg?.models) && cfg.models.length) return cfg
      } catch {
        continue
      }
    }
    const legacy = state.cloud_product_config_cache
    if (Array.isArray(legacy)) {
      for (const entry of [...legacy].reverse()) {
        if (Array.isArray(entry?.data?.models) && entry.data.models.length) return entry.data
      }
    }
    return null
  } finally {
    db.close()
  }
}

function readWorkBuddyConfig(dir) {
  let files
  try {
    files = readdirSync(dir)
      .filter(name => /^acc-product-config-v3-.*\.json$/.test(name))
      .map(name => {
        const path = join(dir, name)
        try { return { path, mtime: statSync(path).mtimeMs } } catch { return null }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime)
  } catch {
    return null
  }
  for (const { path } of files) {
    try {
      const cfg = JSON.parse(readFileSync(path, 'utf8'))
      if (Array.isArray(cfg?.models) && cfg.models.length) return cfg
    } catch {
      continue
    }
  }
  return null
}

const NON_CHAT_ID = /(?:^|[-_])(?:image|video|tts|whisper|embedding|rerank|completion|codewise|rewrite|jump|default-model|lite|ctrl|exp)(?:[-_]|$)/i

function readCliHelp(cliPath) {
  try {
    const out = execSync(process.platform === 'win32' ? `"${cliPath}" --help` : `${cliPath} --help`, {
      encoding: 'utf8', timeout: 20000, windowsHide: true,
      env: { ...process.env, NO_COLOR: '1' },
    })
    const match = out.match(/Currently supported:\s*\(([^)]*)\)/s)
    if (!match) return []
    return match[1].split(',')
      .map(id => id.trim())
      .filter(id => /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(id))
  } catch {
    return null
  }
}

function cliProductModels(productDir) {
  const byId = new Map()
  try {
    const names = readdirSync(productDir).filter(name => /^product(\..+)?\.json$/.test(name))
    for (const name of names) {
      try {
        const cfg = JSON.parse(readFileSync(join(productDir, name), 'utf8'))
        for (const m of cfg.models || []) {
          if (m && typeof m.id === 'string' && !byId.has(m.id)) byId.set(m.id, m)
        }
      } catch { continue }
    }
  } catch {
    // optional
  }
  return byId
}

function cliUserModels(userModelsPath) {
  try {
    const user = JSON.parse(readFileSync(userModelsPath, 'utf8'))
    return (user.models || []).filter(m => m && typeof m.id === 'string')
  } catch {
    return []
  }
}

function cliHelpCache(cliPath, cachePath, maxAgeMs) {
  const read = () => {
    if (!existsSync(cachePath)) return null
    try {
      const cached = JSON.parse(readFileSync(cachePath, 'utf8'))
      if (!Array.isArray(cached.ids) || !cached.ids.length) return null
      if (Date.now() - (cached.at || 0) > maxAgeMs) return null
      return cached.ids
    } catch {
      return null
    }
  }
  const hit = read()
  if (hit) return hit
  const ids = readCliHelp(cliPath)
  if (Array.isArray(ids) && ids.length) {
    try { writeFileSync(cachePath, JSON.stringify({ at: Date.now(), ids })) } catch { /* ignore */ }
    return ids
  }
  return null
}

function readCliModels(cliPath, productDir, userModelsPath, includeCustomLocal, helper) {
  const helpIds = helper()
  if (!Array.isArray(helpIds) || !helpIds.length) return []
  const declared = cliProductModels(productDir)
  const users = cliUserModels(userModelsPath)
  const result = []
  for (const rawId of helpIds) {
    const custom = rawId.startsWith('custom-local:') || rawId.startsWith('custom:')
    if (custom && !includeCustomLocal) continue
    if (NON_CHAT_ID.test(rawId)) continue
    const baseId = rawId.replace(/^custom-local:/, '').replace(/^custom:/, '')
    const meta = declared.get(rawId) || declared.get(baseId)
      || users.find(m => m.id === baseId)
    result.push(meta ? { ...meta, id: rawId } : { id: rawId, name: rawId })
  }
  return result
}

function normalizeId(id) {
  const base = String(id || '')
    .toLowerCase()
    .replace(/^custom-local:/, '')
    .replace(/^custom:/, '')
    .replace(/-(ioa|aicc|internal|pay|1m)$/, '')
  return base
}

function toModelProfile(m, source) {
  const profile = {
    id: m.id,
    name: m.name || m.id,
  }
  if (m.maxInputTokens && m.maxOutputTokens) {
    profile.contextWindow = m.maxInputTokens
    profile.maxTokens = m.maxOutputTokens
  }
  profile.input = m.supportsImages || (Array.isArray(m.input) && m.input.includes('image'))
    ? ['text', 'image']
    : ['text']
  const reasoning = m.reasoning || {}
  const efforts = reasoning.supportedEfforts
    || (reasoning.effort ? [reasoning.effort] : null)
    || (m.thinkingLevelMap ? Object.values(m.thinkingLevelMap).filter(Boolean) : null)
  if (Array.isArray(efforts) && efforts.length) {
    profile.reasoningEfforts = Object.fromEntries(efforts.map(level => [level, level]))
  }
  if (source === 'cli' && !m.contextWindow && !m.maxInputTokens) {
    profile.contextWindow = 200000
    profile.maxTokens = 32000
  }
  return profile
}

function modelOrder(cfg) {
  const byId = new Map(
    (cfg?.models || [])
      .filter(m => m && typeof m.id === 'string' && m.disabled !== true)
      .map(m => [m.id, m]),
  )
  const craft = cfg?.agents?.find(agent => agent.name === 'craft')
  const cli = cfg?.agents?.find(agent => agent.name === 'cli')
  const order = (Array.isArray(craft?.models) && craft.models.length)
    ? craft.models
    : (Array.isArray(cli?.models) && cli.models.length)
      ? cli.models
      : [...byId.keys()]
  return { byId, order }
}

function mergeSources(configs, currentModels, keepExtra, sortMode) {
  const byKey = new Map()
  const order = []
  const record = (source, model) => {
    if (!model || typeof model.id !== 'string' || model.disabled === true) return
    const key = normalizeId(model.id)
    if (!key) return
    const rank = SOURCE_PRIORITY.indexOf(source)
    const existing = byKey.get(key)
    if (!existing) {
      byKey.set(key, { source, rank, model })
      order.push(key)
      return
    }
    const richer = (a, b) => {
      const score = m => (m.contextWindow || m.maxInputTokens ? 2 : 0)
        + (m.reasoning?.supportedEfforts ? 1 : 0)
        + (m.supportsToolCall === true ? 1 : 0)
      return score(b.model) - score(a.model)
    }
    if (rank < existing.rank || (rank === existing.rank && richer(existing, { model }) > 0)) {
      byKey.set(key, { source, rank, model })
    }
  }

  for (const source of SOURCE_PRIORITY) {
    const cfg = configs[source]
    if (!cfg) continue
    const { byId, order: ids } = modelOrder(cfg)
    for (const id of ids) {
      if (byId.has(id)) record(source, byId.get(id))
    }
  }

  if (keepExtra) {
    for (const item of currentModels || []) {
      const id = item?.id
      if (!id || byKey.has(normalizeId(id))) continue
      byKey.set(normalizeId(id), { source: 'current', rank: 99, model: item })
      order.push(normalizeId(id))
    }
  }

  const models = order.map(key => {
    const { model, source } = byKey.get(key)
    return source === 'current' ? model : toModelProfile(model, source)
  })
  if (sortMode === 'alphabetical') {
    models.sort((a, b) => String(a.id).localeCompare(String(b.id), 'en', { numeric: true }))
  }
  return models
}

function findEntry(editor, id) {
  return editor.entries().find(row => row.options.id === id)
}

export const inject = ['configEditor']

export function apply(ctx, config) {
  const enabled = config.enabled !== false
  const provider = config.provider || 'codebuddy'
  const intervalMs = Math.max(10000, Number(config.intervalMs) || 60000)
  const keepExtra = config.keepExtraModels !== false
  const rawInitialDelay = Number(config.initialDelayMs)
  const initialDelayMs = Number.isFinite(rawInitialDelay) && rawInitialDelay >= 0
    ? Math.max(0, rawInitialDelay)
    : 4000
  const dbPath = config.stateDbPath || defaultDbPath()
  const workBuddyDir = config.workBuddyCacheDir || defaultWorkBuddyDir()
  const cliPath = config.cliPath || join(appDataDir(), 'npm', 'codebuddy-code.cmd')
  const cliProductDir = config.cliProductDir
    || join(appDataDir(), 'npm', 'node_modules', '@tencent-ai', 'codebuddy-code')
  const cliModelsPath = config.cliModelsPath || join(homedir(), '.codebuddy', 'models.json')
  const cliHelpCachePath = config.cliHelpCachePath
    || join(homedir(), '.dsh', 'dsh-cb-model-sync-cli-help.json')
  const cliHelpMaxAgeMs = Math.max(60000, Number(config.cliHelpMaxAgeMs) || 86400000)
  const sources = config.sources || SOURCE_PRIORITY
  const includeCustomLocal = config.includeCustomLocal === true
  const sortMode = config.sortMode === 'alphabetical' ? 'alphabetical' : 'source'

  let running = false
  const sync = async () => {
    if (running) return 'busy'
    running = true
    try {
      if (!enabled) return 'off'
      const editor = ctx.get('configEditor')
      const entry = editor && findEntry(editor, 'llm-pi-ai')
      if (!entry) return 'retry'
      const configs = {}
      if (sources.includes('ide')) configs.ide = readIdeConfig(dbPath)
      if (sources.includes('workbuddy')) configs.workbuddy = readWorkBuddyConfig(workBuddyDir)
      if (sources.includes('cli')) {
        const list = readCliModels(
          cliPath, cliProductDir, cliModelsPath, includeCustomLocal,
          () => cliHelpCache(cliPath, cliHelpCachePath, cliHelpMaxAgeMs),
        )
        if (list.length) configs.cli = { models: list }
      }
      const loaded = SOURCE_PRIORITY.filter(source => configs[source])
      if (!loaded.length) {
        ctx.logger.debug('cb-model-sync: no source produced a model list; skipping')
        return 'ok'
      }
      const current = entry.options.config?.providers?.[provider]?.models
      const models = mergeSources(configs, current, keepExtra, sortMode)
      if (!models.length) {
        ctx.logger.warn('cb-model-sync: merged model list is empty; keeping current configuration')
        return 'ok'
      }
      const defaultEntry = findEntry(editor, 'agent-default-model')
      const model = defaultEntry?.options?.config?.model
      if (model && !models.some(item => item.id === model)) {
        const legacy = current?.find(item => item.id === model)
        if (legacy) {
          models.push(legacy)
          ctx.logger.info(`cb-model-sync: kept default model "${model}" that left the merged list`)
        } else {
          ctx.logger.warn(`cb-model-sync: default model "${model}" is not in the merged list; skipping to avoid breaking the session`)
          return 'ok'
        }
      }
      if (current && isDeepStrictEqual(current, models)) return 'ok'
      const change = (raw) => ({
        ...raw,
        providers: {
          ...raw.providers,
          [provider]: {
            ...raw.providers?.[provider],
            models,
          },
        },
      })
      const hmr = ctx.get('hmr')
      const edit = () => editor.edit(entry, change)
      if (hmr?.executing?.exit) await hmr.executing.exit(edit)
      else await edit()
      ctx.logger.info(
        `cb-model-sync: synced ${models.length} models from ${loaded.join('+')} to "${provider}"`,
      )
      return 'ok'
    } catch (error) {
      const message = error?.message || String(error)
      ctx.logger.warn('cb-model-sync: sync failed; current configuration is unchanged')
      ctx.logger.warn(error)
      return message.includes('HMR transactions cannot be nested') ? 'hmr' : 'retry'
    } finally {
      running = false
    }
  }

  const timer = setInterval(() => { void sync() }, intervalMs)
  timer.unref?.()
  ctx.effect(() => () => clearInterval(timer))
  const start = async () => {
    for (let attempt = 0; attempt < 6; attempt++) {
      const result = await sync()
      if (result !== 'hmr' && result !== 'retry') return
      await new Promise(resolve => setTimeout(resolve, 3000))
    }
  }
  if (initialDelayMs) setTimeout(() => { void start() }, initialDelayMs)
  else void start()
}
