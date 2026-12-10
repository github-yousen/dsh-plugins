# Visualizer

[中文](#中文) | Render charts and themed tables from fenced blocks in an answer.

A ```` ```chart ```` block becomes a chart and a ```` ```datatable ```` block becomes a table, instead of a raw code block. This fills the gap that DSH ships no chart package and no `show_widget`-style visualization tool: every mark is drawn here as inline SVG.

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

回答里的 ```` ```chart ```` 围栏块渲染成图表，```` ```datatable ```` 围栏块渲染成表格，而不是原始代码块。这补上了 DSH 没有图表包、也没有 `show_widget` 式可视化工具的缺口：所有图元都在这里用内联 SVG 绘制。

**图表类型**：`line`（折线）、`bar`（分组柱）、`stacked`（堆叠柱）、`pie`（饼图）、`donut`（环形图）。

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
