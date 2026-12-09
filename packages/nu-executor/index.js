/**
 * Nushell executor: replace the PowerShell backend behind DSH's command line
 * with `nu`, without changing any other behaviour.
 *
 * The plugin is one overridden method. The base class DSH mounts for
 * `ctx.shell` on Windows is `SandboxPwshExecutor`, which already owns every
 * capability the command line has — the fused timeout deadline, abort
 * classification, `ctx.subprocess` spawn/collect/spill plumbing, the
 * incremental `readOutput` cursor, `kill()`, the sandbox confinement wrapping
 * and the `result()` projection. Inheriting that class and overriding only
 * `argv()` keeps all of it, so the only observable difference is which binary
 * runs the command.
 *
 * Why inherit the *sandbox* executor and not `PwshLocalExecutor`
 * ---------------------------------------------------------------
 * `SandboxPwshExecutor` adds three things on top of `PwshLocalExecutor`: it
 * declares `sandboxMode` (read by the permission presets), it stamps a resolved
 * `sandboxPolicy` onto every spec, and it wraps the argv through
 * `ctx.sandbox.confine`. Inheriting the plain executor instead made DSH reject
 * the composition outright:
 * `permission: the mounted bash executor does not confine (no sandboxMode)`.
 * Sandboxing is a real capability, so it is inherited rather than dropped.
 *
 * Why not implement `ShellExecutor` from scratch
 * ----------------------------------------------
 * A hand-written executor would have to reproduce roughly 450 lines of lifecycle
 * detail (spawn-rejection settling, provider-failure stderr notes, first-cause
 * `timedOut` vs `aborted`, truncation spill files, `kill()` idempotence, the
 * sandbox fact capture). Divergence there is precisely the capability
 * regression this plugin must not introduce.
 *
 * Why the base class is loaded through an anchor
 * ----------------------------------------------
 * `@deepseek-ai/dsh-pwsh-sandbox` ships inside the DSH installation, and a
 * profile-installed bundle cannot resolve it by bare specifier from its own
 * directory: the package lives outside the profile's `node_modules`. It is
 * therefore resolved through the Harness installation anchor and loaded with
 * `createRequire`, synchronously, because cordis treats `apply()` as a
 * synchronous activation hook.
 *
 * The argv difference
 * -------------------
 * The base builds PowerShell argv (`-NoLogo -NoProfile -NonInteractive
 * -Command`) and `nu` rejects those flags (`-NoProfile` is even misparsed as
 * `-I`). The override emits `nu --no-config-file -c <script>`, which is `nu`'s
 * own non-interactive entry point.
 *
 * Exit status
 * -----------
 * The command text reaches `nu -c` verbatim, with no wrapper, because `nu`
 * already reports the status the tool expects. Verified on nu 0.117: `exit 7` →
 * 7, an external `cmd /c "exit 3"` → 3, a Nu-level `error make` → 1, and a
 * failing internal command (`ls` on a missing path) → 1. A status marker would
 * have had to write into stdout or stderr, polluting the rendered output — so
 * none is used.
 *
 * @module @yousen/dsh-nu-executor
 */

import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Cordis plugin display name. */
export const name = 'nu-executor'

const require = createRequire(import.meta.url)

/** Cache the resolved modules across activations. */
let loadedCache

/**
 * Locate the Harness installation root that owns the shell packages.
 *
 * `DSH_INSTALL_DIR` is set by the CLI launcher, but the Desktop main process
 * does not export it to a profile-installed bundle, so relying on it alone
 * failed there with "cannot locate @deepseek-ai/dsh-pwsh-sandbox". The anchors
 * below derive the same location from facts that always exist:
 *
 * - the running executable, whose `resources/app.asar` holds every package;
 * - this module's own directory, which sits in the profile and therefore two
 *   levels below the profile root rather than in the installation.
 *
 * Each candidate is a directory Node resolves a bare specifier from, so the
 * installation's `node_modules` and the `@deepseek-ai` scope folder both work.
 *
 * @returns candidate anchor directories, most specific first.
 */
