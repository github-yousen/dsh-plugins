/**
 * Client half of `one-liner`: render the ```oneline fence as a summary bubble.
 *
 * The Host half asks the model to close every answer with this block. Here we
 * register the fence renderer, so the block shows as a quiet chip pinned at the
 * end of the answer instead of a raw code block.
 *
 * @module @yousen/dsh-one-liner/client
 */
window.__ModuleLoader__.load({
  id: '@yousen/dsh-one-liner',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    /** Strip wrapping punctuation a model may add around the sentence. */
    function clean(raw) {
      return String(raw == null ? '' : raw)
        .replace(/^\s*(?:```)?(?:oneline)?\s*/i, '')
        .replace(/(?:```)?\s*$/, '')
        .replace(/^["'「『]+|["'」』]+$/g, '')
        .trim();
    }

    /** Collapse newlines: the bubble is one sentence by contract. */
    function oneLine(text) {
      return text.replace(/\s*\n+\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
    }

    const CSS = `
.ol-root{display:flex;align-items:flex-start;gap:10px;margin:14px 0 2px;padding:10px 14px;border-radius:14px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);font:inherit;font-size:var(--dsh-content-font-size,14px);box-sizing:border-box}
.ol-root *,.ol-root *::before,.ol-root *::after{box-sizing:border-box}
.ol-mark{flex:none;width:6px;align-self:stretch;border-radius:999px;background:var(--dsw-alias-brand-primary);opacity:.75}
.ol-body{flex:1;min-width:0;line-height:1.6;white-space:normal;overflow-wrap:anywhere}
.ol-root[data-streaming="true"] .ol-body{opacity:.72}
.ol-skel{height:12px;border-radius:6px;background:var(--dsw-alias-bg-layer-2)}
`;

    function Bubble(props) {
      const text = oneLine(clean(props.code));
      const streaming = props.streaming === true;

      if (!text && streaming) {
        return h('div', { className: 'ol-root', 'data-oneline': '', 'data-streaming': 'true' },
          h('style', null, CSS),
          h('span', { className: 'ol-mark', 'aria-hidden': true }),
          h('span', { className: 'ol-skel', style: { width: '62%' } }),
        );
      }
      // An empty block would render as a hollow chip; show nothing instead.
      if (!text) return null;

      return h('div', {
        className: 'ol-root',
        'data-oneline': '',
        'data-streaming': streaming ? 'true' : 'false',
        role: 'note',
        'aria-label': text,
      },
        h('style', null, CSS),
        h('span', { className: 'ol-mark', 'aria-hidden': true }),
        h('span', { className: 'ol-body' }, text),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'oneline',
          id: '@yousen/dsh-one-liner/fence/oneline',
        }, Bubble));
      },
    };
  },
});
