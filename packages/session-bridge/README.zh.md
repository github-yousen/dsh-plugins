# DSH 通用会话桥

[English](README.md)

在 DeepSeek Harness 内汇总 **CodeBuddy、WorkBuddy、Codex、Claude Code** 本地会话。支持标题／目录／ID 搜索、最近文本预览和衔接到新的 DSH 会话。

已按独立 bundle 格式打包，可直接被插件管理器安装。

## 安装

需要 DSH **0.2.2-rc.5 或兼容的后续 0.2.x**、Node **24+**，以及带 Connection、Session Controller、Tools 的浏览器／Desktop profile。DSH Desktop 使用自带运行时。

- 在当前 DSH 的 **插件 → 添加插件** 里选择本包目录（`<仓库>/packages/session-bridge`）或 `.tgz`。
- CLI（钉住 commit 的 git 安装）：`dsh plugin --profile <实际profile> add "git+https://github.com/github-yousen/dsh-plugins.git#<40位commit>&path:/packages/session-bridge"`。
- CLI（本地检出）：`dsh plugin --profile <实际profile> add <仓库>/packages/session-bridge 的绝对路径`。
- Desktop 通常使用 `desktop`，不要误装到 `web`。
- 安装后刷新现有 DSH 页面。若工具报告必须重启，由当前 Desktop／Host 按提示重启；不要另起服务器替换现有 GUI。

仓库地址：<https://github.com/github-yousen/dsh-plugins/tree/main/packages/session-bridge>

无安装脚本、无原生依赖、无需构建。Host 配置 schema 复用 DSH 已安装的 schemastery，不复制整套 Harness 依赖。

## 使用

1. 打开侧栏 **会话桥**，展开四类来源之一。
2. 按会话标题、原工作目录或 ID 搜索。
3. 展开行查看最近文本；悬停相对时间可看完整“最后活动”日期。
4. 点击 **衔接到 DSH**，在原工作目录创建新 DSH 会话并继续。

衔接会将摘录发送给当前 DSH 模型，按模型产生正常的 token／API 费用。列表和预览不调用模型。原工作目录不存在、不是本机绝对路径或没有可读文本时，按钮禁用／Host 拒绝衔接，不会擅自换目录。

状态区分：可用、部分可读、未发现目录、无会话、读取失败、禁用。读取提示只展示本地路径和安全错误码，不展示凭证或异常正文。

## 数据源

| 应用 | 当前格式 | 兼容与限制 |
|---|---|---|
| CodeBuddy | `codebuddy.db` 的 `conversations` 表 + `projects/<slug>/<runtimeId>.jsonl` | 优先官方／自定义标题、新活动与运行时ID映射，旧 `CodeBuddyExtension/Data` 兜底；新旧同 ID 去重，已删除记录不复活 |
| WorkBuddy | `workbuddy.db` 的 `sessions` 表 + `projects/<slug>/<id>.jsonl` | 旧 sidebar snapshot 兜底，数据库只读 |
| Codex | `sessions/YYYY/MM/DD/rollout-*.jsonl` + 可选 `session_index.jsonl` | canonical session_meta、文本消息与旧事件兼容；排除子代理／internal／attached thread，归档默认不读 |
| Claude Code | `projects/<slug>/<uuid>.jsonl` + 可选 `sessions-index.json` | 排除 sidechain、subagents、系统／工具／命令正文；UUID去重，保守跟随当前parent/leaf链，不拼接缺失父链 |

默认根为 `~/.codebuddy`、`~/.workbuddy`、`~/.codex`、`~/.claude`。可通过配置指定目录；否则按各产品环境变量／默认值识别。Claude Code 的专用 `projects` 根可以是 junction，并透明说明实际解析路径；更下级目录／文件链接不跟随。不读取认证、Cookie、API Key 或通用用户设置来寻找会话。

## 配置与工具

在 DSH 插件详情的标准配置编辑器修改，插件不会手写用户的 profile 文件。

