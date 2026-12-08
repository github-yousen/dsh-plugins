# @yousen/dsh-force-steer

让插队消息**立刻打断**正在执行的回合，而不是等当前模型步及其工具调用结束。

## 问题

DSH 提交消息有两种投递模式：

| 模式 | Agent 调用 | 进入的队列 | 何时被读取 |
|---|---|---|---|
| `queue` | `agent.followup()` | `inbox.nextTurn` | 下一回合 |
| `steer` | `agent.steer()` | `inbox.nextStep` | 下一个**步边界** |

一个「步」= 一次模型调用 + 它请求的全部工具执行。所以即使选了 `steer`，插队消息也要等模型把当前这一步想完、工具全部执行完才会被读到——你本想打断的工作，反而要先做完。

## 做法

插件包装 `sessionController.prompt`：当一条 `steer` 消息到达、且目标 Agent 正处于活动状态时，先调用 `agent.cancel({ kind: 'user' }, { keepInbox: true })` 中断当前活动，再按原路径投递消息。

- `cancel` 会 abort loop 持有的 `AbortController`，正在进行的请求立即解开，未派发的工具调用被放弃。
- 中断后 driver 收敛时若 `wakeRequested && inbox.hasPending` 会重放唤醒，重放的唤醒开启新回合，新回合立刻领取刚插入的消息。
- 净效果是**中断**，而不是等待。

## 安全边界

| 情况 | 行为 |
|---|---|
| `queue` 模式 | **从不中断**，那是调用方明确的「这一回合之后」 |
| Agent 空闲（`status !== 'running'`） | 没有可中断的东西，走原路径 |
| 空内容消息（生成续写） | 走 `runMaintenance`，不中断——那会打断正要续写的工作 |
| 子代理会话（`header.origin === 'subagent'`） | 不中断，与官方 `cancel` 端点同款保护 |
| 取消失败 | 记录警告并**继续投递**，绝不因中断失败而丢消息 |
| 已有排队消息 | `keepInbox: true` 保留，不会被清空 |

## 配置

| 字段 | 默认 | 含义 |
|---|---|---|
| `enabled` | `true` | 设为 `false` 停止拦截 |
| `logInterrupts` | `false` | 每次中断记一行日志（中断是预期行为，默认不吵） |

## 卸载

```sh
dsh plugin --profile <profile> remove @yousen/dsh-force-steer
```

停用即恢复原生 `steer` 行为（等步边界），不改变任何已存数据。

## 实现要点

`bindTypertRemote` 只持有 service 对象引用（`{ service, serviceKey, namespace }`），不缓存方法引用，所以用实例自有属性遮蔽原型方法即可被 Gateway 解析到。插件在 `ctx.effect` 的清理函数里把原方法还原，且只在「当前安装的仍是我们的包装」时才还原，避免覆盖别人后装的补丁。
