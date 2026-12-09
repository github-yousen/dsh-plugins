/**
 * Message actions: Edit and Rewind buttons beside every message you sent.
 *
 * The whole feature is Client-side because both operations are existing Session
 * capabilities:
 *
 * - `ctx.sessions.fork({ sessionId, atSeq })` cuts a new Session at an exact
 *   inclusive event boundary.
 * - `ctx.uiWorkspace.openSession(id)` switches to a session.
 * - `session.prompt(content, 'queue')` sends text into a session.
 *
 * ## Why this replaces the `user` renderer
 *
 * `conversation.chat.user.before` is the natural home for a decoration, but its
 * owner props are only `{ source, kind }`, and `source` for an ordinary message
 * is `{ kind: 'user' }` — no event `seq`, no text. A rewind must address an
 * exact event, so that slot cannot carry this feature.
 *
 * `conversation.chat.node` is keyed by node kind and reusing a key replaces that
 * kind's renderer. Registering `user` again therefore takes over the row, which
 * gives this module `node.data` with `seq`, `content`, `time`, `source`,
 * `referenceLabels` and `skillNames`. To keep the host's presentation, the row
 * delegates its bubble to the `conversation.chat.user.content` Factory — the same
 * one the shipped renderer uses — so the bubble, attachments and reference
 * summary look unchanged.
 *
 * ## Rewind is a fork, not a truncation
 *
 * The Session log is append-only and the Session Controller exposes no truncate
 * command, so a rewind creates a Session that ends at the chosen message and
 * opens it. The original conversation is untouched, which makes a mistaken
 * rewind recoverable by switching back.
 *
 * @module @yousen/dsh-message-actions/client
 */

