# Visualizer

[中文](#中文) | Render charts, tables and HTML from fenced blocks in an answer.

A ```` ```chart ```` block becomes a chart, a ```` ```datatable ```` block becomes a table, and an ```` ```html ```` block becomes a live sandboxed document — instead of a raw code block. This fills the gap that DSH ships no chart package and no `show_widget`-style visualization tool: every mark is drawn here as inline SVG, and anything the chart vocabulary cannot express can be written as HTML.

## HTML — the general escape hatch

A flow chart, org chart, timeline, kanban board or any other shape can be written as self-contained HTML with inline SVG and CSS:

````
```html
<svg viewBox="0 0 400 120" xmlns="http://www.w3.org/2000/svg">
  <rect x="10" y="40" width="90" height="40" rx="8" fill="#4c8dff"/>
  <text x="55" y="65" text-anchor="middle" fill="#fff" font-size="13">Start</text>
  <path d="M100 60 L180 60" stroke="#8b93a1" stroke-width="2" fill="none"/>
  <rect x="180" y="40" width="90" height="40" rx="8" fill="#2fb37f"/>
  <text x="225" y="65" text-anchor="middle" fill="#fff" font-size="13">Process</text>
</svg>
```
````

### Isolation

The block is mounted into an iframe with `sandbox="allow-scripts"` and `srcdoc`, so:

- its CSS cannot leak into the host page
- its scripts cannot reach the host's DOM, cookies or storage (`allow-same-origin` is **not** granted)
- no network request is made

### Refusals

A block that references an external resource stays a code block rather than rendering, because a diagram that silently loads a remote script or stylesheet is a supply-chain surface the reader did not ask for. Refused: remote `src`, `href`, `data`, `action` or `poster`; remote `url()` in CSS; `@import`. Allowed: inline `<script>` and `<style>`, `data:` URLs, `#fragment` and `mailto:` links.

A fragment is wrapped in a transparent document; a full `<!doctype html>` document passes through unchanged.

## Chart

````
```chart
{
  "type": "line",
  "title": "Weekly active sessions",
  "unit": "sessions",
  "labels": ["Mon", "Tue", "Wed", "Thu", "Fri"],
  "series": [
    { "name": "Desktop", "values": [120, 138, 152, 141, 168] },
    { "name": "Web", "values": [64, 71, 88, 79, 95] }
  ],
  "note": "Counts are as reported by the session log."
}
```
````

| `type` | Renders |
|---|---|
| `line` | Polyline per series with point markers |
| `bar` | Grouped bars, one group per label |
| `stacked` | Stacked bars, one stack per label |
| `pie` | Slices from the first series |
| `donut` | The same with a centre total |

`series[].values` may hold `null` for a missing point; a line breaks there and a bar is omitted rather than drawn as zero. A single-series chart can pass a top-level `values` array instead of `series`.

## Data table

````
```datatable
{
  "title": "Model latency",
  "columns": [{ "name": "Model" }, { "name": "p50 (ms)", "numeric": true }],
  "rows": [["dsh-a", 120], ["dsh-b", 340]]
}
```
````

Numeric columns right-align and use tabular figures. Numbers are abbreviated past 10,000 (`12.5K`, `3.20M`).

## What it does not do

- **Values are never recomputed.** Nothing is interpolated, averaged or filled in; a chart that silently changes its input is worse than no chart.
- **A streaming block shows its source.** A half-written spec never renders as a broken chart.
- **An invalid block stays a code block.** No error card replaces a block the user can read.
- **No `show_widget` tool.** The model writes a fenced block; this plugin only renders it.

## Theme

The host exposes UI tokens (`--dsw-alias-*`) but no chart series palette, so this plugin derives nine series colours in CSS. Grid, axis text, surfaces and borders all come from host tokens, so light and dark both stay readable without a theme switch.

## Configuration

| Field | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Set `false` to leave such blocks as ordinary code. |

## 中文

回答里的 ```` ```chart ```` 围栏块渲染成图表，```` ```datatable ```` 围栏块渲染成表格，```` ```html ```` 围栏块渲染成沙箱内的实时文档，而不是原始代码块。这补上了 DSH 没有图表包、也没有 `show_widget` 式可视化工具的缺口：所有图元都在这里用内联 SVG 绘制，图表词汇表达不了的形状可以直接写成 HTML。

**HTML——通用出口**：流程图、组织架构、时间线、看板等任何形状，都可以写成自包含的 HTML（内联 SVG + CSS）。

**隔离**：内容挂载到 `sandbox="allow-scripts"` + `srcdoc` 的 iframe 中——它的 CSS 不会泄漏到宿主页面；它的脚本拿不到宿主的 DOM、cookie 或 storage（**不授予** `allow-same-origin`）；不产生任何网络请求。

**拒绝规则**：引用了外部资源的块保留为代码块，因为悄悄加载远程脚本或样式表的图表是读者没要求的供应链风险面。拒绝：远程 `src`/`href`/`data`/`action`/`poster`、CSS 中的远程 `url()`、`@import`。允许：内联 `<script>` 与 `<style>`、`data:` URL、`#fragment` 与 `mailto:` 链接。片段会被包进透明背景的文档；完整的 `<!doctype html>` 文档原样透传。

**图表类型**：`line`、`marker_line`、`area`、`stacked_area`、`bar`、`stacked`、`scatter`、`bubble`、`pie`、`donut`、`radar`。

**表格**：数值列右对齐并使用等宽数字；超过 10000 的数字缩写为 `12.5K`、`3.20M`。

**不做的事**：

- **数值绝不重算**——不插值、不求平均、不补空；会悄悄改动输入的图表比没有图表更糟。
- **流式输出时显示源码**——半截的规格不会渲染成坏图。
- **非法块保留为代码块**——不用错误卡片盖住用户能读的原文。
- **没有 `show_widget` 工具**——模型写围栏块，本插件只负责渲染。

**主题**：宿主提供 UI token（`--dsw-alias-*`）但没有图表系列色板，本插件在 CSS 里定义九个系列色；网格、坐标轴文字、表面与边框全部来自宿主 token，明暗两种模式都无需切换即可读。

**配置**：`enabled`（默认 `true`，关掉即退化为普通代码块）。

## License

MIT. See [LICENSE](LICENSE).
