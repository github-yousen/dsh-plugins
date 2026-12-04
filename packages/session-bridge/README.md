# Session bridge for DeepSeek Harness

[中文](README.zh.md)

A local, read-only conversation bridge for **CodeBuddy, WorkBuddy, Codex and Claude Code**. Search local conversation titles, workspaces and IDs, preview a bounded recent transcript, then open a **new** DSH conversation in the recorded workspace.

This is a standalone DSH bundle, compatible with the normal Plugin Manager and packaging conventions.

## Install

Requires DSH **0.2.2-rc.5 or a compatible newer 0.2.x build**, Node **24+**, and a browser-facing profile with Session Controller, Connection and Tools. DSH Desktop supplies its own Node runtime.

- In DSH, open **Plugins → Add plugin** and choose this package directory (`<repo>/packages/session-bridge`) or a packaged `.tgz`.
- With the DSH CLI, from a git checkout pinned to a commit:
  `dsh plugin --profile <your-profile> add "git+https://github.com/github-yousen/dsh-plugins.git#<40-hex-commit>&path:/packages/session-bridge"`.
- With the DSH CLI, from a local checkout:
  `dsh plugin --profile <your-profile> add /absolute/path/to/dsh-plugins/packages/session-bridge`.
- Desktop normally uses the **desktop** profile, not **web**. Install into the running profile.
- Refresh the existing DSH page after installation; do not start another web server. If Plugin Manager reports restart-required, follow the owning Desktop/Host restart instruction.

Repository: <https://github.com/github-yousen/dsh-plugins/tree/main/packages/session-bridge>

If the older `@local/cb-wb-bridge` is installed, disable that bundle after this one activates to avoid duplicate Session bridge entries. It is safe to retain the old package as a rollback copy; neither package modifies external conversation stores.

No install/build scripts or native dependencies are needed. DSH's installed `@deepseek-ai/schemastery` provides the Host config schema; it is declared as an optional peer rather than bundled as a second Harness runtime.

## Use

1. Open **Session bridge** in the sidebar.
2. Expand a source: CodeBuddy, WorkBuddy, Codex or Claude Code.
3. Search by title, recorded workspace or session ID.
4. Expand a conversation to preview recent text. Hover its relative time for exact **last activity**.
5. **Bridge** creates a new DSH conversation and runs it with the excerpt. The current DSH model receives that text; normal token/API costs apply.

Source status distinguishes Ready, Partially readable, Missing, Empty, Error and Disabled. A missing application directory is not an execution failure. Read notices name the affected local source path and safe diagnostic code, never file contents or credentials.

Unavailable/missing workspaces and conversations without readable text cannot be bridged. This version deliberately does not guess a different workspace or reuse the original app's permissions.

## Source formats

| Source | Local catalog and history | Notes |
|---|---|---|
| CodeBuddy | `codebuddy.db` / `conversations`, `projects/<slug>/<runtimeId>.jsonl`; old `CodeBuddyExtension/Data/**/history/...` as fallback | Official/custom titles, runtime ID aliases, deletion markers and current activity take precedence over stale IDE indexes. |
| WorkBuddy | `workbuddy.db` / `sessions`, `projects/<slug>/<id>.jsonl`; legacy sidebar snapshot fallback | SQLite is opened read-only; the selected catalog is authoritative. |
| Codex | `sessions/YYYY/MM/DD/rollout-*.jsonl`, optional `session_index.jsonl` | Reads canonical `session_meta`, visible messages and compatible events. Child/internal/attached threads are excluded. Archives are opt-in. |
| Claude Code | `projects/<slug>/<uuid>.jsonl`, optional `sessions-index.json` | UUID deduplication and a conservative parent/leaf chain avoid joining unrelated branches. Subagents/sidechains and tool/command/summary-only logs are excluded. |

Known default roots: `~/.codebuddy`, `~/.workbuddy`, `~/.codex`, `~/.claude`. Explicit root settings override environment/default discovery. Codex uses `CODEX_HOME`; Claude Code uses `CLAUDE_CONFIG_DIR`; Buddy products use their named config directory environment variables.

A configured home may redirect through the operating system. Claude Code's dedicated `projects` root may be a junction (reported explicitly); links below that root are not followed. No auth, cookie, API-key or general settings files are inspected to find conversations.

## Configure

The bundle's Config schema is exposed in the normal DSH Plugins configuration editor. There is no custom profile-file writer.

