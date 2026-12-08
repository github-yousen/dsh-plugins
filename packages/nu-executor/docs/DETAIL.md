# Nushell 终端

把 DSH 的命令行后端从 PowerShell 换成 Nushell。启动从约 320ms 降到约 57ms，**能力一模一样**。

## 它做了什么

DSH 的命令执行并不直接绑死 PowerShell。它走 `ctx.shell` 这一层抽象，官方实现是 `PwshLocalExecutor`——而它的所有能力（超时、中断、后台任务、输出收集与截断）都委托给了 `ctx.subprocess`，真正决定"跑哪个程序"的只有 `argv()` 一个方法。

所以这个插件的全部内容就是：**继承官方实现，只换掉 `argv()`**。

```
官方：  [pwsh.exe, -NoLogo, -NoProfile, -NonInteractive, -Command, <命令>]
本插件：[nu.exe, --no-config-file, -c, <命令>]
```

其余每一行代码都还是官方的。这不是"我重新实现了一遍"，而是"我把启动的那个程序换了"。

## 为什么要继承而不是重写

一个独立的 `ShellExecutor` 实现要自己处理大约 450 行生命周期细节：spawn 失败如何结算、provider 拒绝如何落到 stderr、超时与中止谁算"首要原因"、截断后 spill 文件怎么给、`kill()` 怎么保证幂等。**任何一处写偏，就是能力退化**。

这也正是这个插件存在的意义：它不可能写偏，因为它没有重写。

## 能力核对

我逐项实测了 31 项，全部通过：

- **退出码**：`exit 42` 得到 42；外部命令 `^cmd /c "exit 3"` 得到 3
- **流分离**：stdout 与 stderr 各自独立，不互串
- **超时**：超时标 `timedOut` 而非 `aborted`，且回显实际 `timeoutMs`
- **中止**：手动取消标 `aborted` 而非 `timedOut`
- **工作目录**：`workdir` 正确生效
- **环境变量**：`env` 与受管的 `dshEnv` 都能注入
- **截断**：超限标 `truncated` 并给出 spill 文件路径
- **后台句柄**：`readOutput` 增量、`kill()` 生效、二次 `kill()` 幂等返回 false
- **默认值与钳制**：`resolve()` 的默认超时、上限、`onExpiry` 均一致

## 一处已知差异

在 `nu -c` 模式下，Nushell **内部命令**的 `$in` 读不到进程标准输入；但**外部命令**（`^cmd`、`^pwsh` 等）能正常收到。

影响评估：DSH 的命令行工具**从不向模型暴露 stdin**，而内部用到 stdin 的地方（git、gh、插件管理等）走的是各自的服务，不经过 `ctx.shell`。所以实际使用中感受不到这个差异。

如果你有自建插件往 `ctx.shell` 传 stdin 且依赖 Nu 内部命令读取，这是唯一的注意点。

## 使用前必须知道

**Nushell 得先装好，但没装也不会出事。** 插件只是个接线器，不含 nu 本体。它在激活时探测 nu：

- **找到了** → 接管命令行，日志显示 `命令行后端 = Nushell（路径）`
- **没找到** → **直接退出，完全不碰命令行**，PowerShell 照常工作；日志写明
  `未检测到 Nushell，命令行保持原样 = PowerShell` 以及查找过的位置

所以装错或忘装，最坏的结果只是"插件没生效"，不会让你的命令执行瘫痪。装好 nu 后重启 DSH 即可接管。

**命令语法会变。** 模型能读懂 nu 的报错并自己调整，但您手工敲的时候要注意：

- 环境变量是 `$env.NAME`（不是 `$env:NAME`）
- 跑外部程序加 `^` 前缀，比如 `^git status`（不加也能跑，但加 `^` 更稳）
- 管道传的是**结构化表格**，不是文本——`ls | where size > 1mb` 这种写法在 PowerShell 里做不到

日常的 `git`、`npm`、`node`、以及直接调 `.exe` 都照旧，基本无感。

## 想退回

停用或卸载插件即可，命令行立刻回到 PowerShell，所有配置自动恢复。不需要手工改任何东西。
