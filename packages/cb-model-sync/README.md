# Buddy model sync

A Host-only DSH bundle that keeps the `codebuddy` provider's model list in
`dsh-llm-pi-ai` in sync with all three Buddy products on this machine, with
automatic deduplication.

## Sources

| Source | Read from | What it contributes |
| --- | --- | --- |
| `ide` | CodeBuddy IDE `state.vscdb` → `CodeBuddy-Product-Cache:*` (gzip+base64) | IDE craft-agent model list (47 models) |
| `workbuddy` | `~/.workbuddy/cache/acc-product-config-v3-*.json` (newest by mtime) | WorkBuddy cli-agent list, including models not yet in the IDE (e.g. `minimax-m4`) |
| `cli` | CodeBuddy Code CLI `--model` list (cached 24h) + `product*.json` metadata | CLI-selectable official models (`claude-sonnet-4.6`, `gemini-3.1-pro`, …) |

All three are read-only, local, and require no network requests.

## Deduplication

- IDs are normalised before comparison: lowercase, strip `custom-local:`/`custom:`
  prefixes, and strip `-ioa` / `-aicc` / `-internal` / `-pay` / `-1m` suffixes.
- One entry per normalised ID; the richest definition wins, with source
  priority `ide > workbuddy > cli` (IDE is the DSH gateway's own catalog).
- `custom-local:*` models are excluded by default: they address third-party
  gateways (opencode etc.) that DSH's `copilot.tencent.com/v2` route cannot
  serve. Set `includeCustomLocal: true` only if you route them yourself.
- Non-chat models (image/video/completion/codewise/default-model) are filtered.
- Models already configured locally are kept (`keepExtraModels`), so an
  in-flight session is never broken by a cloud list change. If the currently
  selected default model disappears entirely, the sync is skipped.

## Dynamic update

- First sync 4 seconds after activation, then every 60 seconds; only writes
  when the merged list differs.
- Publishes through `configEditor.edit()` on the volatile `providers` field:
  the running `llm-pi-ai` adapter receives the new models and the next request
  uses them, with no restart. Builder HMR transactions are exited explicitly.
- Endpoint, credential, headers, compat and retry policy are preserved.

## Configuration

| Field | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Set `false` to stop syncing. |
| `provider` | `codebuddy` | Route key inside `llm-pi-ai.providers`. |
| `sources` | `[ide, workbuddy, cli]` | Which products to aggregate. |
| `includeCustomLocal` | `false` | Include CLI `custom-local:*` models. |
| `keepExtraModels` | `true` | Keep models already configured locally. |
| `sortMode` | `source` | `alphabetical` = sort all models by ID (numeric-aware); `source` = keep the cloud's own order (IDE craft → WorkBuddy → CLI → local leftovers). |
| `intervalMs` | `60000` | Poll interval, minimum 10000. |
| `initialDelayMs` | `4000` | Delay before first sync (HMR settles first). |
| `stateDbPath` | auto | Override CodeBuddy IDE `state.vscdb`. |
| `workBuddyCacheDir` | `~/.workbuddy/cache` | Override WorkBuddy cache dir. |
| `cliPath` | auto | Override `codebuddy-code.cmd` path. |
| `cliProductDir` | auto | Override CLI package directory. |
| `cliModelsPath` | `~/.codebuddy/models.json` | User custom models. |
| `cliHelpCachePath` | `~/.dsh/dsh-cb-model-sync-cli-help.json` | CLI `--model` list cache. |
| `cliHelpMaxAgeMs` | `86400000` | Cache lifetime (min 60000). |

## Verification

After installation, check the log line `cb-model-sync: synced N models from
ide+workbuddy+cli ...`. The Models page should show the merged, deduplicated
list; no restart is required.