function findAnchor() {
  const anchors = []

  const push = value => {
    if (typeof value === 'string' && value.length > 0 && !anchors.includes(value)) anchors.push(value)
  }

  push(process.env.DSH_INSTALL_DIR)

  // Desktop: <install>/resources/app.asar/dsh/node_modules
  const exe = process.execPath
  if (typeof exe === 'string' && exe.length > 0) {
    const installRoot = dirname(exe)
    push(join(installRoot, 'resources', 'app.asar', 'dsh', 'node_modules'))
    push(join(installRoot, 'resources', 'app', 'dsh', 'node_modules'))
  }

  if (process.env.DSH_NODE_EXECUTABLE) {
    const exeDir = dirname(process.env.DSH_NODE_EXECUTABLE)
    push(join(exeDir, 'resources', 'app.asar', 'dsh', 'node_modules'))
    push(exeDir)
  }

  // npm install: the CLI package itself is the anchor.
  push(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..'))

  return anchors
}

/**
 * Resolve a Harness package root by name through the installation anchor.
 *
 * @param specifier - the package name to locate.
 * @param anchors - candidate anchor directories.
 * @returns the package root directory.
 */
function resolvePackageRoot(specifier, anchors) {
  for (const anchor of anchors) {
    try {
      return dirname(require.resolve(`${specifier}/package.json`, { paths: [anchor] }))
    } catch {
      // Try the next anchor.
    }
  }
  return undefined
}

/**
 * Load the sandbox executor class and Schemastery from the Harness install.
 *
 * Schemastery is resolved through the same anchor so this bundle never pins a
 * second copy of the schema library.
 *
 * @returns `{ base, schema }`.
 */
function loadBase() {
  if (loadedCache !== undefined) return loadedCache

  const anchors = findAnchor()

  const root = resolvePackageRoot('@deepseek-ai/dsh-pwsh-sandbox', anchors)
  if (root === undefined) {
    throw new Error(
      'nu-executor: cannot locate @deepseek-ai/dsh-pwsh-sandbox. '
      + 'It ships with DeepSeek Harness; set DSH_INSTALL_DIR if this is a custom install.',
    )
  }

  const entry = join(root, 'lib', 'index.js')
  if (!existsSync(entry)) {
    throw new Error(`nu-executor: ${entry} is missing from the Harness installation`)
  }

  const loaded = require(entry)
  const base = loaded?.SandboxPwshExecutor ?? loaded?.default
  if (typeof base !== 'function') {
    throw new Error(
      `nu-executor: ${entry} did not export SandboxPwshExecutor (got ${typeof base}). `
      + 'This DSH build may have changed the package layout.',
    )
  }

  const schemaRoot = resolvePackageRoot('@deepseek-ai/schemastery', anchors)
  if (schemaRoot === undefined) {
    throw new Error('nu-executor: cannot locate @deepseek-ai/schemastery in the Harness installation')
  }
  // The package maps `require` to `lib/index.cjs`; resolving the package spec
  // rather than a hard-coded path keeps this working when the layout changes.
  const schemaMod = require(schemaRoot)
  const schema = schemaMod?.default ?? schemaMod
  if (typeof schema?.object !== 'function') {
    throw new Error('nu-executor: the resolved @deepseek-ai/schemastery is not a Schemastery module')
  }

  loadedCache = { base, schema }
  return loadedCache
}

/**
 * Resolve the `nu` binary.
 *
 * @param configured - an explicit `nuPath`; trusted as-is when non-empty.
 * @returns the binary path, or **undefined** when nothing is found.
 *
 * Returning `undefined` (rather than a bare `nu` for PATH resolution) is what
 * lets activation decide not to claim `ctx.shell` at all: a bare `nu` cannot be
 * probed cheaply at activation, and claiming the seam for a binary that may not
 * exist would leave every command failing with ENOENT.
 */
function resolveNu(configured) {
  if (typeof configured === 'string' && configured.length > 0) {
    // An explicit path is trusted; a wrong one is the operator's declaration.
    return configured
  }
  const candidates = [
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'nu', 'bin', 'nu.exe'),
    join(process.env.USERPROFILE ?? '', '.cargo', 'bin', 'nu.exe'),
    join(process.env.ProgramFiles ?? '', 'nu', 'nu.exe'),
    join(process.env.ProgramData ?? '', 'chocolatey', 'bin', 'nu.exe'),
  ].filter(path => path.length > 0 && existsSync(path))
  return candidates[0]
}