| 字段 | 默认值 | 作用 |
|---|---|---|
| `codebuddyHome` / `workbuddyHome` / `codexHome` / `claudeHome` | 空 | 覆盖产品根目录；空时取环境／默认值 |
| `codebuddyData` | 空 | 旧版 CodeBuddyExtension/Data 根 |
| `enabledApps` | 四类全开 | 要扫描的来源 |
| `maxSessions` | 100 | 每类显示上限，1–300 |
| `contextTurns` | 12 | 最近文本消息数，1–40，不是完整问答对数 |
| `maxScanFiles` | 2000 | 每类扫描文件预算，100–10000 |
| `includeArchived` | false | 额外列出 Codex 归档 |

Agent 工具与界面共用 Host 实现：

```text
session_bridge({action:"list",app:"claude-code",query:"tests",limit:20})
session_bridge({action:"preview",app:"codex",id:"会话ID"})
session_bridge({action:"bridge",app:"claude-code",id:"会话ID",requestId:"本次唯一请求ID",start:false})
```

`start:false` 只准备上下文，不唤醒 Agent、不调用模型；界面按钮用 `start:true`。重试同一次衔接复用 `requestId`，避免插件存活期间重复建会话；插件存活期间最多1000次请求，容量满时拒绝新建、不驱逐旧回执；跨重启不是 exactly-once。

## 会话归属（工作区）

衔接出的新会话会登记到其目录对应的**已注册工作区**，因此出现在侧栏对应分组下，而不是「未分组」。

- 目录没有对应工作区时，按 `cwd` 创建，会话会落在「未分组」。
- 早期版本（本修复前）创建的桥接会话未登记工作区，可用 `session_bridge({action:"attach",sessionId:"…"})` 补登记；重复调用安全。
- 桥接会话的活动时间来自源应用，可能比本地会话旧，于是会排在分组末尾、被「展开其余 N 个会话」折叠。用 `session_bridge({action:"pin",sessionId:"…"})` 置顶即可常驻前部；`unpin` 取消。**衔接时会自动置顶**，返回里带 `pinned`。
- **衔接只跑一次「已同步」确认轮**：DSH 的侧栏会隐藏 `blank` 会话（只有收到 `turn/start` 才解除），所以衔接会发一条明确指令，要求模型**只回复「已同步」**、不得分析或继续旧任务。实测回包内容恰为 `已同步`、0 次工具调用、1 轮结束。之后由你提问。
- 传 `start: false` 可完全静默（连这次确认也不跑），但会话会保持 `blank`，侧栏不显示，需打开它或发消息。返回值里 `sidebarVisible:false` 与 `sidebarNote` 会说明。

## 安全和边界

- 原应用的目录、数据库、历史始终只读。衔接仅创建新的 DSH 会话。
- 衔接是**有限文本背景**，不是原样事件导入；不转移旧工具、权限、Goal、检查点、终端状态、图片／附件、思考过程或凭证。
- 外部文本按不可信历史框定，清除角色／包装分隔符。提示词边框不是安全沙箱，继续工作仍由当前用户授权与 DSH 策略控制。不读取／转移凭证文件或状态，但历史正文自身可能含敏感信息，发送前请查看完整摘录。
- 通常每日志只读 **64 KiB 头 + 256 KiB 尾**，并有文件／目录／总字节预算。超大记录和中间历史会遗漏，部分可读状态明确提示。
- 最近时间取真实聊天／工具或目录记录时间；复制文件、修改标题、压缩元数据不冒充聊天活动。
- “天”按完整24小时算，不是跨日历日期；时间标签每分钟更新，刷新才重读历史。
- `/api/session-bridge` 注册在 DSH 认证 Connection 内，遵守同源、Host 和 owner 检查，不开放无认证 localhost 接口。
- Windows 本机已进行适配检查；macOS/Linux路径处理与格式可移植，但未进行对应系统真实运行验收。
- 停用后入口/API/工具卸载，已建 DSH 会话仍保留。

## 验证与打包

```sh
npm test
npm run check
npm pack --ignore-scripts --pack-destination dist
```

测试只创建独立临时 fixtures 并清理，不操作真实会话。打包 allowlist 不包含任何本机历史或验证转储。

## 许可

MIT，见 [LICENSE](LICENSE)。
