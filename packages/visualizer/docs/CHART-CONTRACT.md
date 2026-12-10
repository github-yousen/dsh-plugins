# Chart visual contract

The rules a chart block must follow. This is the reference for writing a `chart` block that renders well; the renderer enforces the parts it can and leaves the rest to the author.

[中文](#中文)

## Chart types

| `type` | Renders | Needs |
|---|---|---|
| `line` | Polyline per series | `series[].values` |
| `marker_line` | Polyline with point markers | `series[].values` |
| `area` | Filled area under the line | `series[].values` |
| `stacked_area` | Stacked filled areas | `series[].values` |
| `bar` | Grouped bars, one group per label | `series[].values` |
| `stacked` | Stacked bars, one stack per label | `series[].values` |
| `scatter` | Points on a numeric x axis | `series[].x` + `series[].values` |
| `bubble` | Sized points on a numeric x axis | `series[].x` + `series[].values` + `series[].size` |
| `pie` | Slices from the first series | `labels` + `values` |
| `donut` | The same with a centre total | `labels` + `values` |
| `radar` | One polygon per series over shared spokes | at least 3 labels |

`type` is matched case-insensitively and defaults to `bar`.

## Font hierarchy

Title > axis title > body > tick and data label. The renderer uses these sizes on the SVG viewBox:

| Element | Size |
|---|---|
| Title | 16, bold |
| Axis title | 12, bold |
| Legend | 12 |
| Tick label | 11 |
| Data label | 11 |
| Pie slice label | 14 |

## Title

One sentence saying what the reader is looking at, including the time, object or scope:

- Good: `2025 Q1 channel revenue share`
- Bad: `Chart 1`, `Visualization`

Omit `title` rather than writing a placeholder.

## Legend

- **Two or more series**: required, otherwise no one can tell which colour is which.
- **Single series**: omit it. It is dead space; the title carries the meaning.
- **Pie and donut**: the legend and the slice labels are either/or. Eight categories or fewer get labels and no legend; more than eight get a legend and no labels. The renderer decides this unless the block says otherwise.

## Axes

- **`xAxis.title`** — omit it for category axes. The labels already say what they are, so a title duplicates them and crowds the plot. Set it for `scatter` and `bubble`, whose x axis is numeric and has no self-describing labels.
- **`yAxis.title`** — required when the unit is not obvious from the data (`Revenue ($)`, `DAU`). Optional when the column meaning is already clear.
- **`xAxis.type`** — `category` (default), `date`, or `value`. `scatter` and `bubble` default to `value`.
- **`secondaryYAxis`** — put a series on it with `series[].axis: "secondary"` when two metrics differ by orders of magnitude, the classic case being revenue plus growth rate. Give it a title when its unit is not obvious.

## Value axis bounds

The renderer derives bounds from the data and never asks for them:

- **Column, bar and area keep a zero baseline.** A non-zero baseline exaggerates differences.
- **A line over a narrow band gets a tight lower bound**, because a zero baseline flattens the shape that carries the trend.
- Bounds land on round values so gridlines read cleanly.

Do not try to force a range; there is no field for it.

## Data labels

The renderer decides from the data, in this order:

1. **Pie and donut**: on when there are 8 categories or fewer.
2. **Bubble**: on by default.
3. **Line, marker line, area and stacked area**: always off. The shape already carries the trend, so per-point labels are clutter.
4. **Two or more series**: off. Bars sit close together and the labels overlap into an unreadable blob.
5. **Single series**: on at 9 points or fewer, off at 10 or more.

Override with `series[].dataLabel.visible` when the reader needs it.

## Trend lines and error bars

```json
{ "name": "Revenue", "values": [120, 138, 152], "trendlines": [{ "type": "linear" }] }
```

```json
{ "name": "Latency", "values": [120, 138, 152], "errBars": [{ "valueType": "percentage", "value": 10 }] }
```

`errBars[].valueType` is `percentage` (scales with each point) or `fixedVal` (the same magnitude everywhere).

## Colours

Do not set colours. The renderer picks nine series colours that follow the host theme, so light and dark both stay readable. Bubbles draw translucent so overlapping points stay legible.

## What the renderer refuses

- **Values are never recomputed.** Nothing is interpolated, averaged or filled in. A `null` leaves a gap: the line breaks there and the bar is omitted, never drawn as zero.
- **A streaming block shows its source**, so a half-written spec never renders as a broken chart.
- **An invalid block stays a code block** rather than being replaced by an error card.

## 中文

写 `chart` 块时遵循的规则。渲染器能强制的部分它自己强制，其余靠作者遵守。

**图表类型**：`line`（折线）、`marker_line`（带标记折线）、`area`（面积）、`stacked_area`（堆叠面积）、`bar`（分组柱）、`stacked`（堆叠柱）、`scatter`（散点，需 `x`）、`bubble`（气泡，需 `x` + `size`）、`pie`（饼）、`donut`（环）、`radar`（雷达，至少 3 个标签）。

**字号层级**（标题 > 轴标题 > 正文 > 刻度/数据标签）：标题 16 粗体、轴标题 12 粗体、图例 12、刻度 11、数据标签 11、饼图标签 14。

**标题**：一句话说清看的是什么，含时间/对象/范围。写 `2025 Q1 各渠道营收占比`，不要写 `图表1`、`可视化`。没有内容就省略，不要写占位符。

**图例**：多系列必须有；单系列省略（纯属占位）；饼/环的图例与切片标签二选一——8 个分类以内用标签不用图例，超过 8 个用图例不用标签。

**坐标轴**：分类轴的 `xAxis.title` 省略（标签已说明，标题是重复）；散点/气泡的 x 轴是数值轴，**必须**给标题。`yAxis.title` 在单位不明显时必填（如 `营收（美元）`）。`xAxis.type` 取 `category`（默认）/ `date` / `value`。两个指标量级差异大时（如营收 + 增长率），用 `series[].axis: "secondary"` 挂到副轴。

**数值轴范围**：由渲染器从数据推导，不接受手动指定。柱状/条形/面积**保持零基线**（非零基线会夸大差异）；折线在数据集中在窄区间时用紧凑下界（零基线会把趋势压平）。

**数据标签**：按顺序判定——饼/环 8 类以内开；气泡默认开；折线/面积**一律关**（形状已表达趋势）；多系列关（柱体密集，标签会糊成一片）；单系列 9 点以内开、10 点及以上关。需要时用 `series[].dataLabel.visible` 覆盖。

**趋势线 / 误差棒**：`trendlines: [{ "type": "linear" }]`；`errBars: [{ "valueType": "percentage", "value": 10 }]`，`valueType` 取 `percentage`（随点缩放）或 `fixedVal`（固定值）。

**配色**：不要指定颜色。渲染器取 9 个跟随宿主主题的系列色，明暗都可读；气泡用半透明以便重叠时仍可辨认。

**渲染器拒绝的事**：数值绝不重算（`null` 处折线断开、柱子省略，绝不画成 0）；流式输出时显示源码；非法块保留为代码块，不用错误卡片盖住原文。