/**
 * The system-prompt notice that corrects the tool contract.
 *
 * `ctx.shell` is only the execution seam: the model-facing tool is still
 * `@deepseek-ai/dsh-tool-pwsh`, whose name, description and parameter text all
 * say "PowerShell" and whose guidance names `$env:NAME`, `$HOME` and
 * ConstrainedLanguage. Swapping the binary therefore left the declaration
 * contradicting the behaviour, and a model that follows the tool description
 * writes PowerShell and is rejected by `nu`.
 *
 * This section is placed immediately after `TOOL_PWSH` so it is read together
 * with that description, and it states the dialect that actually runs. It only
 * describes; the executor keeps every capability the base already owns.
 *
 * @returns the section text.
 */
function shellDialectNotice() {
  return [
    '## Shell dialect: Nushell, not PowerShell',
    '',
    'The `pwsh` tool above still carries PowerShell wording, but in this profile its commands are executed by **Nushell** (`nu -c <command>`). The tool name, the `pwsh -Command` reference and the PowerShell-specific advice in its description do not apply. Write Nushell syntax.',
    '',
    'What still holds from that description: pass `workdir` instead of using `cd`; native Windows paths (`C:\\...`); long output is truncated to its tail; non-zero exits appear as `[exit code: N]`; a force-killed command settles as `[exit code: 1]` without a signal marker; the file sandbox and its `[sandbox: ...]` denials are unchanged; verify a resolved absolute path before any delete or move.',
    '',
    'What does not hold, and what to write instead:',
    '',
    '- **Variables** — `$name = value` is a parse error. Declare with `let name = value` (immutable) or `mut name = value`, and read it back as `$name`. Environment variables are `$env:NAME` to read and `let-env`/`with-env` to set; `$HOME`, `$env:TEMP` and friends are spelled `$env.HOME`, `$env.TEMP`.',
    '- **Pipelines** — `cmd 2>&1` is not a redirect. Use `out+err>` to merge, `err>` for stderr, `out>` for stdout. `&&` and `||` are unsupported: chain with `;`, or branch with `if ... { }` / `try { } catch { }`.',
    "- **Cmdlets** — no `Select-String`, `Select-Object`, `Where-Object`, `ForEach-Object`, `Get-ChildItem`, `Set-Location`, `Test-Path`, `Out-File`. The Nushell equivalents are `find`, `select`, `where`, `each`, `ls`, `cd`, `path exists`, `save`.",
    '- **External programs** — a program is run by its bare name (`git status`); a Nushell built-in that shadows it is escaped with a caret (`^ls`), which is the opposite of PowerShell where `ls` is the alias and the executable needs its full name.',
    '- **Strings** — single quotes are literal, double quotes interpolate and treat `\\U`, `\\n` and similar as escapes, so a Windows path in double quotes can fail with "unrecognized escape sequence". Prefer single quotes for paths.',
    '- **ConstrainedLanguage** — that whole paragraph does not apply; Nushell has no PowerShell language modes, no .NET static calls and no `Add-Type`.',
    '- **Exit codes** — `exit N` sets the status; a failing external command propagates its own code; a Nushell-level error yields 1.',
    '',
    'When a command fails with a Nushell parser error such as `expected valid variable name`, `external command not found` or `unrecognized escape sequence`, the cause is PowerShell syntax, not a missing capability. Rewrite that command in Nushell and retry once; do not escalate permissions or conclude the task is impossible.',
    '',
    'For anything longer than a couple of lines, prefer writing a script file and running it (`node script.cjs`, `nu script.nu`) over composing a long inline pipeline: it avoids the dialect entirely and is easier to debug.',
  ].join('\n')
}
function valueOf(field) {
  return typeof field?.get === 'function' ? field.get() : field
}

/**
 * Guarantee the base constructor receives Schemastery's volatile shape.
 *
 * `PwshLocalExecutor` (and therefore the sandbox subclass) reads every config
 * field through `.get()`. Cordis normally produces that shape by resolving the
 * row's `config` against the plugin's `Config` export, but a class produced by a
 * factory is not always given that treatment, and a plain value then crashes the
 * base constructor with `Cannot read properties of undefined (reading 'get')`.
 *
 * @param config - raw row config, parsed config, or undefined.
 * @param schema - the Schemastery module.
 * @returns an object whose every field exposes `.get()`.
 */
