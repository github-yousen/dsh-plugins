/**
 * Message actions: Edit and Rewind above every message you sent.
 *
 * ## Where the buttons live, and why
 *
 * `conversation.chat.user.before` is the slot the host renders directly above a
 * user bubble. Registering into it adds a decoration without replacing anything,
 * so the bubble, the attachments, the reference summary and the host's own
 * copy/branch/clock action row all keep rendering exactly as the host renders
 * them.
 *
 * An earlier version replaced the `user` renderer on `conversation.chat.node`
 * instead, which lost the host's action row: `UserStyleBubble` composes the
 * `user.before` chain, the content Factory and its own `actions` callback, and the
 * last one cannot be reached from outside.
 *
 * ## How a message is addressed
 *
 * The slot's owner props are `{ source, kind }`, and `source` for a human message
 * is `{ kind: 'user', rpcId }`. The `rpcId` is the prompt RPC identity that the
 * durable `user/message` event echoes, so it identifies exactly one event. This
 * module reads the Session's event window, indexes those events by `rpcId`, and
 * resolves the rendered row's `rpcId` to its event `seq` and text — no render
 * order assumption, no text matching.
 *
 * A row whose `rpcId` is absent (an imported or hand-seeded message) renders no
 * actions rather than guessing.
 *
 * ## Why a rewind is a fork
 *
 * The Session log is append-only and the Session Controller has no truncate
 * command; `updateQueue`'s `edit`/`remove` apply only to input that has not been
 * admitted yet. A rewind is therefore `sessions.fork({ sessionId, atSeq })`
 * followed by opening the child, so the original conversation stays intact.
 *
 * @module @yousen/dsh-message-actions/client
 */

window.__ModuleLoader__.load({
  id: '@yousen/dsh-message-actions',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useMemo, useRef, useState } = React;

    // Dictionaries are inlined because the browser module loader resolves
    // `require('react')` from its module table but not relative paths.
    const en = {
      edit: 'Edit',
      editLabel: 'Edit this message',
      editHint: 'Ctrl+Enter to resend, Esc to cancel',
      rewind: 'Rewind',
      rewindTitle: 'Roll the conversation back to this message',
      rewindConfirm: 'Roll the conversation back to this message? Everything after it is left out of a new session; the original stays intact.',
      saveAndResend: 'Save and resend',
      sending: 'Sending…',
      cancel: 'Cancel',
    };

    const zh = {
      edit: '编辑',
      editLabel: '编辑这条消息',
      editHint: 'Ctrl+Enter 重新发送，Esc 取消',
      rewind: '回退',
      rewindTitle: '把对话回退到这条消息',
      rewindConfirm: '把对话回退到这条消息？其后的全部内容都不会带入新会话；原会话保持完整。',
      saveAndResend: '保存并重发',
      sending: '发送中…',
      cancel: '取消',
    };

    /** Locale namespace declared by the bundle's `locale/*.json`. */
    const NS = 'messageActions';

    const CSS = `
.ma-bar{display:inline-flex;align-items:center;gap:2px;margin:0 0 4px;opacity:.5;transition:opacity .12s ease}
.ma-bar:hover,.ma-bar:focus-within{opacity:1}
.ma-btn{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 7px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1;cursor:pointer}
.ma-btn:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.ma-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.ma-btn[aria-disabled="true"]{opacity:.45;cursor:default;pointer-events:none}
.ma-btn svg{width:13px;height:13px;flex:none}
.ma-editor{display:flex;flex-direction:column;gap:6px;width:100%;margin:0 0 6px;padding:8px;border-radius:10px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-overlay);box-sizing:border-box}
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

    /**
     * Index the human messages in one event window by their prompt `rpcId`.
     *
     * @param entries - the Session event window entries.
     * @returns rpcId to `{ text, seq }`, for messages that carry both.
     */
    function indexByRpcId(entries) {
      const byRpcId = new Map();
      if (!Array.isArray(entries)) return byRpcId;
      for (const entry of entries) {
        const event = entry && (entry.event || entry);
        if (!event || event.type !== 'user/message') continue;
        const data = event.data;
        const source = data && data.source;
        if (!source || source.kind !== 'user' || typeof source.rpcId !== 'string') continue;
        if (typeof event.seq !== 'number') continue;
        const text = textOf(data.content);
        if (text === '') continue;
        byRpcId.set(source.rpcId, { text, seq: event.seq });
      }
      return byRpcId;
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
          // Inclusive of this message: the child keeps it and drops everything
          // the assistant did afterwards.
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
     * The decoration above one user bubble.
     *
     * @param props - the slot owner props plus the injected Session data.
     * @returns the action bar, or nothing when the message cannot be addressed.
     */
    function UserBeforeActions(props) {
      const { source, kind, sessionId, sessions, workspace, byRpcId, t } = props;
      const message = useMemo(() => {
        if (kind !== 'user' || sessionId === undefined) return null;
        const rpcId = source && typeof source.rpcId === 'string' ? source.rpcId : undefined;
        return rpcId === undefined ? null : byRpcId.get(rpcId) ?? null;
      }, [kind, sessionId, source, byRpcId]);

      if (message === null) return null;

      return h(MessageActions, {
        text: message.text,
        seq: message.seq,
        sessionId,
        sessions,
        workspace,
        t,
      });
    }

    return {
      inject: ['slots', 'sessions', 'uiWorkspace', 'locale'],
      apply(ctx) {
        const sessions = ctx.sessions;
        const workspace = ctx.uiWorkspace;

        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'message-actions: dictionaries');

        ctx.slots.inject('conversation.chat.user.before', () => ctx.slots.register({
          name: 'conversation.chat.user.before',
          locale: NS,
          inject: (sessionId) => {
            // `eventSource` is the contiguous event window reserved for
            // Conversation assembly; `session` is the outward face and exposes
            // no event list of its own.
            const entries = sessions.binding(sessionId)?.eventSource?.getSnapshot?.()?.entries ?? [];
            return { sessionId, sessions, workspace, byRpcId: indexByRpcId(entries) };
          },
        }, UserBeforeActions));
      },
    };
  },
});
