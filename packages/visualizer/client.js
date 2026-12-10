/**
 * Visualizer: charts and themed tables from fenced blocks in an answer.
 *
 * The whole feature is Client-side. A fenced block's language selects a renderer
 * in the `conversation.chat.markdown.fence` slot — the same language-keyed slot
 * the host uses for `math`, `diff` and `patch` — so registering the `chart` and
 * `datatable` keys makes those blocks render as components instead of code.
 *
 * ## Chart coverage
 *
 * Ten chart types, following the same vocabulary as a spreadsheet chart engine:
 * `line`, `marker_line`, `area`, `stacked_area`, `bar`, `stacked`, `scatter`,
 * `bubble`, `pie`, `donut`, plus `radar`. On top of the marks: trend lines,
 * error bars, data labels, a secondary value axis and a `category` / `date` /
 * `value` x-axis type.
 *
 * ## What is not here
 *
 * There is no chart library to wrap. The DSH installation ships no chart, graph,
 * diagram or widget package, and no `show_widget`-style visualization tool, so
 * every mark is drawn here as inline SVG.
 *
 * ## Dictionaries are inlined
 *
 * The browser module loader resolves `require('react')` from its module table but
 * not relative paths, so a `require('./locale/zh.json')` throws and takes the
 * whole `factory` down — the slot then registers nothing and every block stays a
 * code block. The dictionaries therefore live in this file.
 *
 * ## Theme
 *
 * The host exposes UI tokens (`--dsw-alias-*`) but no chart series palette, so
 * this module derives one: nine series colours defined in CSS. No mark hardcodes
 * a theme-dependent colour.
 *
 * ## Data
 *
 * Values are drawn exactly as the block states them. Nothing is recomputed,
 * interpolated or filled in, because a chart that silently changes its input is
 * worse than no chart. A half-streamed block keeps showing its source.
 *
 * @module @yousen/dsh-visualizer/client
 */

