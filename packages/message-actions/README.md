# Message actions

[中文](#中文) | Edit and rewind from any message you sent.

Two buttons appear beside every message you sent:

| Button | What it does |
|---|---|
| **Edit** | Opens the message text in an editor. Saving cuts a new session just before that message and sends the edited text into it. |
| **Rewind** | Cuts a new session that ends at that message and opens it, so everything after it is gone. |

## Why a new session

DSH's session log is append-only, and the Session Controller has no command that
removes landed events — its `updateQueue` edits and removes apply only to input
that has not been admitted yet. A rewind is therefore a **fork** at an exact
event boundary, which DSH already supports.

That shape has a useful property: nothing is destroyed. A mistaken rewind costs a
session switch, not lost history — the original conversation is still in the
session list.

## Configuration

| Field | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Set `false` to remove the buttons. |
| `confirmRewind` | `true` | Ask before a rewind, which drops later events from the new session. |
| `confirmEdit` | `false` | Ask before resending an edited message, which also rewinds. |

## How the row is rendered

This bundle registers the `user` key of `conversation.chat.node`, which replaces
the shipped user-row renderer. The bubble itself is delegated to the
`conversation.chat.user.content` Factory — the same one the host uses — so the
text, attachments and reference summary look unchanged.

`conversation.chat.user.before` is the obvious home for a decoration, but its
owner props are only `{ source, kind }`, and `source` for an ordinary message is
`{ kind: 'user' }`. A rewind must address an exact event `seq`, so that slot
cannot carry this feature.

## Limitations

- **A rewind switches sessions.** The original stays intact and is listed as the
  parent, but you land in a new one.
- **Images and files are not editable.** The editor holds the message's text;
  attachments and other blocks are carried into the forked session unchanged.
- **No agent tool.** Rewinding a conversation is a user-only action, so the model
  cannot perform it.
- **A running turn is not interrupted.** Forking while the session is busy cuts
  at the current event boundary, which may be mid-turn.

## 中文

在你发出的每条消息旁出现两个按钮：

| 按钮 | 作用 |
|---|---|
| **编辑** | 把消息文本放进编辑框。保存时会在该消息之前切出新会话，并把改好的文本发进去。 |
| **回退** | 切出一个截止到该消息的新会话并打开它，其后的内容全部消失。 |

**为什么是新会话**：DSH 的会话日志只能追加，Session Controller 没有删除已落盘事件的命令
（`updateQueue` 的 edit/remove 只作用于尚未进入回合的队列输入）。所以回退是按精确事件边界
**fork**，这是 DSH 已有的能力。

这个形态有个好处：**什么都不销毁**。回退错了只是切换会话，不是丢失历史——原对话仍在会话
列表里。

**配置**：`enabled`（默认 true，关掉即移除按钮）、`confirmRewind`（默认 true，回退前询问）、
`confirmEdit`（默认 false，编辑重发前询问）。

**渲染方式**：本插件注册 `conversation.chat.node` 的 `user` key，覆盖宿主自带的用户行渲染器。
气泡本身委托给 `conversation.chat.user.content` 工厂（与宿主同一个），因此文本、附件、引用
摘要的外观保持不变。

**限制**：回退会切换会话；编辑框只改文本，图片与附件原样带入；没有 agent 工具（回退是仅用户
操作）；不会打断正在执行的回合。

## License

MIT. See [LICENSE](LICENSE).