| Field | Default | Meaning |
|---|---|---|
| `codebuddyHome` | empty | Current CodeBuddy config root; environment/default when empty |
| `codebuddyData` | empty | Legacy CodeBuddyExtension/Data root |
| `workbuddyHome` | empty | WorkBuddy root |
| `codexHome` | empty | Codex root |
| `claudeHome` | empty | Claude Code root |
| `enabledApps` | all four | Sources to scan |
| `maxSessions` | 100 | Maximum listed sessions per source, 1–300 |
| `contextTurns` | 12 | Maximum recent text messages, 1–40 (messages, not full user/assistant pairs) |
| `maxScanFiles` | 2000 | Source discovery budget, 100–10000 |
| `includeArchived` | false | Include Codex archived rollouts |

The agent tool exposes the same operations as the UI:

```text
session_bridge({ action: "list", app: "claude-code", query: "tests", limit: 20 })
session_bridge({ action: "preview", app: "codex", id: "session-id" })
session_bridge({ action: "bridge", app: "claude-code", id: "session-id", requestId: "one-unique-request", start: false })
```

`start:false` prepares context without waking the new Agent or sending a model request. The UI Bridge action uses `start:true`. Reuse the same request ID only to retry the same bridge request; successful/partially created receipts are retained for the current plugin lifetime. Capacity is limited to 1000 requests per plugin lifetime; new requests fail at capacity rather than evicting old receipts. This is **not cross-restart exactly-once delivery**.

## Workspace grouping

A bridged Session is registered in the **Workspace already registered for its source directory**, so it appears under that project in the sidebar instead of “Ungrouped”.

- Without a matching Workspace the Session is created by `cwd` and does land under “Ungrouped”.
- Sessions bridged before this fix were never registered; call `session_bridge({action:"attach",sessionId:"…"})` to group one. Repeated calls are safe.
- A bridged Session carries its source application's activity time, which can be older than local sessions — so it can sort last and be folded behind “show remaining”. Use `session_bridge({action:"pin",sessionId:"…"})` to keep it at the top; `unpin` reverses it. Bridging pins automatically and reports `pinned`.
- **Bridging runs exactly one acknowledgement turn.** The sidebar hides a `blank` Session, and `blank` clears only on a `turn/start`, so the bridge instructs the model to reply with nothing but `已同步` and to skip all analysis. Verified: the reply is exactly `已同步`, with zero tool calls and one closed turn. Ask your own question afterwards.
- `start: false` skips even that turn; the Session then stays `blank`, the sidebar hides it, and the result reports `sidebarVisible: false` with a `sidebarNote`.

## Safety and limitations

- Original applications' histories/catalogs remain read-only. The new DSH conversation is the only application state created by Bridge.
- A bridge is **a bounded excerpt**, not a faithful event import. Original tool calls, reasoning, images/files, goals, checkpoints, terminal state and permissions are not replayed or transferred.
- Every imported excerpt is framed as untrusted data; roles/wrapper delimiters are neutralized. Prompt framing is not a security sandbox, and the current DSH policies still govern continuation. Credentials files/state are not read or transferred, but historical text itself may contain sensitive information: review the full visible excerpt before sending.
- Source files are read in bounded windows, normally **64 KiB head + 256 KiB tail**; large intermediate history and giant records may be omitted. Each message is clipped to a short excerpt. Partial state is visible.
- File/directory/byte budgets can omit conversations beyond the inspected corpus. Latest activity means latest visible conversational/tool timestamp or the catalog timestamp, not the filesystem copy time; a timestamp fallback is marked where available.
- Relative “days” mean complete 24-hour intervals, not calendar-day differences. Time labels advance without rescanning; Refresh reloads the stores.
- The authenticated DSH Connection owns the `/api/session-bridge` route, including Host/Origin and owner checks. It is not an unauthenticated localhost service.
- Windows is locally exercised. Path handling is portable and other platforms are declared, but macOS/Linux real application stores are not machine-tested here.
- Disabling unloads UI/API/tools. DSH conversations already created remain.

## Local checks and packaging

```sh
npm test
npm run check
npm pack --ignore-scripts --pack-destination dist
```

Tests use owned temporary fixture directories and remove them after execution. The packaged `files` allowlist contains only code, docs and artwork — never local conversations or verification dumps.

## License

MIT. See [LICENSE](LICENSE).