function normalizeConfig(config, schema) {
  const looksParsed = config !== undefined
    && config !== null
    && typeof config === 'object'
    && typeof config?.timeoutMs?.get === 'function'
  if (looksParsed) return config

  const raw = config !== undefined && config !== null && typeof config === 'object' ? config : {}
  try {
    return schema.object({
      cwd: schema.string().volatile(),
      timeoutMs: schema.number().default(120000).volatile(),
      maxTimeoutMs: schema.number().default(600000).volatile(),
      maxOutputBytes: schema.number().default(64000).volatile(),
      maxSpillBytes: schema.number().default(10 * 1024 * 1024).volatile(),
      graceMs: schema.number().default(2000).volatile(),
      pwshPath: schema.string().volatile(),
      nuPath: schema.string().default('').volatile(),
      noConfigFile: schema.boolean().default(true).volatile(),
    })(raw)
  } catch {
    const constant = value => ({ get: () => value })
    return {
      cwd: constant(raw.cwd),
      timeoutMs: constant(raw.timeoutMs ?? 120000),
      maxTimeoutMs: constant(raw.maxTimeoutMs ?? 600000),
      maxOutputBytes: constant(raw.maxOutputBytes ?? 64000),
      maxSpillBytes: constant(raw.maxSpillBytes ?? 10 * 1024 * 1024),
      graceMs: constant(raw.graceMs ?? 2000),
      pwshPath: constant(raw.pwshPath),
      nuPath: constant(raw.nuPath ?? ''),
      noConfigFile: constant(raw.noConfigFile ?? true),
    }
  }
}

/**
 * Build the executor class against the resolved sandbox base.
 *
 * Only {@link argv} differs from the base. Every capability — `resolve()`
 * defaults, caps and sandbox policy, the deadline, abort handling, confinement,
 * `ctx.subprocess` spawn, output collection and spill, `readOutput`, `kill`,
 * `done` and `result()` — is inherited unchanged.
 *
 * @param Base - the resolved `SandboxPwshExecutor` constructor.
 * @param schema - the Schemastery module.
 * @returns the Nushell-backed executor class.
 */
export function defineNuExecutor(Base, schema, nuPath) {
  return class NuExecutor extends Base {
    /**
     * The services cordis must resolve before constructing this plugin.
     *
     * Restated on the subclass: cordis reads `inject` from the exported class
     * value, and a static inherited from the base is not read for the plugin
     * row. `sandboxPolicy` is the one the base's constructor dereferences, so
     * omitting it failed with
     * `cannot get property "sandboxPolicy" without inject`.
     */
    static inject = ['subprocess', 'sandbox', 'sandboxPolicy', 'systemPrompt']

    /**
     * The complete config schema.
     *
     * Schemastery has no `extend`, so the base's fields are restated verbatim
     * (same names, defaults and `.volatile()`) and the two Nushell-specific
     * fields are appended. The base constructor reads every one of these
     * through `.get()`, so the shape must match exactly.
     */
    static Config = schema.object({
      cwd: schema.string().volatile(),
      timeoutMs: schema.number().default(120000).volatile(),
      maxTimeoutMs: schema.number().default(600000).volatile(),
      maxOutputBytes: schema.number().default(64000).volatile(),
      maxSpillBytes: schema.number().default(10 * 1024 * 1024).volatile(),
      graceMs: schema.number().default(2000).volatile(),
      pwshPath: schema.string().volatile(),
      /** Absolute path to `nu.exe`; empty means auto-detect. */
      nuPath: schema.string().default('').volatile(),
      /** Skip `config.nu` for a fast, reproducible startup. */
      noConfigFile: schema.boolean().default(true).volatile(),
    })

    constructor(ctx, config) {
      super(ctx, normalizeConfig(config, schema))
      // The path was resolved at module evaluation; a `nuPath` override still wins
      // so an operator can point at a build outside the probed locations.
      this.nuPath = resolveNu(valueOf(config?.nuPath)) ?? nuPath
      // `--no-config-file` keeps startup at ~57ms instead of loading a user
      // config, and makes a model-issued command reproducible across machines.
      this.noConfigFile = valueOf(config?.noConfigFile) !== false
      // State plainly which binary now runs commands, so the active backend is
      // never a guess.
      try {
        ctx?.logger?.('nu-executor')?.info?.(`nu-executor: 命令行后端 = Nushell（${this.nuPath}）`)
      } catch {
        // A logger problem must not change which backend is active.
      }
      // Correct the tool contract in the prompt: the `pwsh` tool still describes
      // PowerShell, and without this notice a model follows that description and
      // writes syntax `nu` rejects. Placed just after TOOL_PWSH so the correction
      // is read next to the text it corrects.
      try {
        const order = ctx.systemPrompt.getSectionOrder('TOOL_PWSH')
        ctx.systemPrompt.section({
          name: 'nu-executor:shell-dialect',
          order: Number.isFinite(order) ? order + 1 : 1011,
          // Literal: the syntax examples must reach the model byte-for-byte.
          interpolate: false,
          text: shellDialectNotice(),
        })
      } catch (error) {
        ctx?.logger?.('nu-executor')?.warn?.(
          `nu-executor: 无法注入 shell 方言提示，模型仍会看到 PowerShell 措辞：${String(error)}`,
        )
      }
    }

    /**
     * The sandbox mode this executor enforces.
     *
     * Read dynamically from `ctx.sandboxPolicy` rather than from the base's
     * constructor-cached `this.mode`. The base assigns `this.mode` while it is
     * being constructed, and cordis may construct the plugin before the
     * `sandboxPolicy` service finishes activating — that ordering left
     * `this.mode` undefined, which made `dsh-permission-presets` reject the
     * composition with
     * "the mounted bash executor does not confine (no sandboxMode)".
     *
     * Reading through the service each time is order-independent: by the time
     * any consumer asks, the policy service is up. The base's cached value stays
     * as the fallback so an unset policy still reports what the base would.
     */
    get sandboxMode() {
      const live = this.ctx?.sandboxPolicy?.defaultMode
      return live ?? this.mode
    }

    /**
     * The invocation argv for one resolved spec.
     *
     * `-c` receives the model's command as a single argv element, so no shell
     * quoting layer is involved and the command reaches `nu` byte-for-byte.
     * The sandbox subclass wraps this argv through `ctx.sandbox.confine`, so a
     * confined call still runs under the configured policy.
     */
    argv(spec) {
      const argv = [this.nuPath]
      if (this.noConfigFile) argv.push('--no-config-file')
      argv.push('-c', spec.command)
      return argv
    }
  }
}

