# @yousen/dsh-nu-executor

把 DSH 的命令行后端从 PowerShell 换成 **Nushell**，启动耗时从约 **320ms 降到约 57ms**，其余能力不变。

## 为什么可能

DSH 的命令执行走 `ctx.shell` 抽象层，官方 `PwshLocalExecutor` 把**所有能力**（超时、中断、进程管理、输出收集/截断、后台句柄）都委托给 `ctx.subprocess`。真正决定"跑哪个程序"的只是它的 `argv()` 方法。

本插件的全部实现就是**继承它、覆写 `argv()`**：

```js
argv(spec) {
  return [nuPath, '--no-config-file', '-c', spec.command]
}
```

因此**没有任何能力是重新实现的**——它们全部继承自官方代码，不存在"我可能写错"的风险。

## 能力对照（31 项实测全通过）

| 能力 | 状态 |
|---|---|
| 退出码透传（`exit 42` → 42，外部命令同样） | ✅ 一致 |
| stdout / stderr 分离 | ✅ 一致 |
| 超时 `timedOut` 与中止 `aborted` 的**首要原因**判定 | ✅ 一致 |
| `workdir` 生效 | ✅ 一致 |
| `env` / `dshEnv` 注入 | ✅ 一致 |
| 大输出截断 + spill 文件 | ✅ 一致 |
| 后台句柄 `readOutput` / `kill` / `done`（含幂等） | ✅ 一致 |
| `resolve()` 默认值与上限钳制 | ✅ 一致 |
| stdin | ⚠️ 见下 |

**唯一差异**：`nu -c` 模式下 Nu 内部命令的 `$in` 拿不到进程 stdin，但**外部命令（`^cmd`、`^pwsh`）可以正常收到**。由于 DSH 的 `tool-pwsh` 从不向模型暴露 stdin（仅内部 hooks 桥接使用，而那些不经过 `ctx.shell`），实际使用中**无感知差异**。

## 安装

```sh
dsh plugin --profile desktop add <本包绝对路径>
```

然后是**关键一步**：`ctx.shell` 每个上下文只允许一个实现，必须禁用原有的 pwsh 后端。本包的 `cordis.patch.yml` 已包含：

```yaml
- id: pwsh-sandbox
  disabled: true
```

装好后重启 DSH 生效。

## 前置条件

- **Nushell 必须已安装**。本插件只是一个接线器，**不含 nu 本体**。
- 自动探测顺序：`%LOCALAPPDATA%\Programs\nu\bin\nu.exe` → `%USERPROFILE%\.cargo\bin\nu.exe` → `C:\Program Files\nu\nu.exe` → `chocolatey\bin\nu.exe`。
- 没装的话：`winget install nushell`，或从 [nushell.sh](https://www.nushell.sh/) / GitHub Releases 下载 MSI。
- 也可用 `nuPath` 配置直接指定绝对路径。

### 找不到 Nushell 时会怎样

**不会破坏你的命令行。** 插件在激活时探测 nu，两种情况：

| 探测结果 | 插件行为 | 命令行实际后端 |
|---|---|---|
| 找到 nu | 占用 `ctx.shell` | **Nushell** |
| **找不到** | **直接退出，不占用 `ctx.shell`** | **PowerShell（原样不变）** |

也就是说：装了插件但没装 nu，命令行**照常是 PowerShell**，一切照旧，只是插件没起作用。插件会在日志里写一行状态：

```
nu-executor: 未检测到 Nushell，命令行保持原样 = PowerShell。
已查找: %LOCALAPPDATA%\Programs\nu\bin\nu.exe, ... 
安装后可重启 DSH，或在插件配置里用 nuPath 指向 nu.exe。
```

找到 nu 时的状态行：

```
nu-executor: 命令行后端 = Nushell（C:\Users\...\nu.exe）
```

装好 nu 后**重启 DSH**，插件就会接管；想切回去，停用插件即可。

## 配置

| 字段 | 默认 | 含义 |
|---|---|---|
| `nuPath` | 自动探测 | `nu` 可执行文件路径；显式设置时跳过探测，直接用它 |
| `noConfigFile` | `true` | 跳过 `config.nu`，保证启动快且跨机一致 |
| `timeoutMs` | 120000 | 单次执行默认超时 |
| `maxTimeoutMs` | 600000 | 超时上限 |
| `maxOutputBytes` | 64000 | 单流内存上限，超出落盘 |
| `graceMs` | 2000 | 终止宽限期 |

## 换了之后命令怎么写

**这是需要注意的**：Nushell 语法与 PowerShell 不同。模型写命令时会按 nu 的语法生成（它能读懂报错并自我修正），但您如果手工输入，需要知道差异：

| 用途 | PowerShell | Nushell |
|---|---|---|
| 环境变量 | `$env:NAME` | `$env.NAME` |
| 列目录 | `Get-ChildItem` / `ls` | `ls` |
| 过滤 | `Where-Object { $_.X -gt 1 }` | `where x > 1` |
| 外部命令 | 直接写 | `^git status`（`^` 强制外部） |
| 转义 | `` ` `` | `$"..."` 插值 |

好消息是 **`.exe` 调用、`git`、`npm` 这些用法不变**，日常命令基本无缝。

## 卸载

```sh
dsh plugin --profile desktop remove @yousen/dsh-nu-executor
```

卸载后 `pwsh-sandbox` 的禁用也随之解除，命令行立刻回到 PowerShell。**不需要**手工改回任何配置。

## 实测数据

| Shell | 冷启动中位数（25 轮，预热后交替执行） |
|---|---|
| cmd | 30.8 ms |
| bash（`usr/bin/bash`） | 39.1 ms |
| **nu** | **55.1 ms** |
| pwsh | 316.2 ms |

换到 nu 每条约省 **260ms**。注意 Git Bash 要用 `usr\bin\bash.exe`，用 `bin\bash.exe` 那个 40KB 包装器会多付 32ms。
