# Superagent Lite（DSH 插件）

参考 DeepSeek 官方 [`dsh-superagent-prototype`](https://github.com/deepseek-ai/dsh-superagent-prototype) 的 **Router / Worker** 架构思路，在当前 Harness profile 的 Web 侧边栏新增一个 **Superagent 区**：在这个区里添加任务，任务就会以 superagent 模式被统筹——每个任务进入一个独立的执行会话（Worker），由一个常驻统筹会话（Router）统一追踪、接收汇报。

## 与官方原型对照

| 官方原型 | 本插件（Lite） |
| --- | --- |
| GitHub / 飞书 Source → Trigger | 侧边栏面板「添加任务」→ Ticket |
| Engine：Eval → Decision → Mandate → Ticket → Assignment | 精简状态机：queued → working → person/review / blocked → ended |
| 一个 Ticket = 一个独立 Executor Session + 目录 | 一个 Ticket = 一个独立 DSH Session（`superagent-worker-*`） |
| Router 主 Session 只路由、不执行 | Router 会话只接收通知/报告、保持全局图景 |
| Effects 队列（launch / delivery / relay / notice） | 持久化 effects 循环，带指数退避与幂等投递 |
| Outbox / 报告回写 | Worker 在回复末尾输出结构化 `{"superagent_report":...}` JSON，事件监听折叠状态并中继给 Router |
| Web 面板（Overview / Source / Trigger / Eval / Execution / Settings） | 一个面板：状态统计、添加任务、任务列表（打开会话 / 停止 / 重试）、动态日志 |

官方版面向「单 GitHub 仓库 + 独立 profile + agent 账号」，本插件面向「当前工作区随手加任务并在多个会话间统筹」，可直接装在日常 profile。

## 文件

- `index.js` — Host 入口：管理 API（`/superagent-lite/api/*`）、`superagent_task` agent 工具、事件安装
- `engine.js` — 编排引擎：Ticket 状态机、每任务会话、Router 会话、durable JSON store、effects
- `client.js` — Web Client：注册 `sidebar.panellist` 图标与 `main` 面板
- `cordis.patch.yml` — 插入插件行
- `locale/*.json`、`icon.svg` — 显示元数据与图标

## 使用

1. 安装后刷新 Web 页面，侧边栏出现 **Superagent** 图标，点击进入面板。
2. 在输入框写任务，点「添加任务」。任务进入队列，引擎为它创建独立的 Worker 会话并派工。
3. 点「打开统筹会话」查看 Router 会话；每个任务行的「打开会话」进入对应 Worker 会话。
4. 任务可「停止」/「重试」；「暂停」暂停整个编排循环。

面板与 `superagent_task` 工具共用同一套 Engine 操作（`references/user-actions.md` 的 one-operation-two-callers）。

## 状态目录

默认 `$DSH_HOME/profiles/<profile>/superagent-lite/orchestrator.json`（可在 `cordis.patch.yml` 的 `stateDir` 指定）。重启后会恢复未完成工单；`POST /superagent-lite/api/clear-ended` 可清理已结束工单。