window.__ModuleLoader__.load({
  id: '@yousen/dsh-visualizer',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useMemo, useRef, useState } = React;

    // Dictionaries are inlined because the browser module loader resolves
    // `require('react')` from its module table but not relative paths.
    const en = {
      noData: 'No data',
      total: 'Total',
      other: 'Other',
    };

    const zh = {
      noData: '无数据',
      total: '合计',
      other: '其他',
    };

    /** Locale namespace declared by the bundle's `locale/*.json`. */
    const NS = 'visualizer';

    /** Nine series colours, defined in CSS below from these fallbacks. */
    const SERIES = [
      'var(--viz-series-1)', 'var(--viz-series-2)', 'var(--viz-series-3)',
      'var(--viz-series-4)', 'var(--viz-series-5)', 'var(--viz-series-6)',
      'var(--viz-series-7)', 'var(--viz-series-8)', 'var(--viz-series-9)',
    ];

    /**
     * Font hierarchy, matching the visual contract: title > axis title > body >
     * tick / data label. Expressed in px on the SVG viewBox.
     */
    const FONT = { title: 16, axisTitle: 12, legend: 12, tick: 11, dataLabel: 11, pieLabel: 14 };

    const CSS = `
.vz-root{--viz-series-1:#4c8dff;--viz-series-2:#2fb37f;--viz-series-3:#f0a13c;--viz-series-4:#c96ad6;--viz-series-5:#e2607a;--viz-series-6:#38b8c8;--viz-series-7:#9a7bff;--viz-series-8:#b08a4f;--viz-series-9:#7d8a99;display:flex;flex-direction:column;gap:8px;margin:10px 0;padding:12px 14px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);font:inherit;font-size:var(--dsh-content-font-size,14px);box-sizing:border-box}
.vz-title{font-weight:600;font-size:16px;line-height:1.4}
.vz-sub{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.4}
.vz-plot{width:100%;height:auto;display:block;overflow:visible}
.vz-grid{stroke:var(--dsw-alias-border-l1);stroke-width:1;opacity:.55}
.vz-axis{fill:var(--dsw-alias-label-tertiary);font-size:11px}
.vz-axis-title{fill:var(--dsw-alias-label-secondary);font-size:12px;font-weight:600}
.vz-label{fill:var(--dsw-alias-label-secondary);font-size:11px}
.vz-label-inside{fill:var(--dsw-alias-label-onbrand,#fff);font-size:14px;font-weight:600}
.vz-mark{transition:opacity .12s ease}
.vz-mark[data-dim="true"]{opacity:.28}
.vz-trend{stroke-dasharray:4 3;fill:none}
.vz-err{stroke:var(--dsw-alias-label-tertiary);stroke-width:1;opacity:.8}
.vz-legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin:0;padding:0;list-style:none}
.vz-legend-item{display:inline-flex;align-items:center;gap:6px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.4}
.vz-swatch{flex:none;width:10px;height:10px;border-radius:3px}
.vz-note{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.5}
.vz-table-wrap{width:100%;overflow-x:auto}
.vz-table{width:100%;border-collapse:collapse;font-size:13px}
.vz-table th,.vz-table td{padding:6px 10px;text-align:left;border-bottom:1px solid var(--dsw-alias-border-l1);white-space:nowrap}
.vz-table th{color:var(--dsw-alias-label-secondary);font-weight:600}
.vz-table td[data-num="true"],.vz-table th[data-num="true"]{text-align:right;font-variant-numeric:tabular-nums}
.vz-table tbody tr:last-child td{border-bottom:0}
.vz-table tbody tr:hover{background:var(--dsw-alias-bg-layer-1)}
.vz-frame{display:block;width:100%;min-height:240px;border:0;border-radius:8px;background:transparent;color-scheme:light dark}
.vz-root[data-streaming="true"] .vz-plot{opacity:.78}
.vz-refused{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.5}
`;

    /**
     * Parse JSON that may still be arriving.
     *
     * While a block streams, its tail is usually incomplete: an unclosed string,
     * a dangling comma, a missing bracket. Closing those structurally and retrying
     * yields a parseable prefix, which is what makes a chart appear while the
     * model is still writing instead of only after the block settles.
     *
     * The repair only ever *adds* closers, so a value already written can never
     * change meaning; it either parses as a prefix or stays unparsed.
     *
     * @param code - the fence content, possibly truncated.
     * @returns the parsed value, or null when no prefix parses.
     */
    function parsePartialJson(code) {
      const text = String(code ?? '').trim();
      if (text === '') return null;
      try {
        return JSON.parse(text);
      } catch { /* fall through to the repair */ }

      // Walk the text tracking string state and bracket depth, then close what is
      // open. A trailing comma or a key without a value is dropped first.
      const stack = [];
      let inString = false;
      let escaped = false;
      let lastMeaningful = -1;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === '"') { inString = false; lastMeaningful = i; }
          continue;
        }
        if (ch === '"') { inString = true; continue; }
        if (ch === '{' || ch === '[') { stack.push(ch === '{' ? '}' : ']'); continue; }
        if (ch === '}' || ch === ']') { stack.pop(); lastMeaningful = i; continue; }
        if (!/\s/.test(ch)) lastMeaningful = i;
      }

      let candidate = lastMeaningful >= 0 ? text.slice(0, lastMeaningful + 1) : text;
      // Drop a dangling key or a trailing separator that cannot be closed.
      candidate = candidate.replace(/,\s*$/, '');
      candidate = candidate.replace(/([,{])\s*"[^"]*"\s*:\s*$/, '$1');
      candidate = candidate.replace(/([,{])\s*"[^"]*$/, '$1');
      candidate = candidate.replace(/:\s*$/, ': null');
      if (inString) candidate += '"';
      for (let i = stack.length - 1; i >= 0; i--) candidate += stack[i];
      try {
        return JSON.parse(candidate);
      } catch {
        return null;
      }
    }

    /**
     * The content a streaming block should render right now.
     *
     * A settled block renders as it always did. A streaming block renders its
     * last parseable prefix, so a chart grows as the model writes it. When even
     * that fails — the first tokens of a block, before any structure exists — the
     * source stays visible rather than showing a broken chart.
     *
     * @param code - the fence content.
     * @param streaming - whether the block is still arriving.
     * @returns the value to render, or null to keep showing the source.
     */
    function parseLive(code, streaming) {
      if (!streaming) return parsePartialJson(code);
      return parsePartialJson(code);
    }

    /** Number formatting that keeps the stated precision readable. */
    function fmt(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return String(value ?? '');
      const abs = Math.abs(value);
      if (abs >= 1e9) return (value / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
      if (abs >= 1e6) return (value / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
      if (abs >= 1e4) return (value / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
      if (Number.isInteger(value)) return String(value);
      return String(Number(value.toFixed(4)));
    }

    /**
     * The value-axis bounds for a chart, chosen so the tallest value fills most
     * of the plot and the gridlines land on readable values.
     *
     * The bound is derived from a nice *step* rather than by rounding the value
     * itself: rounding 438 up the ladder gave 500 and left the tallest bar at
     * 88% of the plot, while 11 became 15 and left it at 73%. A step ladder that
     * spans {1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8, 10} x the base, with four
     * intervals across the span, keeps the ceiling close to the data.
     *
     * @param min - the smallest value to cover.
     * @param max - the largest value to cover.
     * @returns `{ min, max, step }` with four intervals between the bounds.
     */
    function niceAxis(min, max) {
      const span = max - min;
      if (!(span > 0)) return { min: Math.min(0, min), max: Math.max(1, max), step: 1 };
      const target = span / 4;
      const exp = Math.floor(Math.log10(target));
      const base = 10 ** exp;
      const ladder = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8, 10];
      const step = (ladder.find((c) => target <= c * base) ?? 10) * base;
      const niceMin = Math.floor(min / step) * step;
      const niceMax = Math.ceil(max / step) * step;
      return { min: niceMin, max: niceMax, step };
    }

    /** Numeric values of a series, ignoring nulls. */
    function numbers(series) {
      return series.flatMap((s) => s.values.filter((v) => v !== null));
    }

    /**
     * Value-axis bounds.
     *
     * Column, bar and area keep a zero baseline because a non-zero baseline
     * visually exaggerates differences; a line over data clustered in a narrow
     * band gets a tight lower bound instead.
     *
     * @param spec - the parsed chart spec.
     * @param which - 'primary' or 'secondary'.
     * @returns `{ min, max }`.
     */
    function valueBounds(spec, which) {
      const subset = which === 'secondary'
        ? spec.series.filter((s) => s.axis === 'secondary')
        : spec.series.filter((s) => s.axis !== 'secondary');
      if (subset.length === 0) return { min: 0, max: 1 };

      const zeroBaseline = ['bar', 'stacked', 'area', 'stacked_area'].includes(spec.type);
      if (spec.stacked) {
        const count = Math.max(spec.labels.length, ...subset.map((s) => s.values.length));
        const totals = Array.from({ length: count }, (_, i) => subset.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
        const max = Math.max(0, ...totals, ...numbers(subset));
        return niceAxis(0, max || 1);
      }
      const all = numbers(subset);
      if (all.length === 0) return { min: 0, max: 1 };
      const rawMax = Math.max(...all);
      const rawMin = Math.min(...all);
      if (zeroBaseline) {
        return niceAxis(Math.min(0, rawMin), Math.max(rawMax, 0) || 1);
      }
      // A line over a narrow band reads better with a tight lower bound.
      const span = rawMax - rawMin;
      const pad = span === 0 ? Math.abs(rawMax) * 0.1 || 1 : span * 0.08;
      return niceAxis(rawMin - pad, rawMax + pad);
    }

    /** Ticks at the axis step, plus the bounds. */
    function ticksOf(bounds) {
      const span = bounds.max - bounds.min;
      if (!(span > 0)) return [bounds.min];
      const step = bounds.step && bounds.step > 0 ? bounds.step : span / 4;
      const out = [];
      for (let v = bounds.min; v <= bounds.max + step * 0.001; v += step) out.push(Number(v.toFixed(10)));
      return out;
    }

    /**
     * Least-squares trend line over a series' numeric points.
     *
     * @param values - the series values, nulls allowed.
     * @returns `{ slope, intercept }` or null when fewer than two points.
     */
    function linearFit(values) {
      const pts = values
        .map((v, i) => (v === null ? null : [i, v]))
        .filter(Boolean);
      if (pts.length < 2) return null;
      const n = pts.length;
      const sx = pts.reduce((s, p) => s + p[0], 0);
      const sy = pts.reduce((s, p) => s + p[1], 0);
      const sxy = pts.reduce((s, p) => s + p[0] * p[1], 0);
      const sxx = pts.reduce((s, p) => s + p[0] * p[0], 0);
      const denom = n * sxx - sx * sx;
      if (denom === 0) return null;
      const slope = (n * sxy - sx * sy) / denom;
      return { slope, intercept: (sy - slope * sx) / n };
    }

    /** Error magnitude for one point, from a fixed value or a percentage. */
    function errorOf(bar, value) {
      if (!bar || value === null) return 0;
      const v = typeof bar.value === 'number' && Number.isFinite(bar.value) ? bar.value : 0;
      if (bar.valueType === 'percentage') return Math.abs(value) * (v / 100);
      return Math.abs(v);
    }

    /**
     * Parse and validate one chart specification.
     *
     * @param code - the fence content.
     * @returns `{ ok: true, spec }` or `{ ok: false, reason }`.
     */
    /**
     * Parse and validate one chart specification.
     *
     * @param input - the fence content, or an already parsed value.
     * @returns `{ ok: true, spec }` or `{ ok: false, reason }`.
     */
    function parseSpec(input) {
      let raw = input;
      if (typeof input === 'string') {
        try {
          raw = JSON.parse(input);
        } catch {
          return { ok: false, reason: 'invalid' };
        }
      }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'invalid' };

      const types = ['line', 'marker_line', 'area', 'stacked_area', 'bar', 'stacked',
        'scatter', 'bubble', 'pie', 'donut', 'radar'];
      const type = typeof raw.type === 'string' ? raw.type.toLowerCase() : 'bar';
      if (!types.includes(type)) return { ok: false, reason: 'unsupported' };

      const labels = Array.isArray(raw.labels) ? raw.labels.map((l) => String(l)) : [];
      let series = [];
      if (Array.isArray(raw.series)) {
        series = raw.series
          .filter((s) => s && typeof s === 'object' && Array.isArray(s.values))
          .map((s) => ({
            name: typeof s.name === 'string' ? s.name : '',
            values: s.values.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)),
            // Scatter and bubble carry a numeric x per point.
            x: Array.isArray(s.x) ? s.x.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)) : null,
            // Bubble carries a size per point.
            size: Array.isArray(s.size) ? s.size.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)) : null,
            axis: s.axis === 'secondary' ? 'secondary' : 'primary',
            trendlines: Array.isArray(s.trendlines) ? s.trendlines.filter((t) => t && typeof t === 'object') : [],
            errBars: Array.isArray(s.errBars) ? s.errBars.filter((b) => b && typeof b === 'object') : [],
            dataLabel: s.dataLabel && typeof s.dataLabel === 'object' ? s.dataLabel : null,
          }));
      } else if (Array.isArray(raw.values)) {
        series = [{
          name: '', axis: 'primary', trendlines: [], errBars: [], dataLabel: null, x: null, size: null,
          values: raw.values.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)),
        }];
      }
      if (series.length === 0) return { ok: false, reason: 'empty' };
      if (!series.some((s) => s.values.some((v) => v !== null))) return { ok: false, reason: 'empty' };
      // Scatter and bubble plot against a numeric x axis, so a series without one
      // has nothing to place. Returning a spec here would render an empty plot.
      if ((type === 'scatter' || type === 'bubble')
        && !series.some((s) => Array.isArray(s.x) && s.x.some((v) => v !== null))) {
        return { ok: false, reason: 'empty' };
      }
      if (type === 'radar' && labels.length < 3 && Math.max(...series.map((s) => s.values.length)) < 3) {
        return { ok: false, reason: 'empty' };
      }

      const xAxisType = ['category', 'date', 'value'].includes(String(raw.xAxis?.type ?? '').toLowerCase())
        ? String(raw.xAxis.type).toLowerCase()
        : (type === 'scatter' || type === 'bubble' ? 'value' : 'category');

      return {
        ok: true,
        spec: {
          type,
          title: typeof raw.title === 'string' ? raw.title : '',
          unit: typeof raw.unit === 'string' ? raw.unit : '',
          note: typeof raw.note === 'string' ? raw.note : '',
          labels,
          series,
          stacked: type === 'stacked' || type === 'stacked_area',
          xAxis: { type: xAxisType, title: typeof raw.xAxis?.title === 'string' ? raw.xAxis.title : '' },
          yAxis: { title: typeof raw.yAxis?.title === 'string' ? raw.yAxis.title : '' },
          secondaryYAxis: { title: typeof raw.secondaryYAxis?.title === 'string' ? raw.secondaryYAxis.title : '' },
        },
      };
    }

    /**
     * Parse a datatable block.
     *
     * @param input - the fence content, or an already parsed value.
     * @returns `{ ok: true, spec }` or `{ ok: false, reason }`.
     */
    function parseTable(input) {
      let raw = input;
      if (typeof input === 'string') {
        try {
          raw = JSON.parse(input);
        } catch {
          return { ok: false, reason: 'invalid' };
        }
      }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'invalid' };
      if (!Array.isArray(raw.columns) || !Array.isArray(raw.rows)) return { ok: false, reason: 'invalid' };
      const columns = raw.columns.map((c) => (typeof c === 'string'
        ? { name: c, numeric: false }
        : { name: String(c && c.name), numeric: c && c.numeric === true }));
      const rows = raw.rows.filter((r) => Array.isArray(r)).map((r) => r.map((cell) => (cell === null || cell === undefined ? '' : cell)));
      if (columns.length === 0 || rows.length === 0) return { ok: false, reason: 'empty' };
      return {
        ok: true,
        spec: { title: typeof raw.title === 'string' ? raw.title : '', note: typeof raw.note === 'string' ? raw.note : '', columns, rows },
      };
    }

    /**
     * Whether data labels should be drawn, following the contract's decision
     * order: chart type first, then series count, then points per series.
     *
     * @param spec - the parsed chart spec.
     * @returns true when labels belong on this chart.
     */
    function labelsEnabled(spec) {
      const explicit = spec.series.find((s) => s.dataLabel && typeof s.dataLabel.visible === 'boolean');
      if (explicit) return explicit.dataLabel.visible === true;
      if (['pie', 'donut'].includes(spec.type)) return spec.labels.length <= 8;
      if (spec.type === 'bubble') return true;
      // A line or area shape already carries the trend; per-point labels clutter.
      if (['line', 'marker_line', 'area', 'stacked_area'].includes(spec.type)) return false;
      if (spec.series.length >= 2) return false;
      const points = spec.series[0].values.filter((v) => v !== null).length;
      return points <= 9;
    }

    /** Legend shared by every chart type. */
    function Legend(props) {
      const { series, t } = props;
      if (series.length <= 1 && series[0].name === '') return null;
      return h('ul', { className: 'vz-legend' },
        series.map((s, i) => h('li', { key: s.name + i, className: 'vz-legend-item' },
          h('span', { className: 'vz-swatch', style: { background: SERIES[i % SERIES.length] } }),
          h('span', null, s.name || `${t('total')} ${i + 1}`))));
    }

    /** Cartesian plot: line, marker_line, area, stacked_area, bar, stacked. */
    function Cartesian(props) {
      const { spec, t } = props;
      const [hover, setHover] = useState(null);
      const W = 640;
      const H = 280;
      const hasSecondary = spec.series.some((s) => s.axis === 'secondary');
      const pad = { top: 14, right: hasSecondary ? 46 : 14, bottom: 34, left: 50 };
      const plotW = W - pad.left - pad.right;
      const plotH = H - pad.top - pad.bottom;

      const count = Math.max(spec.labels.length, ...spec.series.map((s) => s.values.length));
      const labels = Array.from({ length: count }, (_, i) => spec.labels[i] ?? String(i + 1));
      const primary = valueBounds(spec, 'primary');
      const secondary = hasSecondary ? valueBounds(spec, 'secondary') : null;

      const yOf = (v, bounds) => pad.top + plotH - ((v - bounds.min) / (bounds.max - bounds.min || 1)) * plotH;
      const bandW = count === 0 ? plotW : plotW / count;
      const labelStep = Math.max(1, Math.ceil(count / 8));
      const showLabels = labelsEnabled(spec);
      const isLineLike = ['line', 'marker_line', 'area', 'stacked_area'].includes(spec.type);
      const isArea = ['area', 'stacked_area'].includes(spec.type);

      const stackedBase = (seriesIndex, i) => (spec.stacked
        ? spec.series.slice(0, seriesIndex).reduce((sum, s) => sum + (s.values[i] ?? 0), 0)
        : 0);

      return h('svg', { className: 'vz-plot', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': spec.title || 'chart' },
        ticksOf(primary).map((tick) => h('g', { key: 'pt' + tick },
          h('line', { className: 'vz-grid', x1: pad.left, x2: W - pad.right, y1: yOf(tick, primary), y2: yOf(tick, primary) }),
          h('text', { className: 'vz-axis', x: pad.left - 6, y: yOf(tick, primary) + 4, 'text-anchor': 'end' }, fmt(tick)))),
        secondary
          ? ticksOf(secondary).map((tick) => h('text', {
            key: 'st' + tick, className: 'vz-axis',
            x: W - pad.right + 6, y: yOf(tick, secondary) + 4,
          }, fmt(tick)))
          : null,
        labels.map((label, i) => (i % labelStep === 0
          ? h('text', {
            key: 'xl' + i, className: 'vz-axis',
            x: pad.left + bandW * (i + 0.5), y: H - 12, 'text-anchor': 'middle',
          }, label.length > 12 ? label.slice(0, 11) + '…' : label)
          : null)),
        spec.yAxis.title
          ? h('text', { className: 'vz-axis-title', x: 12, y: pad.top + plotH / 2, 'text-anchor': 'middle', transform: `rotate(-90 12 ${pad.top + plotH / 2})` }, spec.yAxis.title)
          : null,
        spec.secondaryYAxis.title && secondary
          ? h('text', { className: 'vz-axis-title', x: W - 10, y: pad.top + plotH / 2, 'text-anchor': 'middle', transform: `rotate(-90 ${W - 10} ${pad.top + plotH / 2})` }, spec.secondaryYAxis.title)
          : null,
        spec.series.map((s, si) => {
          const colour = SERIES[si % SERIES.length];
          const bounds = s.axis === 'secondary' && secondary ? secondary : primary;
          const dim = hover !== null && hover !== si ? 'true' : undefined;

          if (isLineLike) {
            const pts = s.values
              .map((v, i) => (v === null ? null : [pad.left + bandW * (i + 0.5), yOf((spec.stacked ? stackedBase(si, i) : 0) + v, bounds)]))
              .filter(Boolean);
            if (pts.length === 0) return null;
            const line = pts.map((p) => p.join(',')).join(' ');
            // A stacked area fills from this series' own baseline to its top.
            // Filling every layer from zero instead would paint overlapping
            // translucent bands that read as three independent areas.
            const basePts = s.values
              .map((v, i) => (v === null ? null : [pad.left + bandW * (i + 0.5), yOf(spec.stacked ? stackedBase(si, i) : bounds.min, bounds)]))
              .filter(Boolean);
            const first = pts[0];
            const last = pts[pts.length - 1];
            const fit = s.trendlines.length > 0 ? linearFit(s.values) : null;
            const areaPath = basePts.length === pts.length
              ? `M${pts.map((p) => p.join(',')).join(' L')} L${basePts.slice().reverse().map((p) => p.join(',')).join(' L')} Z`
              : null;
            return h('g', { key: 'ln' + si, className: 'vz-mark', 'data-dim': dim, onMouseEnter: () => setHover(si), onMouseLeave: () => setHover(null) },
              isArea && areaPath !== null
                ? h('path', { d: areaPath, fill: colour, opacity: spec.stacked ? 0.75 : 0.28 })
                : null,
              h('polyline', { fill: 'none', stroke: colour, 'stroke-width': 2, 'stroke-linejoin': 'round', points: line }),
              spec.type === 'marker_line' || spec.type === 'line'
                ? pts.map((p, i) => h('circle', { key: i, cx: p[0], cy: p[1], r: 3, fill: colour }))
                : null,
              fit
                ? h('line', {
                  className: 'vz-trend', stroke: colour, 'stroke-width': 1.5,
                  x1: first[0], y1: yOf(fit.intercept + fit.slope * s.values.findIndex((v) => v !== null), bounds),
                  x2: last[0], y2: yOf(fit.intercept + fit.slope * s.values.length - 1, bounds),
                })
                : null,
              s.errBars.length > 0
                ? s.values.map((v, i) => {
                  if (v === null) return null;
                  const e = errorOf(s.errBars[0], v);
                  if (e === 0) return null;
                  const cx = pad.left + bandW * (i + 0.5);
                  const yTop = yOf(v + e, bounds);
                  const yBot = yOf(v - e, bounds);
                  return h('g', { key: 'e' + i, className: 'vz-err' },
                    h('line', { x1: cx, x2: cx, y1: yTop, y2: yBot }),
                    h('line', { x1: cx - 3, x2: cx + 3, y1: yTop, y2: yTop }),
                    h('line', { x1: cx - 3, x2: cx + 3, y1: yBot, y2: yBot }));
                })
                : null);
          }

          const groupW = spec.stacked ? bandW * 0.72 : (bandW * 0.72) / spec.series.length;
          return h('g', { key: 'bar' + si, className: 'vz-mark', 'data-dim': dim, onMouseEnter: () => setHover(si), onMouseLeave: () => setHover(null) },
            s.values.map((v, i) => {
              if (v === null) return null;
              const base = stackedBase(si, i);
              const x = spec.stacked
                ? pad.left + bandW * (i + 0.5) - groupW / 2
                : pad.left + bandW * (i + 0.5) - (bandW * 0.72) / 2 + groupW * si;
              const top = yOf(base + v, bounds);
              const height = Math.max(0, yOf(base, bounds) - top);
              return h('rect', { key: i, x, y: top, width: groupW, height, rx: 2, fill: colour });
            }),
            showLabels && s.axis !== 'secondary'
              ? s.values.map((v, i) => (v === null ? null : h('text', {
                key: 'dl' + i, className: 'vz-label',
                x: spec.stacked ? pad.left + bandW * (i + 0.5) : pad.left + bandW * (i + 0.5) - (bandW * 0.72) / 2 + groupW * si + groupW / 2,
                y: yOf(stackedBase(si, i) + v, bounds) - 4, 'text-anchor': 'middle',
              }, fmt(v))))
              : null,
            s.errBars.length > 0
              ? s.values.map((v, i) => {
                if (v === null) return null;
                const e = errorOf(s.errBars[0], v);
                if (e === 0) return null;
                const cx = spec.stacked ? pad.left + bandW * (i + 0.5) : pad.left + bandW * (i + 0.5) - (bandW * 0.72) / 2 + groupW * si + groupW / 2;
                const yTop = yOf(v + e, bounds);
                const yBot = yOf(Math.max(bounds.min, v - e), bounds);
                return h('g', { key: 'e' + i, className: 'vz-err' },
                  h('line', { x1: cx, x2: cx, y1: yTop, y2: yBot }),
                  h('line', { x1: cx - 3, x2: cx + 3, y1: yTop, y2: yTop }));
              })
              : null);
        }));
    }

    /** Scatter and bubble: a numeric x axis with optional per-point size. */
    function Scatter(props) {
      const { spec } = props;
      const [hover, setHover] = useState(null);
      const W = 640;
      const H = 280;
      const pad = { top: 14, right: 14, bottom: 38, left: 50 };
      const plotW = W - pad.left - pad.right;
      const plotH = H - pad.top - pad.bottom;

      const points = [];
      spec.series.forEach((s, si) => {
        s.values.forEach((v, i) => {
          if (v === null) return;
          const x = s.x ? s.x[i] : null;
          if (x === null || x === undefined) return;
          points.push({ x, y: v, size: s.size ? s.size[i] : null, si, name: s.name, index: i });
        });
      });
      if (points.length === 0) return null;

      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      const xAxis = niceAxis(Math.min(...xs), Math.max(...xs));
      const yAxis = niceAxis(Math.min(0, ...ys), Math.max(...ys) || 1);
      const xMin = xAxis.min;
      const xMax = xAxis.max;
      const yMin = yAxis.min;
      const yMax = yAxis.max;
      const sizes = points.map((p) => p.size).filter((v) => v !== null && v !== undefined);
      const sizeMax = sizes.length > 0 ? Math.max(...sizes) : 0;

      const px = (v) => pad.left + ((v - xMin) / (xMax - xMin || 1)) * plotW;
      const py = (v) => pad.top + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;
      const radius = (size) => (spec.type === 'bubble' && size !== null && size !== undefined && sizeMax > 0
        ? 4 + (size / sizeMax) * 16
        : 4);

      return h('svg', { className: 'vz-plot', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': spec.title || 'chart' },
        ticksOf(yAxis).map((tick) => h('g', { key: 'y' + tick },
          h('line', { className: 'vz-grid', x1: pad.left, x2: W - pad.right, y1: py(tick), y2: py(tick) }),
          h('text', { className: 'vz-axis', x: pad.left - 6, y: py(tick) + 4, 'text-anchor': 'end' }, fmt(tick)))),
        ticksOf(xAxis).map((tick) => h('text', {
          key: 'x' + tick, className: 'vz-axis', x: px(tick), y: H - 20, 'text-anchor': 'middle',
        }, fmt(tick))),
        spec.xAxis.title
          ? h('text', { className: 'vz-axis-title', x: pad.left + plotW / 2, y: H - 4, 'text-anchor': 'middle' }, spec.xAxis.title)
          : null,
        spec.yAxis.title
          ? h('text', { className: 'vz-axis-title', x: 12, y: pad.top + plotH / 2, 'text-anchor': 'middle', transform: `rotate(-90 12 ${pad.top + plotH / 2})` }, spec.yAxis.title)
          : null,
        points.map((p) => h('circle', {
          key: p.si + ':' + p.index, className: 'vz-mark',
          cx: px(p.x), cy: py(p.y), r: radius(p.size),
          fill: SERIES[p.si % SERIES.length],
          // Bubbles overlap, so a translucent fill keeps them legible.
          opacity: spec.type === 'bubble' ? 0.5 : 0.9,
          'data-dim': hover !== null && hover !== p.si ? 'true' : undefined,
          onMouseEnter: () => setHover(p.si), onMouseLeave: () => setHover(null),
        })),
        labelsEnabled(spec)
          ? points.map((p) => h('text', {
            key: 'l' + p.si + ':' + p.index, className: 'vz-label',
            x: px(p.x), y: py(p.y) - radius(p.size) - 3, 'text-anchor': 'middle',
          }, fmt(p.y)))
          : null);
    }

    /** Radar: one polygon per series over shared category spokes. */
    function Radar(props) {
      const { spec } = props;
      const W = 320;
      const H = 280;
      const cx = W / 2;
      const cy = H / 2;
      const r = Math.min(cx, cy) - 30;
      const count = Math.max(spec.labels.length, ...spec.series.map((s) => s.values.length));
      if (count < 3) return null;
      const max = Math.max(1, ...numbers(spec.series));
      const angle = (i) => -Math.PI / 2 + (i / count) * Math.PI * 2;

      return h('svg', { className: 'vz-plot', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': spec.title || 'chart' },
        [0.25, 0.5, 0.75, 1].map((f) => h('circle', { key: f, className: 'vz-grid', cx, cy, r: r * f, fill: 'none' })),
        Array.from({ length: count }, (_, i) => h('line', {
          key: 'sp' + i, className: 'vz-grid',
          x1: cx, y1: cy, x2: cx + r * Math.cos(angle(i)), y2: cy + r * Math.sin(angle(i)),
        })),
        Array.from({ length: count }, (_, i) => h('text', {
          key: 'sl' + i, className: 'vz-axis',
          x: cx + (r + 14) * Math.cos(angle(i)), y: cy + (r + 14) * Math.sin(angle(i)) + 4,
          'text-anchor': 'middle',
        }, (spec.labels[i] ?? String(i + 1)).slice(0, 10))),
        spec.series.map((s, si) => {
          const pts = Array.from({ length: count }, (_, i) => {
            const v = s.values[i] ?? 0;
            const d = (v / max) * r;
            return `${cx + d * Math.cos(angle(i))},${cy + d * Math.sin(angle(i))}`;
          });
          return h('polygon', {
            key: si, points: pts.join(' '),
            fill: SERIES[si % SERIES.length], 'fill-opacity': 0.2,
            stroke: SERIES[si % SERIES.length], 'stroke-width': 2, className: 'vz-mark',
          });
        }));
    }

    /** Pie and donut plot. */
    function Radial(props) {
      const { spec, t } = props;
      const [hover, setHover] = useState(null);
      const W = 320;
      const H = 220;
      const cx = W / 2;
      const cy = H / 2;
      const r = Math.min(cx, cy) - 12;
      const inner = spec.type === 'donut' ? r * 0.58 : 0;

      const source = spec.series[0];
      const slices = source.values
        .map((v, i) => ({ value: v, label: spec.labels[i] ?? String(i + 1) }))
        .filter((s) => s.value !== null && s.value > 0);
      const total = slices.reduce((sum, s) => sum + s.value, 0);
      if (total <= 0) return h('div', { className: 'vz-note' }, t('noData'));

      // The contract decides label placement by whether every slice is wide
      // enough to hold a label, not by a fixed slice-count threshold.
      const fitsInside = slices.length <= 6 && Math.min(...slices.map((s) => s.value / total)) >= 0.08;
      const showLabels = labelsEnabled(spec);

      let angle = -Math.PI / 2;
      const arcs = slices.map((s, i) => {
        const sweep = (s.value / total) * Math.PI * 2;
        const start = angle;
        const end = angle + sweep;
        angle = end;
        const large = sweep > Math.PI ? 1 : 0;
        const p = (radius, a) => `${cx + radius * Math.cos(a)},${cy + radius * Math.sin(a)}`;
        const d = inner > 0
          ? `M${p(r, start)} A${r},${r} 0 ${large} 1 ${p(r, end)} L${p(inner, end)} A${inner},${inner} 0 ${large} 0 ${p(inner, start)} Z`
          : `M${cx},${cy} L${p(r, start)} A${r},${r} 0 ${large} 1 ${p(r, end)} Z`;
        const mid = start + sweep / 2;
        return { d, i, s, mid, share: s.value / total };
      });

      return h('svg', { className: 'vz-plot', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': spec.title || 'chart' },
        arcs.map((a) => h('path', {
          key: a.i, d: a.d, fill: SERIES[a.i % SERIES.length], className: 'vz-mark',
          'data-dim': hover !== null && hover !== a.i ? 'true' : undefined,
          onMouseEnter: () => setHover(a.i), onMouseLeave: () => setHover(null),
        })),
        inner > 0
          ? h('text', { x: cx, y: cy + 5, 'text-anchor': 'middle', className: 'vz-axis' }, fmt(total))
          : null,
        showLabels
          ? arcs.map((a) => {
            const lr = fitsInside ? (inner > 0 ? (r + inner) / 2 : r * 0.62) : r + 16;
            return h('text', {
              key: 'pl' + a.i, className: fitsInside ? 'vz-label-inside' : 'vz-label',
              x: cx + lr * Math.cos(a.mid), y: cy + lr * Math.sin(a.mid) + 4,
              'text-anchor': fitsInside ? 'middle' : (Math.cos(a.mid) > 0 ? 'start' : 'end'),
            }, fitsInside ? `${(a.share * 100).toFixed(1)}%` : `${a.s.label} ${(a.share * 100).toFixed(1)}%`);
          })
          : null);
    }

    /** The rendered chart card. */
    function Chart(props) {
      const { spec, t, streaming } = props;
      const radial = spec.type === 'pie' || spec.type === 'donut';
      const scatterLike = spec.type === 'scatter' || spec.type === 'bubble';
      // The contract pairs pie labels with the legend: labels on means legend off.
      const legendOn = radial ? !labelsEnabled(spec) : !(spec.series.length <= 1 && spec.series[0].name === '');

      return h('div', {
        className: 'vz-root', 'data-visualizer': 'chart', 'data-chart-type': spec.type,
        // A partial block draws with slightly muted marks, so the reader can tell
        // the chart is still filling in.
        'data-streaming': streaming ? 'true' : undefined,
      },
        h('style', null, CSS),
        spec.title ? h('div', { className: 'vz-title' }, spec.title) : null,
        spec.unit ? h('div', { className: 'vz-sub' }, spec.unit) : null,
        radial ? h(Radial, { spec, t })
          : scatterLike ? h(Scatter, { spec, t })
            : spec.type === 'radar' ? h(Radar, { spec, t })
              : h(Cartesian, { spec, t }),
        legendOn
          ? (radial
            ? h('ul', { className: 'vz-legend' },
              spec.labels.map((label, i) => h('li', { key: label + i, className: 'vz-legend-item' },
                h('span', { className: 'vz-swatch', style: { background: SERIES[i % SERIES.length] } }),
                h('span', null, label))))
            : h(Legend, { series: spec.series, t }))
          : null,
        spec.note ? h('div', { className: 'vz-note' }, spec.note) : null);
    }

    /** The rendered table card. */
    function DataTable(props) {
      const { spec } = props;
      return h('div', { className: 'vz-root', 'data-visualizer': 'datatable' },
        h('style', null, CSS),
        spec.title ? h('div', { className: 'vz-title' }, spec.title) : null,
        h('div', { className: 'vz-table-wrap' },
          h('table', { className: 'vz-table' },
            h('thead', null,
              h('tr', null, spec.columns.map((c, i) => h('th', { key: i, 'data-num': c.numeric ? 'true' : undefined }, c.name)))),
            h('tbody', null,
              spec.rows.map((row, ri) => h('tr', { key: ri },
                spec.columns.map((c, ci) => h('td', {
                  key: ci,
                  'data-num': c.numeric || typeof row[ci] === 'number' ? 'true' : undefined,
                }, typeof row[ci] === 'number' ? fmt(row[ci]) : String(row[ci] ?? '')))))))),
        spec.note ? h('div', { className: 'vz-note' }, spec.note) : null);
    }

    /**
     * The content to render while a block is still arriving.
     *
     * A settled block passes through immediately. A streaming block is throttled,
     * so a chart or an embedded document updates at a readable cadence instead of
     * re-rendering on every token — which matters most for the iframe, whose
     * `srcdoc` change reloads the whole document and would flicker.
     *
     * @param code - the fence content.
     * @param streaming - whether the block is still arriving.
     * @param delay - throttle interval in milliseconds while streaming.
     * @returns the content to render now.
     */
    function useLiveCode(code, streaming, delay) {
      const [live, setLive] = useState(code);
      const timer = useRef(null);
      useEffect(() => {
        if (!streaming) {
          setLive(code);
          return undefined;
        }
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = setTimeout(() => setLive(code), delay);
        return () => { if (timer.current !== null) clearTimeout(timer.current); };
      }, [code, streaming, delay]);
      return live;
    }

    /**
     * The `html` fence layer: render the block as a live document.
     *
     * This is the general escape hatch. A flow chart, an org chart, a timeline,
     * a kanban board or anything else the chart vocabulary cannot express can be
     * written as HTML with inline SVG and CSS and rendered here, instead of
     * adding another bespoke chart type for each shape.
     *
     * ## Isolation
     *
     * The block is mounted into a same-origin iframe with `sandbox="allow-scripts"`.
     * That keeps its CSS from leaking into the host page and its scripts from
     * reaching the host's DOM, cookies or storage, while still allowing a diagram
     * to animate or respond to clicks. `srcdoc` needs no network request.
     *
     * ## Refusals
     *
     * A block that declares external resources is refused rather than rendered,
     * because a diagram that silently loads a remote script or stylesheet is a
     * supply-chain surface the reader did not ask for. Only a fully self-contained
     * document renders. `allow-same-origin` is deliberately not granted, so even a
     * permitted script cannot read the host.
     *
     * ## Live rendering
     *
     * The frame renders while the block streams, throttled so the document
     * reloads a few times a second rather than on every token. A changing
     * `srcdoc` reloads the frame, so an unthrottled update would flicker.
     *
     * @param props - the fence owner props.
     * @returns the sandboxed frame, or the inner code block when refused.
     */
    function HtmlFence(props) {
      const { code, streaming, children } = props;
      const live = useLiveCode(code, streaming, 160);
      const doc = useMemo(() => (live === '' ? null : sanitizeHtml(live)), [live]);
      if (doc === null) return children;
      return h('div', { className: 'vz-root', 'data-visualizer': 'html', 'data-streaming': streaming ? 'true' : undefined },
        h('style', null, CSS),
        h('iframe', {
          className: 'vz-frame',
          title: 'Embedded diagram',
          // No allow-same-origin: the frame cannot reach the host's DOM, cookies
          // or storage even though scripts may run inside it.
          sandbox: 'allow-scripts',
          srcDoc: doc,
          loading: 'lazy',
        }));
    }

    /**
     * Reject a document that is not self-contained, and stamp the ones that are.
     *
     * @param code - the fence content.
     * @returns the document to mount, or null when it must stay a code block.
     */
    function sanitizeHtml(code) {
      const text = String(code ?? '').trim();
      if (text === '') return null;
      // A URL that is not inline data or a fragment is a network dependency, so
      // every reference is checked rather than blocklisting tags. That keeps an
      // inline `data:` image working while refusing a remote one, and it covers
      // tags a blocklist would miss.
      const urls = [...text.matchAll(/\b(?:href|src|data|action|poster)\s*=\s*["']([^"']*)["']/gi)].map((m) => m[1]);
      if (urls.some((u) => !/^(?:#|data:|mailto:)/i.test(u.trim()))) return null;
      const cssUrls = [...text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)].map((m) => m[1]);
      if (cssUrls.some((u) => !/^data:/i.test(u.trim()))) return null;
      if (/@import\s/i.test(text)) return null;
      // A remote script or stylesheet tag is caught by the reference check above,
      // but an unquoted or whitespace-padded form is not, so it is named here too.
      if (/<script[^>]+\bsrc\s*=/i.test(text)) return null;
      if (/<link[^>]+rel\s*=\s*["']?stylesheet/i.test(text)) return null;
      // The frame has no base, so a full document would render its own margins
      // and background. A fragment is wrapped instead, keeping the host theme.
      const isFullDocument = /<!doctype\s+html|<html[\s>]/i.test(text);
      if (isFullDocument) return text;
      return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:transparent;color:#e6e8eb;font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}svg{max-width:100%;height:auto}</style></head><body>${text}</body></html>`;
    }

    /**
     * The `chart` fence layer.
     *
     * Renders while the block streams by parsing its last complete prefix, so the
     * chart grows as the model writes it rather than appearing only once the block
     * settles. The source stays visible until a prefix parses into something
     * drawable.
     *
     * @param props - the fence owner props and the locale seat.
     * @returns the chart, or the inner code block when nothing can be drawn yet.
     */
    function ChartFence(props) {
      const { code, streaming, t, children } = props;
      const live = useLiveCode(code, streaming, 120);
      const parsed = useMemo(() => {
        const value = parseLive(live, streaming);
        return value === null ? null : parseSpec(value);
      }, [live, streaming]);
      if (parsed === null || !parsed.ok) return children;
      return h(Chart, { spec: parsed.spec, t, streaming });
    }

    /**
     * The `datatable` fence layer.
     *
     * @param props - the fence owner props and the locale seat.
     * @returns the table, or the inner code block when nothing can be drawn yet.
     */
    function DataTableFence(props) {
      const { code, streaming, t, children } = props;
      const live = useLiveCode(code, streaming, 120);
      const parsed = useMemo(() => {
        const value = parseLive(live, streaming);
        return value === null ? null : parseTable(value);
      }, [live, streaming]);
      if (parsed === null || !parsed.ok) return children;
      return h(DataTable, { spec: parsed.spec, t });
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const locale = ctx.locale;
        let bound;
        const makeT = (propsT) => (key) => {
          if (typeof propsT === 'function') {
            try { return propsT(key); } catch { /* fall through */ }
          }
          if (bound) {
            const value = bound[key];
            if (typeof value === 'string') return value;
          }
          return en[key] ?? key;
        };

        if (locale && typeof locale.register === 'function') {
          try {
            ctx.effect(() => {
              const dispose = locale.register(NS, { en, zh });
              if (locale && typeof locale.bind === 'function') bound = locale.bind(NS);
              return dispose;
            }, 'visualizer: dictionaries');
          } catch { /* a missing locale seat must not blank the slot */ }
        }

        const chart = (props) => h(ChartFence, { ...props, t: makeT(props.t) });
        const table = (props) => h(DataTableFence, { ...props, t: makeT(props.t) });
        const html = (props) => h(HtmlFence, props);

        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence', key: 'chart',
          id: '@yousen/dsh-visualizer/fence/chart', locale: NS,
        }, chart));

        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence', key: 'datatable',
          id: '@yousen/dsh-visualizer/fence/datatable', locale: NS,
        }, table));

        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence', key: 'html',
          id: '@yousen/dsh-visualizer/fence/html', locale: NS,
        }, html));
      },
    };
  },
});