/**
 * The plugin's exported value.
 *
 * Two outcomes, decided at module evaluation:
 *
 * - **Nushell is present** → export the executor class. Cordis reads
 *   `static inject` from the exported constructor to resolve services before
 *   construction, so the class must be the export itself, not something built
 *   inside `apply()` (that surfaced as
 *   `cannot get property "sandboxPolicy" without inject`).
 *
 * - **Nushell is absent** → export a no-op `apply` that only reports the status.
 *   The plugin then never claims `ctx.shell`, so the bundled PowerShell executor
 *   keeps it and the command line keeps working. Claiming the slot and then
 *   failing every spawn would leave the user with no working shell at all: the
 *   companion patch disables `pwsh-sandbox`, and nothing would occupy the seam.
 */
/** Resolved base modules, loaded once at module evaluation. */
const BASE = loadBase()

/** Locations the auto-detection probes, quoted in the failure message. */
const SEARCHED = [
  '%LOCALAPPDATA%\\Programs\\nu\\bin\\nu.exe',
  '%USERPROFILE%\\.cargo\\bin\\nu.exe',
  'C:\\Program Files\\nu\\nu.exe',
  'chocolatey\\bin\\nu.exe',
]

/** Resolve `nu`; returns undefined when no candidate exists. */
const NU_PATH = resolveNu(valueOf(undefined))

if (NU_PATH === undefined) {
  // Fail loudly instead of mounting an executor that cannot spawn anything.
  // The companion patch already released `ctx.shell`, so silently no-opping
  // here would leave the seam empty and every command failing with ENOENT.
  throw new Error(
    'nu-executor: 未检测到 Nushell，插件无法启动。\n'
    + '本插件只是接线器，不含 nu 本体，请先安装 Nushell：\n'
    + '  winget install nushell\n'
    + '  scoop install nu\n'
    + '  或从 https://github.com/nushell/nushell/releases/latest 下载 MSI\n'
    + `已查找位置: ${SEARCHED.join(', ')}\n`
    + '装在别处时，在插件配置里用 nuPath 指向 nu.exe。安装后重启 DSH。',
  )
}

const NuExecutor = defineNuExecutor(BASE.base, BASE.schema, NU_PATH)

export { NuExecutor, NU_PATH }
export default NuExecutor