window.__ModuleLoader__.load({
  id: '@yousen/dsh-message-actions',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useRef, useState } = React;
    const zh = require('./locale/zh.json');
    const en = require('./locale/en.json');

    /** Locale namespace declared by the bundle's `locale/*.json`. */
    const NS = 'messageActions';

    const CSS = `
.ma-row{display:flex;flex-direction:column;align-items:flex-end;gap:2px;width:100%}
.ma-bar{display:flex;align-items:center;gap:2px;opacity:.62;transition:opacity .12s ease}
.ma-bar:hover,.ma-bar:focus-within{opacity:1}
.ma-btn{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 7px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1;cursor:pointer}
.ma-btn:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.ma-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.ma-btn[aria-disabled="true"]{opacity:.45;cursor:default;pointer-events:none}
.ma-btn svg{width:13px;height:13px;flex:none}
.ma-editor{display:flex;flex-direction:column;gap:6px;width:100%;margin:6px 0 2px;padding:8px;border-radius:10px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-overlay);box-sizing:border-box}
.ma-textarea{width:100%;min-height:64px;max-height:40vh;resize:vertical;padding:6px 8px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:var(--dsh-content-font-size,14px);line-height:1.5;box-sizing:border-box}
.ma-textarea:focus{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-1px}
.ma-editor-actions{display:flex;align-items:center;justify-content:flex-end;gap:6px}
.ma-hint{flex:1;min-width:0;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:1.4}
.ma-primary{height:26px;padding:0 12px;border:0;border-radius:7px;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-onbrand,#fff);font:inherit;font-size:12px;cursor:pointer}
.ma-primary:hover{filter:brightness(1.06)}
.ma-primary[aria-disabled="true"]{opacity:.5;cursor:default}
.ma-ghost{height:26px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.ma-ghost:hover{background:var(--dsw-alias-bg-layer-2)}
.ma-error{margin:4px 0 0;color:var(--dsw-alias-danger-primary,#d64545);font-size:12px;line-height:1.4}
`;

    const ICON_EDIT = h('svg', { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true },
      h('path', { d: 'M11.2 2.4l2.4 2.4L5.6 12.8 2.4 13.6l.8-3.2z' }),
      h('path', { d: 'M9.8 3.8l2.4 2.4' }));

    const ICON_REWIND = h('svg', { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true },
      h('path', { d: 'M3.2 8a4.8 4.8 0 1 0 1.6-3.6' }),
      h('path', { d: 'M2.6 2.6v3.2h3.2' }));

    /** Plain text of a durable message content array. */
    function textOf(content) {
      if (!Array.isArray(content)) return '';
      return content
        .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text)
        .join('\n')
        .trim();
    }

    /** The prepared content shape the user.content Factory expects. */
    function prepareContent(data) {
      const parts = Array.isArray(data.content) ? data.content : [];
      const text = textOf(parts);
      const attachments = [];
      const extraBlocks = [];
      for (const part of parts) {
        if (!part || typeof part !== 'object') continue;
        if (part.type === 'text') continue;
        if (part.type === 'image' && part.image) attachments.push({ type: 'image', image: part.image });
        else if (part.type === 'file' && part.file) attachments.push({ type: 'file', file: part.file });
        else extraBlocks.push(part);
      }
      return {
        text,
        attachments,
        extraBlocks,
        ...data.referenceLabels === undefined ? {} : { referenceLabels: data.referenceLabels },
      };
    }

    /**
     * Edit and rewind actions for one user message.
     *
     * @param props - the message identity and the Session operations.
     * @returns the action bar, and the editor while it is open.
     */
    function MessageActions(props) {
      const { text, seq, sessionId, sessions, workspace, t } = props;
      const [editing, setEditing] = useState(false);
      const [draft, setDraft] = useState(text);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const textareaRef = useRef(null);
      const aliveRef = useRef(true);

      useEffect(() => () => { aliveRef.current = false; }, []);

      useEffect(() => {
        if (!editing || !textareaRef.current) return;
        const el = textareaRef.current;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }, [editing]);

      const openEditor = useCallback(() => {
        setDraft(text);
        setError('');
        setEditing(true);
      }, [text]);

      const closeEditor = useCallback(() => {
        setEditing(false);
        setError('');
      }, []);

      const onRewind = useCallback(async () => {
        if (busy) return;
        if (!window.confirm(t('rewindConfirm'))) return;
        setBusy(true);
        setError('');
        try {
          // Inclusive of this message: the child keeps the message and drops
          // everything the assistant did afterwards.
          const childId = await sessions.fork({ sessionId, atSeq: seq });
          workspace.openSession(childId);
        } catch (cause) {
          if (aliveRef.current) setError(String(cause && cause.message ? cause.message : cause));
        } finally {
          if (aliveRef.current) setBusy(false);
        }
      }, [busy, seq, sessionId, sessions, t, workspace]);

      const onResend = useCallback(async () => {
        const next = draft.trim();
        if (busy || next === '' || next === text) return;
        setBusy(true);
        setError('');
        try {
          // Cut before this message so the child holds the conversation as it
          // stood when the original was sent, then send the edited text.
          const childId = await sessions.fork({ sessionId, atSeq: seq - 1 });
          workspace.openSession(childId);
          const child = sessions.scope(childId);
          const content = [{ type: 'text', text: next }];
          const handle = child.beginSubmission({ content });
          await child.prompt(content, 'queue', undefined, handle.requestId);
        } catch (cause) {
          if (aliveRef.current) setError(String(cause && cause.message ? cause.message : cause));
        } finally {
          if (aliveRef.current) setBusy(false);
        }
      }, [busy, draft, seq, sessionId, sessions, t, text, workspace]);

      const onKeyDown = useCallback((event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          closeEditor();
        } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          void onResend();
        }
      }, [closeEditor, onResend]);

      if (editing) {
        const unchanged = draft.trim() === text || draft.trim() === '';
        return h('div', { className: 'ma-editor' },
          h('style', null, CSS),
          h('textarea', {
            ref: textareaRef,
            className: 'ma-textarea',
            value: draft,
            onChange: (event) => setDraft(event.target.value),
            onKeyDown,
            'aria-label': t('editLabel'),
            spellCheck: false,
          }),
          error ? h('div', { className: 'ma-error', role: 'alert' }, error) : null,
          h('div', { className: 'ma-editor-actions' },
            h('span', { className: 'ma-hint' }, t('editHint')),
            h('button', { type: 'button', className: 'ma-ghost', onClick: closeEditor, disabled: busy }, t('cancel')),
            h('button', {
              type: 'button',
              className: 'ma-primary',
              'aria-disabled': unchanged || busy ? 'true' : undefined,
              onClick: unchanged || busy ? undefined : () => { void onResend(); },
            }, busy ? t('sending') : t('saveAndResend'))));
      }

      return h('div', { className: 'ma-bar' },
        h('style', null, CSS),
        h('button', {
          type: 'button',
          className: 'ma-btn',
          'aria-label': t('edit'),
          title: t('edit'),
          'aria-disabled': busy ? 'true' : undefined,
          onClick: busy ? undefined : openEditor,
        }, ICON_EDIT, h('span', null, t('edit'))),
        h('button', {
          type: 'button',
          className: 'ma-btn',
          'aria-label': t('rewind'),
          title: t('rewindTitle'),
          'aria-disabled': busy ? 'true' : undefined,
          onClick: busy ? undefined : () => { void onRewind(); },
        }, ICON_REWIND, h('span', null, t('rewind'))),
        error ? h('span', { className: 'ma-error', role: 'alert' }, error) : null);
    }

    /**
     * The `user` row: the host's bubble plus this plugin's action bar.
     *
     * @param props - the keyed `conversation.chat.node` props plus the injected
     *   Session operations.
     * @returns the message row.
     */
    function UserRowWithActions(props) {
      const { node, renderFactorySlot, loadImage, t, sessionId, sessions, workspace } = props;
      const data = (node && node.data) || {};
      const text = textOf(data.content);
      const seq = data.seq;
      const prepared = React.useMemo(() => prepareContent(data), [data]);
      const facts = React.useMemo(() => ({
        ...data.referenceLabels === undefined ? {} : { sessionLabels: data.referenceLabels },
        ...data.skillNames === undefined ? {} : { skillNames: data.skillNames },
      }), [data.referenceLabels, data.skillNames]);

      const bubble = renderFactorySlot('conversation.chat.user.content', {
        content: prepared,
        loadImage,
        facts,
        interactive: true,
      });

      const actionable = typeof seq === 'number' && text !== '' && sessionId !== undefined;
      return h('div', { className: 'ma-row', 'data-message-actions': actionable ? '' : undefined },
        bubble,
        actionable
          ? h(MessageActions, { text, seq, sessionId, sessions, workspace, t })
          : null);
    }

    return {
      inject: ['slots', 'sessions', 'uiWorkspace', 'locale'],
      apply(ctx) {
        const sessions = ctx.sessions;
        const workspace = ctx.uiWorkspace;

        // The dictionaries live in the bundle's own locale files; register them
        // here because a slot entry receives no plugin config or locale seat.
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'message-actions: dictionaries');

        ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
          name: 'conversation.chat.node',
          key: 'user',
          locale: NS,
          children: { 'conversation.chat.user.images': { kind: 'single', scope: 'session' } },
          inject: (sessionId) => ({ sessionId, sessions, workspace }),
        }, UserRowWithActions));
      },
    };
  },
});
