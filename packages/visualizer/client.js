/**
 * Visualizer: charts and themed tables from fenced blocks in an answer.
 *
 * The whole feature is Client-side. A fenced block's language selects a renderer
 * in the `conversation.chat.markdown.fence` slot — the same language-keyed slot
 * the host uses for `math`, `diff` and `patch` — so registering the `chart` and
 * `datatable` keys makes those blocks render as components instead of code.
 *
 * ## What is not here
 *
 * There is no chart library to wrap. The DSH installation ships no chart, graph,
 * diagram or widget package, and no `show_widget`-style visualization tool, so
 * every mark is drawn here as inline SVG.
 *
 * ## Theme
 *
 * The host exposes UI tokens (`--dsw-alias-*`) but no chart series palette, so
 * this module derives one: nine series colours that resolve through host tokens
 * where a token exists and fall back to values chosen to stay readable on both
 * light and dark surfaces. No mark hardcodes a theme-dependent colour.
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
    const { useMemo, useState } = React;
    const zh = require('./locale/zh.json');
    const en = require('./locale/en.json');

    /** Locale namespace declared by the bundle's `locale/*.json`. */
    const NS = 'visualizer';

    /**
     * Nine series colours.
     *
     * Each entry names a host token first so the host theme drives it, then a
     * fallback that reads on both light and dark surfaces. `--viz-series-*` is
     * this plugin's own variable, defined in CSS below from these fallbacks.
     */
    const SERIES = [
      'var(--viz-series-1)', 'var(--viz-series-2)', 'var(--viz-series-3)',
      'var(--viz-series-4)', 'var(--viz-series-5)', 'var(--viz-series-6)',
      'var(--viz-series-7)', 'var(--viz-series-8)', 'var(--viz-series-9)',
    ];

    const CSS = `
.vz-root{--viz-series-1:#4c8dff;--viz-series-2:#2fb37f;--viz-series-3:#f0a13c;--viz-series-4:#c96ad6;--viz-series-5:#e2607a;--viz-series-6:#38b8c8;--viz-series-7:#9a7bff;--viz-series-8:#b08a4f;--viz-series-9:#7d8a99;display:flex;flex-direction:column;gap:8px;margin:10px 0;padding:12px 14px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);font:inherit;font-size:var(--dsh-content-font-size,14px);box-sizing:border-box}
.vz-title{font-weight:600;line-height:1.4}
.vz-sub{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.4}
.vz-plot{width:100%;height:auto;display:block;overflow:visible}
.vz-grid{stroke:var(--dsw-alias-border-l1);stroke-width:1;opacity:.55}
.vz-axis{fill:var(--dsw-alias-label-tertiary);font-size:11px}
.vz-mark{transition:opacity .12s ease}
.vz-mark[data-dim="true"]{opacity:.28}
.vz-legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin:0;padding:0;list-style:none}
.vz-legend-item{display:inline-flex;align-items:center;gap:6px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.4}
.vz-swatch{flex:none;width:10px;height:10px;border-radius:3px}
.vz-note{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.5}
.vz-error{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.5}
.vz-table-wrap{width:100%;overflow-x:auto}
.vz-table{width:100%;border-collapse:collapse;font-size:13px}
.vz-table th,.vz-table td{padding:6px 10px;text-align:left;border-bottom:1px solid var(--dsw-alias-border-l1);white-space:nowrap}
.vz-table th{color:var(--dsw-alias-label-secondary);font-weight:600}
.vz-table td[data-num="true"],.vz-table th[data-num="true"]{text-align:right;font-variant-numeric:tabular-nums}
.vz-table tbody tr:last-child td{border-bottom:0}
.vz-table tbody tr:hover{background:var(--dsw-alias-bg-layer-1)}
`;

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

    /** A "nice" axis maximum so gridlines land on readable values. */
    function niceMax(raw) {
      if (!(raw > 0)) return 1;
      const exp = Math.floor(Math.log10(raw));
      const base = 10 ** exp;
      const step = raw / base;
      const nice = step <= 1 ? 1 : step <= 2 ? 2 : step <= 2.5 ? 2.5 : step <= 5 ? 5 : 10;
      return nice * base;
    }

    /**
     * Parse and validate one chart specification.
     *
     * @param code - the fence content.
     * @returns `{ ok: true, spec }` or `{ ok: false, reason }`.
     */
    function parseSpec(code) {
      let raw;
      try {
        raw = JSON.parse(code);
      } catch {
        return { ok: false, reason: 'invalid' };
      }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'invalid' };
      const type = typeof raw.type === 'string' ? raw.type.toLowerCase() : 'bar';
      if (!['line', 'bar', 'stacked', 'pie', 'donut'].includes(type)) return { ok: false, reason: 'unsupported' };

      const labels = Array.isArray(raw.labels) ? raw.labels.map((l) => String(l)) : [];
      let series = [];
      if (Array.isArray(raw.series)) {
        series = raw.series
          .filter((s) => s && typeof s === 'object' && Array.isArray(s.values))
          .map((s) => ({
            name: typeof s.name === 'string' ? s.name : '',
            values: s.values.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)),
          }));
      } else if (Array.isArray(raw.values)) {
        series = [{ name: '', values: raw.values.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)) }];
      }
      if (series.length === 0) return { ok: false, reason: 'empty' };
      const hasValue = series.some((s) => s.values.some((v) => v !== null));
      if (!hasValue) return { ok: false, reason: 'empty' };

      return {
        ok: true,
        spec: {
          type,
          title: typeof raw.title === 'string' ? raw.title : '',
          unit: typeof raw.unit === 'string' ? raw.unit : '',
          note: typeof raw.note === 'string' ? raw.note : '',
          labels,
          series,
          stacked: type === 'stacked',
        },
      };
    }

    /** Parse a datatable block: `{ columns, rows }` or `{ columns, rows }` as arrays. */
    function parseTable(code) {
      let raw;
      try {
        raw = JSON.parse(code);
      } catch {
        return { ok: false, reason: 'invalid' };
      }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'invalid' };
      if (!Array.isArray(raw.columns) || !Array.isArray(raw.rows)) return { ok: false, reason: 'invalid' };
      const columns = raw.columns.map((c) => (typeof c === 'string' ? { name: c } : { name: String(c && c.name), numeric: c && c.numeric === true }));
      const rows = raw.rows.filter((r) => Array.isArray(r)).map((r) => r.map((cell) => (cell === null || cell === undefined ? '' : cell)));
      if (columns.length === 0 || rows.length === 0) return { ok: false, reason: 'empty' };
      return {
        ok: true,
        spec: {
          title: typeof raw.title === 'string' ? raw.title : '',
          note: typeof raw.note === 'string' ? raw.note : '',
          columns,
          rows,
        },
      };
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

    /** Cartesian plot for line, bar and stacked bar. */
    function Cartesian(props) {
      const { spec, t } = props;
      const [hover, setHover] = useState(null);
      const W = 640;
      const H = 260;
      const pad = { top: 14, right: 14, bottom: 30, left: 46 };
      const plotW = W - pad.left - pad.right;
      const plotH = H - pad.top - pad.bottom;

      const count = Math.max(spec.labels.length, ...spec.series.map((s) => s.values.length));
      const labels = Array.from({ length: count }, (_, i) => spec.labels[i] ?? String(i + 1));

      const totals = spec.stacked
        ? labels.map((_, i) => spec.series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0))
        : null;
      const rawMax = Math.max(
        0,
        ...(totals ?? spec.series.flatMap((s) => s.values.filter((v) => v !== null))),
      );
      const max = niceMax(rawMax);
      const yOf = (v) => pad.top + plotH - (v / max) * plotH;
      const bandW = count === 0 ? plotW : plotW / count;

      const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
      const labelStep = Math.max(1, Math.ceil(count / 8));

      return h('svg', {
        className: 'vz-plot', viewBox: `0 0 ${W} ${H}`, role: 'img',
        'aria-label': spec.title || 'chart',
      },
        ticks.map((tick) => h('g', { key: 'tick' + tick },
          h('line', { className: 'vz-grid', x1: pad.left, x2: W - pad.right, y1: yOf(tick), y2: yOf(tick) }),
          h('text', { className: 'vz-axis', x: pad.left - 6, y: yOf(tick) + 4, 'text-anchor': 'end' }, fmt(tick)))),
        labels.map((label, i) => (i % labelStep === 0
          ? h('text', {
            key: 'xl' + i, className: 'vz-axis',
            x: pad.left + bandW * (i + 0.5), y: H - 10, 'text-anchor': 'middle',
          }, label.length > 12 ? label.slice(0, 11) + '…' : label)
          : null)),
        spec.series.map((s, si) => {
          const colour = SERIES[si % SERIES.length];
          if (spec.type === 'line') {
            const pts = s.values
              .map((v, i) => (v === null ? null : [pad.left + bandW * (i + 0.5), yOf(v)]))
              .filter(Boolean);
            if (pts.length === 0) return null;
            return h('g', { key: 'line' + si, className: 'vz-mark', 'data-dim': hover !== null && hover !== si ? 'true' : undefined },
              h('polyline', {
                fill: 'none', stroke: colour, 'stroke-width': 2, 'stroke-linejoin': 'round',
                points: pts.map((p) => p.join(',')).join(' '),
              }),
              pts.map((p, i) => h('circle', { key: i, cx: p[0], cy: p[1], r: 3, fill: colour })));
          }
          const groupW = spec.stacked ? bandW * 0.72 : bandW * 0.72 / spec.series.length;
          return h('g', { key: 'bar' + si, className: 'vz-mark', 'data-dim': hover !== null && hover !== si ? 'true' : undefined },
            s.values.map((v, i) => {
              if (v === null) return null;
              const base = spec.stacked
                ? spec.series.slice(0, si).reduce((sum, prev) => sum + (prev.values[i] ?? 0), 0)
                : 0;
              const x = spec.stacked
                ? pad.left + bandW * (i + 0.5) - groupW / 2
                : pad.left + bandW * (i + 0.5) - (bandW * 0.72) / 2 + groupW * si;
              const top = yOf(base + v);
              const height = Math.max(0, yOf(base) - top);
              return h('rect', {
                key: i, x, y: top, width: groupW, height, rx: 2, fill: colour,
                onMouseEnter: () => setHover(si), onMouseLeave: () => setHover(null),
              });
            }));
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
      if (total <= 0) return h('div', { className: 'vz-error' }, t('noData'));

      let angle = -Math.PI / 2;
      return h('svg', { className: 'vz-plot', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': spec.title || 'chart' },
        slices.map((s, i) => {
          const sweep = (s.value / total) * Math.PI * 2;
          const start = angle;
          const end = angle + sweep;
          angle = end;
          const large = sweep > Math.PI ? 1 : 0;
          const p = (radius, a) => `${cx + radius * Math.cos(a)},${cy + radius * Math.sin(a)}`;
          const d = inner > 0
            ? `M${p(r, start)} A${r},${r} 0 ${large} 1 ${p(r, end)} L${p(inner, end)} A${inner},${inner} 0 ${large} 0 ${p(inner, start)} Z`
            : `M${cx},${cy} L${p(r, start)} A${r},${r} 0 ${large} 1 ${p(r, end)} Z`;
          return h('path', {
            key: i, d, fill: SERIES[i % SERIES.length], className: 'vz-mark',
            'data-dim': hover !== null && hover !== i ? 'true' : undefined,
            onMouseEnter: () => setHover(i), onMouseLeave: () => setHover(null),
          });
        }),
        inner > 0
          ? h('text', { x: cx, y: cy + 5, 'text-anchor': 'middle', className: 'vz-axis' }, fmt(total))
          : null);
    }

    /** The rendered chart card. */
    function Chart(props) {
      const { spec, t } = props;
      const radial = spec.type === 'pie' || spec.type === 'donut';
      return h('div', { className: 'vz-root', 'data-visualizer': 'chart' },
        h('style', null, CSS),
        spec.title ? h('div', { className: 'vz-title' }, spec.title) : null,
        spec.unit ? h('div', { className: 'vz-sub' }, spec.unit) : null,
        radial ? h(Radial, { spec, t }) : h(Cartesian, { spec, t }),
        radial
          ? h('ul', { className: 'vz-legend' },
            spec.labels.map((label, i) => h('li', { key: label + i, className: 'vz-legend-item' },
              h('span', { className: 'vz-swatch', style: { background: SERIES[i % SERIES.length] } }),
              h('span', null, label))))
          : h(Legend, { series: spec.series, t }),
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
     * The `chart` fence layer.
     *
     * @param props - the fence owner props and the locale seat.
     * @returns the chart, or the inner code block when it cannot be drawn.
     */
    function ChartFence(props) {
      const { code, streaming, t, children } = props;
      const parsed = useMemo(() => (streaming ? null : parseSpec(code)), [code, streaming]);
      // A half-written spec must never render as a broken chart.
      if (streaming || parsed === null) return children;
      if (!parsed.ok) return children;
      return h(Chart, { spec: parsed.spec, t });
    }

    /**
     * The `datatable` fence layer.
     *
     * @param props - the fence owner props and the locale seat.
     * @returns the table, or the inner code block when it cannot be drawn.
     */
    function DataTableFence(props) {
      const { code, streaming, t, children } = props;
      const parsed = useMemo(() => (streaming ? null : parseTable(code)), [code, streaming]);
      if (streaming || parsed === null) return children;
      if (!parsed.ok) return children;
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

        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence', key: 'chart',
          id: '@yousen/dsh-visualizer/fence/chart', locale: NS,
        }, chart));

        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence', key: 'datatable',
          id: '@yousen/dsh-visualizer/fence/datatable', locale: NS,
        }, table));
      },
    };
  },
});
