window.__ModuleLoader__.load({
  id: '@yousen/dsh-superagent-lite',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = 'dshSuperagentLite';
    const PANEL_ID = 'dsh-superagent-lite';
    const API = '/superagent-lite/api';
    const CSS = `
.sa-lite-panel{box-sizing:border-box;height:100%;overflow:auto;padding:28px 32px 48px;color:var(--dsw-alias-text-primary);font-family:inherit}
.sa-lite-panel *{box-sizing:border-box}
.sa-lite-header{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap;margin-bottom:20px}
.sa-lite-h1{margin:0;font-size:22px;font-weight:600;color:var(--dsw-alias-text-primary)}
.sa-lite-h2{margin:24px 0 8px;font-size:14px;font-weight:600;color:var(--dsw-alias-text-secondary)}
.sa-lite-sub{margin:6px 0 0;font-size:13px;color:var(--dsw-alias-text-secondary);max-width:640px;line-height:1.6}
.sa-lite-stats{display:flex;align-items:center;gap:14px;font-size:12px;color:var(--dsw-alias-text-secondary);flex-wrap:wrap}
.sa-lite-stats>span{white-space:nowrap}
.sa-lite-add{display:flex;flex-direction:column;gap:8px;padding:16px;border:1px solid var(--dsw-alias-border-default);border-radius:12px;background:var(--dsw-alias-bg-surface)}
.sa-lite-input{width:100%;padding:10px 12px;border:1px solid var(--dsw-alias-border-default);border-radius:8px;background:var(--dsw-alias-bg-canvas);color:var(--dsw-alias-text-primary);font:inherit;font-size:13px;resize:vertical}
.sa-lite-input:focus{outline:2px solid var(--dsw-alias-border-focus);outline-offset:0}
.sa-lite-input--note{resize:none}
.sa-lite-add__row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.sa-lite-btn{padding:6px 12px;border:1px solid var(--dsw-alias-border-default);border-radius:7px;background:var(--dsw-alias-bg-surface);color:var(--dsw-alias-text-primary);font:inherit;font-size:12px;cursor:pointer}
.sa-lite-btn:hover:not(:disabled){border-color:var(--dsw-alias-border-strong)}
.sa-lite-btn:disabled{opacity:.5;cursor:default}
.sa-lite-btn--primary{background:var(--dsw-alias-accent-primary);border-color:var(--dsw-alias-accent-primary);color:var(--dsw-alias-text-on-accent)}
.sa-lite-btn--danger{color:var(--dsw-alias-text-danger)}
.sa-lite-link{padding:0;border:0;background:none;color:var(--dsw-alias-text-link);font:inherit;font-size:12px;cursor:pointer;text-decoration:underline}
.sa-lite-error{color:var(--dsw-alias-text-danger);font-size:12px}
.sa-lite-router{padding:8px 12px;margin:12px 0;font-size:12px;color:var(--dsw-alias-text-secondary);border:1px dashed var(--dsw-alias-border-default);border-radius:8px}
.sa-lite-filters{display:flex;gap:4px;margin:20px 0 10px;border-bottom:1px solid var(--dsw-alias-border-default)}
.sa-lite-tab{padding:8px 14px;border:0;border-bottom:2px solid transparent;background:none;color:var(--dsw-alias-text-secondary);font:inherit;font-size:13px;cursor:pointer}
.sa-lite-tab--active{color:var(--dsw-alias-text-primary);border-bottom-color:var(--dsw-alias-accent-primary)}
.sa-lite-list{display:flex;flex-direction:column;gap:10px}
.sa-lite-ticket{padding:12px 14px;border:1px solid var(--dsw-alias-border-default);border-radius:10px;background:var(--dsw-alias-bg-surface)}
.sa-lite-ticket__head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}
.sa-lite-ticket__title{font-size:13px;font-weight:500;color:var(--dsw-alias-text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sa-lite-ticket__meta{display:flex;gap:12px;flex-wrap:wrap;margin-top:6px;font-size:11px;color:var(--dsw-alias-text-tertiary)}
.sa-lite-ticket__report,.sa-lite-ticket__question{margin-top:8px;padding:8px 10px;border-radius:6px;font-size:12px;line-height:1.5;background:var(--dsw-alias-bg-canvas);color:var(--dsw-alias-text-secondary)}
.sa-lite-ticket__question{color:var(--dsw-alias-text-warning)}
.sa-lite-ticket__actions{display:flex;gap:8px;margin-top:10px}
.sa-lite-badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;white-space:nowrap;border:1px solid transparent}
.sa-lite-badge--active{color:var(--dsw-alias-text-link);border-color:var(--dsw-alias-border-default)}
.sa-lite-badge--warn{color:var(--dsw-alias-text-warning);border-color:var(--dsw-alias-text-warning)}
.sa-lite-badge--ok{color:var(--dsw-alias-text-success)}
.sa-lite-badge--muted{color:var(--dsw-alias-text-tertiary)}
.sa-lite-empty{padding:32px;text-align:center;font-size:13px;color:var(--dsw-alias-text-tertiary)}
.sa-lite-activities{margin-top:8px}
.sa-lite-activity{display:flex;gap:10px;padding:4px 0;font-size:11px;color:var(--dsw-alias-text-secondary)}
.sa-lite-activity__time{color:var(--dsw-alias-text-tertiary);white-space:nowrap}
`;

    function Icon(props) {
      const s = (props && props.size) || 20;
      return h('svg', {
        viewBox: '0 0 24 24', width: s, height: s, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('circle', { cx: 12, cy: 5, r: 2.1 }),
        h('circle', { cx: 5, cy: 18, r: 2.1 }),
        h('circle', { cx: 19, cy: 18, r: 2.1 }),
        h('path', { d: 'M12 7.1v4.2M10.5 12.8 6.4 16.3M13.5 12.8l4.1 3.5' }),
      );
    }

    async function call(path, method, body) {
      const init = { method: method || 'GET', headers: { 'x-superagent-request': '1' } };
      if (body !== undefined) {
        init.headers['content-type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      let response;
      try { response = await fetch(`${API}/${path}`, init); }
      catch { throw new Error('无法连接 Superagent 服务'); }
      const text = await response.text();
      let value = {};
      try { value = text ? JSON.parse(text) : {}; } catch { /* empty */ }
      if (!response.ok || value.ok === false) throw new Error(value.error || `请求失败 (${response.status})`);
      return value.value;
    }

    const STAGE_LABEL = {
      'working/queued': '排队中', 'working': '执行中',
      'person/answer': '等待回答', 'person/review': '待验收',
      'person/blocked': '受阻', 'person/delivery': '投递失败',
      'ended/ready': '已完成', 'ended/stopped': '已停止', 'ended/failed': '已失败',
    };
    const stageTone = (stage) => stage.startsWith('person/') ? 'warn'
      : stage.startsWith('ended/') ? (stage === 'ended/ready' ? 'ok' : 'muted')
      : 'active';

    function Badge(props) {
      return h('span', { className: `sa-lite-badge sa-lite-badge--${props.tone || 'muted'}` }, props.children);
    }

    function TicketRow(props) {
      const t = props.ticket;
      const busy = props.busy;
      return h('div', { className: 'sa-lite-ticket' },
        h('div', { className: 'sa-lite-ticket__head' },
          h('span', { className: 'sa-lite-ticket__title', title: t.title }, t.title),
          h(Badge, { tone: stageTone(t.stage) }, STAGE_LABEL[t.stage] || t.stage),
        ),
        h('div', { className: 'sa-lite-ticket__meta' },
          h('span', null, t.id),
          h('span', null, t.workerSessionId || '会话待创建'),
          h('span', null, t.updatedAt ? new Date(t.updatedAt).toLocaleString() : ''),
        ),
        t.report ? h('div', { className: 'sa-lite-ticket__report' }, t.report) : null,
        t.question ? h('div', { className: 'sa-lite-ticket__question' }, `待回答：${t.question}`) : null,
        h('div', { className: 'sa-lite-ticket__actions' },
          h('button', {
            className: 'sa-lite-btn', disabled: busy,
            onClick: () => props.onOpen(t.workerSessionId),
            title: '打开该任务的执行会话',
          }, '打开会话'),
          ['person/blocked', 'person/delivery', 'ended/failed', 'ended/stopped'].includes(t.stage)
            ? h('button', { className: 'sa-lite-btn', disabled: busy, onClick: () => props.onRetry(t.id) }, '重试') : null,
          !t.ended
            ? h('button', { className: 'sa-lite-btn sa-lite-btn--danger', disabled: busy, onClick: () => props.onStop(t.id) }, '停止') : null,
        ),
      );
    }

    function Panel(props) {
      const ctx = props.ctx;
      const t = props.t;
      const [state, setState] = React.useState(null);
      const [error, setError] = React.useState('');
      const [text, setText] = React.useState('');
      const [note, setNote] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const [filter, setFilter] = React.useState('open');

      const load = React.useCallback(() => {
        return call('state').then(setState).catch(e => setError(String(e.message || e)));
      }, []);
      React.useEffect(() => {
        load();
        const timer = setInterval(() => { if (!document.hidden) load(); }, 3000);
        return () => clearInterval(timer);
      }, [load]);

      const act = async (fn) => {
        setBusy(true); setError('');
        try { await fn(); await load(); }
        catch (e) { setError(String(e.message || e)); }
        finally { setBusy(false); }
      };
      const add = () => {
        if (!text.trim()) { setError(t('empty')); return; }
        act(async () => { await call('tasks', 'POST', { text: text.trim(), note: note.trim() }); setText(''); setNote(''); });
      };
      const openSession = (id) => {
        if (!id) return;
        const ui = ctx.get('uiWorkspace');
        if (ui && typeof ui.openSession === 'function') ui.openSession({ sessionId: id });
      };

      const tickets = (state?.tickets || []).filter(x => filter === 'all' ? true
        : filter === 'open' ? !x.ended : x.ended);

      return h('div', { className: 'sa-lite-panel' },
        h('style', null, CSS),
        h('div', { className: 'sa-lite-header' },
          h('div', null,
            h('h1', { className: 'sa-lite-h1' }, t('panel')),
            h('p', { className: 'sa-lite-sub' }, t('subtitle')),
          ),
          h('div', { className: 'sa-lite-stats' },
            h('span', null, `${t('running')} ${state?.running ?? 0}/${state?.maxWorkers ?? '-'}`),
            h('span', null, `${t('queued')} ${state?.queued ?? 0}`),
            h('span', null, `${t('needsPerson')} ${state?.needsPerson ?? 0}`),
            h('button', {
              className: 'sa-lite-btn', disabled: busy,
              onClick: () => act(() => call('pause', 'POST', { paused: !state?.paused })),
            }, state?.paused ? t('resume') : t('pause')),
          ),
        ),
        h('div', { className: 'sa-lite-add' },
          h('textarea', {
            className: 'sa-lite-input', rows: 3, value: text,
            placeholder: t('placeholder'),
            onChange: e => setText(e.target.value),
          }),
          h('input', {
            className: 'sa-lite-input sa-lite-input--note', value: note,
            placeholder: t('notePlaceholder'),
            onChange: e => setNote(e.target.value),
          }),
          h('div', { className: 'sa-lite-add__row' },
            h('button', { className: 'sa-lite-btn sa-lite-btn--primary', disabled: busy, onClick: add }, t('add')),
            h('button', { className: 'sa-lite-btn', disabled: busy, onClick: () => act(() => call('router', 'POST')) }, t('router')),
            error ? h('span', { className: 'sa-lite-error' }, error) : null,
          ),
        ),
        state?.routerSessionId
          ? h('div', { className: 'sa-lite-router' }, `${t('routerSession')}：`,
              h('button', { className: 'sa-lite-link', onClick: () => openSession(state.routerSessionId) }, state.routerSessionId))
          : null,
        h('div', { className: 'sa-lite-filters' },
          [['open', t('open')], ['ended', t('ended')], ['all', t('all')]].map(([key, label]) =>
            h('button', {
              key, className: `sa-lite-tab ${filter === key ? 'sa-lite-tab--active' : ''}`,
              onClick: () => setFilter(key),
            }, label)),
        ),
        h('div', { className: 'sa-lite-list' },
          tickets.length ? tickets.map(ticket => h(TicketRow, {
            key: ticket.id, ticket, busy,
            onOpen: openSession,
            onStop: id => act(() => call(`tasks/${id}/stop`, 'POST')),
            onRetry: id => act(() => call(`tasks/${id}/retry`, 'POST')),
          })) : h('div', { className: 'sa-lite-empty' }, state ? t('emptyList') : t('loading')),
        ),
        h('div', { className: 'sa-lite-activities' },
          h('h2', { className: 'sa-lite-h2' }, t('activity')),
          (state?.activities || []).slice(0, 12).map((a, i) =>
            h('div', { key: i, className: 'sa-lite-activity' },
              h('span', { className: 'sa-lite-activity__time' }, a.at ? new Date(a.at).toLocaleTimeString() : ''),
              h('span', null, a.text || a.kind || ''),
            )),
        ),
      );
    }

    return {
      inject: ['slots', 'locale', 'uiWorkspace'],
      apply(ctx) {
        const dict = {
          zh: {
            panel: 'Superagent', subtitle: '添加任务后，每个任务由独立的执行会话完成，统筹会话统一追踪。',
            running: '执行', queued: '排队', needsPerson: '待人处理', pause: '暂停', resume: '继续',
            add: '添加任务', router: '打开统筹会话', routerSession: '统筹会话',
            placeholder: '描述一个任务，例如：为登录模块补上单元测试', notePlaceholder: '补充说明（可选）',
            open: '进行中', ended: '已结束', all: '全部', loading: '加载中…', emptyList: '暂无任务',
            activity: '最近动态', empty: '请先填写任务内容',
          },
          en: {
            panel: 'Superagent', subtitle: 'Add a task and each one runs in its own worker session while a router session coordinates them.',
            running: 'Running', queued: 'Queued', needsPerson: 'Needs you', pause: 'Pause', resume: 'Resume',
            add: 'Add task', router: 'Open router', routerSession: 'Router session',
            placeholder: 'Describe a task, e.g. add unit tests for the login module', notePlaceholder: 'Optional note',
            open: 'Open', ended: 'Ended', all: 'All', loading: 'Loading…', emptyList: 'No tasks yet',
            activity: 'Recent activity', empty: 'Enter a task first',
          },
        };
        ctx.effect(() => ctx.locale.register(NS, dict), 'superagent-lite: dictionaries');
        const t = ctx.locale.bind(NS);
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: PANEL_ID, locale: NS, inject: () => ({}),
        }, (props) => h(Panel, { ctx, t, ...props })));
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 11, label: () => t('panel'), locale: NS,
        }, Icon));
      },
    };
  },
});
