# dsh-plugins

Personal [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugins in one repository.
Every directory under `packages/` is an independent DSH **bundle** — it has its own
`package.json` (declaring `dsh.bundle.patch`), its own `cordis.patch.yml`, its own
version, and can be installed, enabled, disabled and updated on its own.

[English](#packages) | [中文](#中文)

## Packages

| Package | What it does | Platform | Notes |
|---|---|---|---|
| [`@yousen/dsh-workbuddy-browser`](packages/workbuddy-browser) | Drives your own already-logged-in Chrome / Edge through the WorkBuddy browser extension (32 `mcp__workbuddy__*` tools + a skill). | Windows | Needs WorkBuddy running and its browser extension installed. |
| [`@yousen/dsh-novel-mode`](packages/novel-mode) | 小说模式 — a deterministic novel-writing engine: script-gated stages, durable checkpoint/resume, adjudicated subagent workers. | Any | Needs PowerShell 7 (`pwsh`) and Python 3.7+ for the validation gates. |
| [`@yousen/dsh-session-bridge`](packages/session-bridge) | Read-only bridge for local CodeBuddy / WorkBuddy / Codex / Claude Code conversations: search, preview, then bridge one into a new DSH session. | Any | Reads local conversation stores read-only; never transfers tools, permissions or credentials. |
| [`@yousen/dsh-cb-model-sync`](packages/cb-model-sync) | Aggregates and deduplicates the model catalogs of CodeBuddy IDE, WorkBuddy and CodeBuddy Code CLI into DSH, live and without a restart. | Any | Read-only towards all three products; makes no network requests. |
| [`@yousen/dsh-superagent-lite`](packages/superagent-lite) | A sidebar Superagent panel: each task runs in its own worker session, coordinated by one router session. | Any | State lives under `$DSH_HOME/profiles/<profile>/superagent-lite/`. |
| [`@yousen/dsh-learning-quiz`](packages/learning-quiz) | Turns a ```` ```quiz ```` block in an answer into an interactive self-check card with hints, instant feedback and a final score — computed locally in the browser. | Any | Adds a runtime `learning-quiz` skill. |
| [`@yousen/dsh-force-steer`](packages/force-steer) | Makes an inserted prompt interrupt the running turn immediately, instead of waiting for the current model step and its tool calls to finish. | Any | Wraps `sessionController.prompt`; only `steer` prompts for a running, non-subagent session are interrupted. |
| [`@yousen/dsh-one-liner`](packages/one-liner) | Closes every answer with a one-sentence summary bubble rendered from an `oneline` fence, while the answer body stays as long as it needs. | Any | Injects a permanent system-prompt section; the bubble is a prompt-level instruction, not a hard guarantee. |
| [`@yousen/dsh-nu-executor`](packages/nu-executor) | Replaces DSH's command-line backend with Nushell (~57ms startup instead of ~320ms) while keeping every capability unchanged. | Windows | Requires Nushell installed separately; the plugin fails loudly with install instructions when it is missing. |

`codebuddy-plugins/` holds a **CodeBuddy** plugin (not a DSH bundle); see [its own README](codebuddy-plugins/codebuddy-model-sync).

## Install

### One command (recommended on a new machine)

```sh
# Windows PowerShell
irm https://raw.githubusercontent.com/github-yousen/dsh-plugins/main/install.ps1 | iex

# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/github-yousen/dsh-plugins/main/install.sh | sh
```

The script clones this repository into `~/.dsh-plugins` (override with `DSH_PLUGINS_DIR`),
then installs the selected packages into your DSH profile with
`dsh plugin --profile <profile> add <local path>` — a **link** install, so no GitHub
access, no commit pinning and no build-script approval are needed after the clone.

Pick packages and profile without prompts:

```sh
# Windows
.\install.ps1 -All -Profile desktop
.\install.ps1 -Packages session-bridge,learning-quiz -Profile web

# macOS / Linux
./install.sh --all --profile desktop
./install.sh --packages session-bridge,learning-quiz --profile web
```

### From the DSH plugin market (browse + one click)

Add this repository's published index in **Plugins → Discover → Index sources**:

```
https://github-yousen.github.io/dsh-plugins/index.json
```

Every package then appears as a card with its icon, description and version, and
**Install** runs the normal DSH installation (commit-pinned Git source).

### Manual

```sh
git clone https://github.com/github-yousen/dsh-plugins.git
dsh plugin --profile <profile> add /absolute/path/to/dsh-plugins/packages/<name>
```

Or pin a commit from GitHub without cloning:

```sh
dsh plugin --profile <profile> add "git+https://github.com/github-yousen/dsh-plugins.git#<40-hex-commit>&path:/packages/<name>"
```

Restart DSH afterwards so the bundle's patch layer is composed.

## Update

```sh
git -C ~/.dsh-plugins pull
```

Linked packages pick up the new code on the next DSH restart. Installed through the
market instead? Use **Plugins → the bundle → Update**.

## Uninstall

```sh
dsh plugin --profile <profile> remove @yousen/dsh-<name>
```

## Requirements

- DSH 0.2.2-rc.5 or a compatible 0.2.x build (each package's `engines.dsh` is checked on install).
- `git` for the one-command install.
- `dsh` on `PATH` — the Desktop app ships it; see the DSH documentation if you run from npm.

## 中文

个人 DeepSeek Harness 插件合集。`packages/` 下每个目录是一个独立的 DSH **组合包**（bundle）：
自带 `package.json`（声明 `dsh.bundle.patch`）、`cordis.patch.yml` 和版本号，
可单独安装、启用、停用与更新。

| 包 | 作用 | 平台 | 备注 |
|---|---|---|---|
| [`@yousen/dsh-workbuddy-browser`](packages/workbuddy-browser) | 通过 WorkBuddy 浏览器扩展操控你自己已登录的 Chrome / Edge（32 个 `mcp__workbuddy__*` 工具 + 一个技能）。 | Windows | 需要 WorkBuddy 运行，且目标浏览器装好扩展。 |
| [`@yousen/dsh-novel-mode`](packages/novel-mode) | 小说模式 —— 确定性写作引擎：脚本硬门禁、可恢复断点、经证据裁决的子代理。 | 任意 | 校验门禁需要 PowerShell 7（`pwsh`）与 Python 3.7+。 |
| [`@yousen/dsh-session-bridge`](packages/session-bridge) | 只读汇总 CodeBuddy / WorkBuddy / Codex / Claude Code 本地会话：搜索、预览，再衔接到新的 DSH 会话。 | 任意 | 对四类来源只读；不转移工具、权限与凭证。 |
| [`@yousen/dsh-cb-model-sync`](packages/cb-model-sync) | 把 CodeBuddy IDE、WorkBuddy、CodeBuddy Code CLI 的模型清单聚合并去重后同步进 DSH，实时生效、无需重启。 | 任意 | 对三个产品只读，不联网。 |
| [`@yousen/dsh-superagent-lite`](packages/superagent-lite) | 侧边栏 Superagent 区：每个任务在独立执行会话中完成，由一个统筹会话协调。 | 任意 | 状态存于 `$DSH_HOME/profiles/<profile>/superagent-lite/`。 |
| [`@yousen/dsh-learning-quiz`](packages/learning-quiz) | 把回答里的 ```` ```quiz ```` 块变成可交互自测卡片：提示灯泡、逐题即时反馈、总成绩，全部在浏览器本地计算。 | 任意 | 会注册一个运行时 `learning-quiz` 技能。 |
| [`@yousen/dsh-force-steer`](packages/force-steer) | 让插队消息立刻打断正在执行的回合，不再等当前模型步及其工具调用结束。 | 任意 | 包装 `sessionController.prompt`；只中断「正在运行、非子代理会话」的 `steer` 消息。 |
| [`@yousen/dsh-one-liner`](packages/one-liner) | 每次回答结尾都跟一个「一句话」气泡，正文仍可按需长篇展开。 | 任意 | 注入常驻系统提示词段落；气泡是提示词约束，非硬保证。 |
| [`@yousen/dsh-nu-executor`](packages/nu-executor) | 把 DSH 命令行后端换成 Nushell（启动约 57ms，原 pwsh 约 320ms），其余能力完全不变。 | Windows | 需自行安装 Nushell；未安装时插件会报错并给出安装命令。 |

### 安装

```powershell
# Windows PowerShell 一键装全部
irm https://raw.githubusercontent.com/github-yousen/dsh-plugins/main/install.ps1 | iex
```

```sh
# macOS / Linux 一键装全部
curl -fsSL https://raw.githubusercontent.com/github-yousen/dsh-plugins/main/install.sh | sh
```

脚本把仓库克隆到 `~/.dsh-plugins`（用 `DSH_PLUGINS_DIR` 可改），再用
`dsh plugin --profile <profile> add <本地路径>` 装入 profile —— **link 方式**安装，
克隆之后不需要再访问 GitHub，也不需要构建脚本授权。

指定包与 profile：

```powershell
.\install.ps1 -All -Profile desktop
.\install.ps1 -Packages session-bridge,learning-quiz -Profile web
```

也可以在 **插件 → 发现 → 索引源** 里添加本仓库发布的索引，用卡片一键安装：

```
https://github-yousen.github.io/dsh-plugins/index.json
```

手动安装：

```sh
git clone https://github.com/github-yousen/dsh-plugins.git
dsh plugin --profile <profile> add <仓库绝对路径>/packages/<包名>
```

装完重启 DSH，让 bundle 的 patch 层生效。

### 更新 / 卸载

```sh
git -C ~/.dsh-plugins pull                       # 更新（重启 DSH 后生效）
dsh plugin --profile <profile> remove @yousen/dsh-<包名>   # 卸载
```

## License

MIT, unless a package's own `LICENSE` says otherwise. See [LICENSE](LICENSE).
