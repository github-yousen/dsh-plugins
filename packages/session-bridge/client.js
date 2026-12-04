window.__ModuleLoader__.load({
  id: '@yousen/dsh-session-bridge',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'sessionBridge';
    const PANEL_ID = 'session-bridge';
    const API = new URL('api/session-bridge', document.baseURI).href;
    const pendingRequests = new Map();

    const CSS = `
.cwb *{box-sizing:border-box}
.cwb{height:100%;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base,transparent);color:var(--dsw-alias-label-primary,inherit);font-family:inherit;font-size:13px}
.cwb-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:22px 24px 14px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.18))}
.cwb-title{margin:0;font-size:17px;font-weight:600;letter-spacing:.2px}
.cwb-sub{margin:6px 0 0;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary);max-width:560px}
.cwb-head-actions{display:flex;gap:8px;align-items:center;flex-shrink:0}
.cwb-btn{font:inherit;font-size:12px;padding:6px 11px;border-radius:7px;cursor:pointer;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.28));background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.07));color:var(--dsw-alias-label-primary,inherit)}
.cwb-btn:hover:not(:disabled){border-color:var(--dsw-alias-border-l2,rgba(127,127,127,.5))}
.cwb-btn:disabled{opacity:.5;cursor:default}
.cwb-btn--primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary)}
.cwb-search{margin:14px 24px 4px;width:auto;padding:8px 11px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.28));background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.07));color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:12px;outline:none}
.cwb-search:focus{border-color:var(--dsw-alias-brand-primary)}
.cwb-scroll{flex:1;overflow:auto;padding:10px 24px 32px}
.cwb-group{margin-top:14px}
.cwb-grouphead{display:flex;align-items:center;gap:9px;width:100%;padding:9px 10px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:13px;font-weight:600;cursor:pointer;text-align:left}
.cwb-grouphead:hover{background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.07))}
.cwb-caret{width:12px;flex-shrink:0;color:var(--dsw-alias-label-secondary);transition:transform .15s}
.cwb-caret--closed{transform:rotate(-90deg)}
.cwb-folder{width:16px;height:16px;flex-shrink:0;color:var(--dsw-alias-label-secondary)}
.cwb-groupname{flex:1}
.cwb-count{font-size:11px;font-weight:500;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.12));border-radius:999px;padding:1px 8px}
.cwb-list{margin:4px 0 0 14px;padding-left:10px;border-left:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.18))}
.cwb-row{border-radius:8px;margin:3px 0;overflow:hidden}
.cwb-row:hover{background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.07))}
.cwb-rowmain{display:flex;align-items:center;gap:8px;padding:8px 9px;cursor:pointer}
.cwb-expand{width:14px;height:14px;padding:0;border:0;background:none;color:var(--dsw-alias-label-secondary);cursor:pointer;flex-shrink:0;display:flex;align-items:center}
.cwb-expand .cwb-caret{width:12px;height:12px}
.cwb-dot{width:7px;height:7px;border-radius:50%;flex-shrink:0;background:var(--dsw-alias-state-success-primary)}
.cwb-dot--error{background:var(--dsw-alias-state-error-primary)}
.cwb-rowtext{flex:1;min-width:0;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.cwb-rowtitle{font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.35}
.cwb-rowmeta{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.cwb-time{font-size:11px;color:var(--dsw-alias-label-secondary);flex-shrink:0}
.cwb-resume{font:inherit;font-size:11px;padding:4px 9px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.3));background:var(--dsw-alias-bg-overlay,rgba(127,127,127,.09));color:var(--dsw-alias-brand-primary);cursor:pointer;flex-shrink:0;opacity:.55;transition:opacity .12s}
.cwb-row:hover .cwb-resume,.cwb-resume:focus{opacity:1}
.cwb-resume:disabled{opacity:.4;cursor:default}
.cwb-preview{padding:8px 12px 12px 30px;font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-secondary);max-height:230px;overflow:auto}
.cwb-turn{margin:0 0 7px;padding-left:8px;border-left:2px solid var(--dsw-alias-border-l1,rgba(127,127,127,.25))}
.cwb-turn b{font-weight:600;color:var(--dsw-alias-label-primary,inherit)}
.cwb-empty{padding:26px 10px;text-align:center;font-size:12px;color:var(--dsw-alias-label-secondary)}
.cwb-error,.cwb-notice{margin:10px 24px;padding:9px 12px;border-radius:8px;font-size:12px;background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.08))}
.cwb-error{color:var(--dsw-alias-state-error-primary)}
.cwb-notice{color:var(--dsw-alias-state-success-primary)}
.cwb-foot{padding:10px 24px 16px;font-size:11px;color:var(--dsw-alias-label-secondary);line-height:1.5;border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.18))}
.cwb-tag{display:inline-block;font-size:10px;padding:1px 6px;border-radius:4px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.12));margin-right:6px}
`;

    /* ---------------------------------------------------------------- icons */
    function FolderIcon() {
      return h('svg', { className: 'cwb-folder', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.2h7A1.5 1.5 0 0 1 19 9.7v8.3a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 3 18z' }));
    }
    function CaretIcon(props) {
      return h('svg', { className: 'cwb-caret' + (props.closed ? ' cwb-caret--closed' : ''), viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M2.5 4.5 6 8l3.5-3.5' }));
    }
    function PanelIcon(props) {
      const s = (props && props.size) || 20;
      return h('svg', { viewBox: '0 0 24 24', width: s, height: s, fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.2h7A1.5 1.5 0 0 1 19 9.7v8.3a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 3 18z' }),
        h('path', { d: 'M8.5 13.5h7M8.5 16.5h4.5' }));
    }

    /* ------------------------------------------------------------ utilities */
    function relTime(ms, t) {
      if (!ms || !Number.isFinite(ms)) return '';
      const diff = Date.now() - ms;
      if (diff < 0) return t('justNow');
      const min = Math.floor(diff / 60000);
      if (min < 1) return t('justNow');
      if (min < 60) return t('minutes').replace('{n}', min);
      const hr = Math.floor(min / 60);
      if (hr < 24) return t('hours').replace('{n}', hr);
      const day = Math.floor(hr / 24);
      return t('days').replace('{n}', day);
    }
    function shortPath(p) {
      if (!p) return '';
      const parts = String(p).replace(/[\\/]+$/, '').split(/[\\/]/);
      return parts[parts.length - 1] || String(p);
    }

    async function call(body) {
      const init = {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'accept': 'application/json' },
        credentials: 'same-origin',
      };
      if (body !== undefined) {
        init.headers['content-type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      let response;
      try { response = await fetch(API, init); }
      catch (e) { throw new Error('无法连接桥接服务：' + (e && e.message ? e.message : e)); }
      const txt = await response.text();
      let value = {};
      try { value = txt ? JSON.parse(txt) : {}; } catch { /* ignore */ }
      if (!response.ok || value.ok === false) throw new Error(value.error || ('请求失败 (' + response.status + ')'));
      return value.value;
    }

    /* ------------------------------------------------------------ components */
    function SessionRow(props) {
      const s = props.session;
      const t = props.t;
      const [open, setOpen] = React.useState(false);
      const [busy, setBusy] = React.useState(false);
      const turns = Array.isArray(s.turns) ? s.turns : [];

      const doResume = async (ev) => {
        ev.stopPropagation();
        setBusy(true);
        try {
          // Only the id crosses the wire; the Host re-resolves from its own
          // read-only scan so the caller cannot choose cwd or prompt text.
          // The bridged turn is a one-word acknowledgement ("已同步") whose only
          // purpose is to clear DSH's `blank` phase so the session shows up in the
          // sidebar. The model is instructed to reply with nothing else.
          const key = s.app + ':' + s.id;
          if (!pendingRequests.has(key)) pendingRequests.set(key, crypto.randomUUID());
          const result = await call({ action: 'bridge', app: s.app, id: s.id, requestId: pendingRequests.get(key), start: true });
          if (!result?.sessionId) throw new Error(t('injectionFailed'));
          if (result.injected) pendingRequests.delete(key);
          const ui = props.ctx.get('uiWorkspace');
          if (ui && typeof ui.openSession === 'function') {
            ui.openSession(result.sessionId); // SessionTarget = bare SessionId
            props.onResumed(result);
          } else {
            // The session exists; tell the user where it is instead of silently
            // pretending the open succeeded.
            props.onResumed({ ...result, opened: false });
          }
        } catch (e) {
          props.onError(String(e && e.message ? e.message : e));
        } finally { setBusy(false); }
      };

      const toggle = (e) => { e.stopPropagation(); setOpen(!open); };
      return h('div', { className: 'cwb-row' },
        h('div', { className: 'cwb-rowmain', title: (s.cwd || '') + '\n' + s.id },
          h('button', {
            className: 'cwb-expand', onClick: toggle,
            'aria-expanded': open, 'aria-label': t('preview'),
          }, h(CaretIcon, { closed: !open })),
          h('span', { className: 'cwb-dot' + (s.state === 'error' ? ' cwb-dot--error' : '') }),
          h('button', {
            className: 'cwb-rowtext', onClick: toggle,
            'aria-expanded': open, 'aria-label': t('preview'),
          },
            h('div', { className: 'cwb-rowtitle' }, s.title || '(未命名)'),
            h('div', { className: 'cwb-rowmeta' }, shortPath(s.cwd) || s.id.slice(0, 12)),
          ),
          h('span', { className: 'cwb-time', title: s.updatedAt ? t('lastActivity') + ': ' + new Date(s.updatedAt).toLocaleString() : t('unknownTime') }, relTime(s.updatedAt, t)),
          s.partial ? h('span', { className: 'cwb-tag', title: t('partialExcerpt') }, t('partial')) : null,
          h('button', {
            className: 'cwb-resume', disabled: busy || !s.canBridge,
            onClick: doResume, title: s.canBridge ? t('resumeTip') : t('bridgeUnavailable'),
          }, busy ? t('resuming') : t('resume')),
        ),
        open ? h('div', { className: 'cwb-preview' },
          turns.length
            ? turns.map((turn, i) => h('p', { className: 'cwb-turn', key: i },
                h('b', null, turn.role === 'assistant' ? t('assistant') : t('user')),
                '：' + (turn.text || '')))
            : h('div', null, t('noPreview')),
          h('div', { style: { marginTop: 6 } },
            !s.canBridge ? h('p', null, t('bridgeUnavailable')) : null,
            h('button', { className: 'cwb-btn cwb-btn--primary', disabled: busy || !s.canBridge, onClick: doResume },
              busy ? t('resuming') : t('resumeToDsh'))),
        ) : null,
      );
    }

    function Group(props) {
      const t = props.t;
      const [closed, setClosed] = React.useState(false);
      const items = props.items || [];
      return h('div', { className: 'cwb-group' },
        h('button', {
          className: 'cwb-grouphead', onClick: () => setClosed(!closed),
          'aria-expanded': !closed,
        },
          h(CaretIcon, { closed }),
          h(FolderIcon, null),
          h('span', { className: 'cwb-groupname' }, props.label),
          h('span', { className: 'cwb-tag' }, t('status_' + (props.source?.status || 'ready'))),
          h('span', { className: 'cwb-count' }, items.length),
        ),
        !closed ? (items.length
          ? h('div', { className: 'cwb-list' }, items.map((s) => h(SessionRow, {
              key: s.app + ':' + s.id, session: s, t, ctx: props.ctx,
              onError: props.onError, onResumed: props.onResumed,
            })))
          : h('div', { className: 'cwb-empty' }, props.filtered ? t('noMatches') : t('status_' + (props.source?.status || 'empty')))) : null,
        !closed && props.source?.diagnostics?.length ? h('details', { className: 'cwb-preview' },
          h('summary', null, t('diagnostics')),
          h('div', null, (props.source.roots || []).join(' · ')),
          ...props.source.diagnostics.slice(0, 6).map((d, i) => h('p', { key: i }, d.code + ' · ' + d.path))) : null,
      );
    }

    function Panel(props) {
      const ctx = props.ctx;
      const t = props.t;
      const [data, setData] = React.useState(null);
      const [error, setError] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const [query, setQuery] = React.useState('');
      const [notice, setNotice] = React.useState('');

      const mounted = React.useRef(true);
      React.useEffect(() => () => { mounted.current = false; }, []);
      const load = React.useCallback((refresh) => {
        setBusy(true);
        return call(refresh ? { action: 'refresh' } : undefined)
          .then((v) => { if (mounted.current) { setData(v); setError(''); } })
          .catch((e) => { if (mounted.current) setError(String(e && e.message ? e.message : e)); })
          .finally(() => { if (mounted.current) setBusy(false); });
      }, []);
      React.useEffect(() => { load(false); }, [load]);
      const [, tick] = React.useReducer(n => n + 1, 0);
      React.useEffect(() => { const timer = setInterval(tick, 60000); return () => clearInterval(timer); }, []);

      const filter = (list) => {
        const q = query.trim().toLowerCase();
        if (!q) return list || [];
        return (list || []).filter((s) =>
          (s.title || '').toLowerCase().includes(q) ||
          (s.cwd || '').toLowerCase().includes(q) ||
          (s.id || '').toLowerCase().includes(q));
      };
      const onResumed = (r) => {
        const short = r && r.sessionId ? ' · ' + r.sessionId.slice(0, 8) : '';
        if (!r?.injected) {
          setNotice('');
          setError(t('partialBridge') + short + (r?.error ? ' · ' + r.error : ''));
          return;
        }
        const text = r && r.opened === false
          ? t('resumedNoOpen') + short
          : t('resumed') + short;
        setNotice(text);
        setError('');
      };

      return h('div', { className: 'cwb' },
        h('style', null, CSS),
        h('div', { className: 'cwb-head' },
          h('div', null,
            h('h1', { className: 'cwb-title' }, t('panel')),
            h('p', { className: 'cwb-sub' }, t('subtitle')),
          ),
          h('div', { className: 'cwb-head-actions' },
            h('button', {
              className: 'cwb-btn', disabled: busy,
              onClick: () => load(true),
            }, busy ? t('loading') : t('refresh')),
          ),
        ),
        error ? h('div', { className: 'cwb-error', role: 'alert' }, error) : null,
        notice ? h('div', { className: 'cwb-notice', role: 'status', 'aria-live': 'polite' }, notice) : null,
        h('input', {
          className: 'cwb-search', value: query,
          placeholder: t('searchPlaceholder'),
          onChange: (e) => setQuery(e.target.value),
          'aria-label': t('searchPlaceholder'),
        }),
        h('div', { className: 'cwb-scroll' },
          data ? h(React.Fragment, null,
            ...(data.sources || []).map(source => h(Group, { key: source.app, label: source.name, source,
              items: filter(source.sessions), filtered: !!query.trim(), t, ctx,
              onError: setError, onResumed: onResumed })),
          ) : h('div', { className: 'cwb-empty' }, busy ? t('loading') : t('empty')),
        ),
        h('div', { className: 'cwb-foot' }, t('footnote')),
      );
    }

    /* ------------------------------------------------------------- dictionary */
    const dict = {
      zh: {
        panel: '会话桥', subtitle: 'CodeBuddy、WorkBuddy、Codex、Claude Code 的本地会话汇总。点「衔接到 DSH」会在原工作目录创建新会话，用最近文本继续任务；会向当前模型发送摘录，但不重放旧工具或权限。',
        refresh: '刷新', loading: '加载中…', resume: '衔接', resuming: '处理中…',
        resumeToDsh: '衔接到 DSH 会话', resumeTip: '新建 DSH 会话并载入该会话的最近对话作为上下文',
        preview: '展开/收起会话摘录',
        resumed: '已创建 DSH 会话、注入上下文并打开', resumedNoOpen: '已创建 DSH 会话并注入上下文，但未能自动打开',
        empty: '暂无数据', emptyGroup: '该目录没有会话', noMatches: '没有匹配的会话',
        noPreview: '（无可预览的对话摘录）', user: '用户', assistant: '助手',
        searchPlaceholder: '搜索会话标题、目录或 ID…',
        justNow: '刚刚', minutes: '{n}分钟', hours: '{n}小时', days: '{n}天',
        footnote: '只读扫描，不修改原会话。衔接只传有限文本，不转移工具、Goal、权限或附件。历史正文可能有敏感信息，发送前请查看完整摘录。时间悬停可看完整日期；列表受读取上限约束。',
        injectionFailed: '上下文未注入，衔接未完成', partialBridge: '已创建会话但未完成上下文注入，请检查该会话', lastActivity: '最后活动', unknownTime: '时间未知',
        bridgeUnavailable: '原工作目录不可用或没有可读文本，不能安全衔接', partial: '有限摘录', partialExcerpt: '只读取有界的头部和尾部记录，部分历史未包含',
        diagnostics: '来源路径与读取提示', status_ready: '可用', status_partial: '部分可读', status_missing: '未发现本地目录',
        status_empty: '没有可读会话', status_error: '读取失败', status_disabled: '已禁用',
      },
      en: {
        panel: 'Session bridge', subtitle: 'Local conversations from CodeBuddy, WorkBuddy, Codex and Claude Code. Bridging creates a new DSH conversation in the recorded workspace and sends a recent text excerpt to your current model; old tools and permissions are never replayed.',
        refresh: 'Refresh', loading: 'Loading…', resume: 'Bridge', resuming: 'Working…',
        resumeToDsh: 'Bridge to a DSH session', resumeTip: 'Create a DSH session and load the recent turns as context',
        preview: 'Expand or collapse the conversation excerpt',
        resumed: 'DSH session created, context injected and opened', resumedNoOpen: 'DSH session created and context injected, but it could not be opened automatically',
        empty: 'No data yet', emptyGroup: 'No sessions in this folder', noMatches: 'No matching sessions',
        noPreview: '(No conversation excerpt available)', user: 'User', assistant: 'Assistant',
        searchPlaceholder: 'Search titles, folders or IDs…',
        justNow: 'just now', minutes: '{n}m', hours: '{n}h', days: '{n}d',
        footnote: 'Read-only local scan. Bridging transfers bounded text, not tools, Goal, permissions or attachments. Historical text may contain sensitive information: review the full excerpt before sending. Hover relative time for exact last activity. Read limits apply.',
        injectionFailed: 'Context was not injected; bridging is incomplete', partialBridge: 'Session created but context injection is incomplete; inspect that conversation', lastActivity: 'Last activity', unknownTime: 'Unknown time',
        bridgeUnavailable: 'The workspace is unavailable or no readable excerpt exists', partial: 'Excerpt', partialExcerpt: 'Only bounded head and tail records were read; some history is omitted',
        diagnostics: 'Source paths and read notices', status_ready: 'Ready', status_partial: 'Partially readable', status_missing: 'Local directory not found',
        status_empty: 'No readable sessions', status_error: 'Read failed', status_disabled: 'Disabled',
      },
    };

    return {
      inject: ['slots', 'locale', 'uiWorkspace'],
      apply(ctx) {
        ctx.effect(() => { pendingRequests.clear(); return () => pendingRequests.clear(); }, 'session-bridge: pending requests');
        ctx.effect(() => ctx.locale.register(NS, dict), 'session-bridge: dictionaries');
        const t = ctx.locale.bind(NS);
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: PANEL_ID, locale: NS, inject: () => ({}),
        }, (panelProps) => h(Panel, { ctx, t, ...panelProps })));
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 12,
          label: () => t('panel'), locale: NS,
        }, PanelIcon));
      },
    };
  },
});
