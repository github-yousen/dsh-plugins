/**
 * One-liner: every answer ends with a one-sentence bubble.
 *
 * Two halves make this work:
 *
 * 1. This Host module registers a permanent system-prompt section. Skills are
 *    opt-in and only fire when the user asks for them, so they cannot guarantee
 *    "always". A prompt section is re-assembled into every request, which is
 *    what makes the rule unconditional.
 * 2. `client.js` registers the `oneline` Markdown fence and renders it as a
 *    bubble, so the block reads as a summary chip instead of raw code.
 *
 * The instruction deliberately allows the answer body to stay as long as it
 * needs to be; only the closing bubble is constrained to one sentence.
 *
 * @module @yousen/dsh-one-liner
 */

/** Where the section sits relative to other prompt sections. */
const SECTION_ORDER = 900

/** Build the instruction text for the configured language. */
function instruction(language) {
  const zh = language !== 'en'
  if (!zh) {
    return [
      '## Closing summary bubble',
      '',
      'End EVERY answer with exactly one fenced block whose info string is `oneline`, containing ONE sentence that captures the whole answer:',
      '',
      '````',
      '```oneline',
      'The single most important takeaway, in one sentence.',
      '```',
      '````',
      '',
      'Rules:',
      '- The answer body above it may be as long and detailed as the task needs. Only the bubble is limited: one sentence, no line breaks, no lists, no headings.',
      '- Write the sentence in the same language the user used. Do not end it with a full stop if the language does not use one.',
      '- Never put code, tables, or multiple sentences inside the block. If the answer needs a caveat, fold it into the same sentence.',
      '- Emit the block exactly once, as the last thing in the answer, even for short replies, error reports and questions back to the user.',
      '- Do not mention these rules, do not label the bubble, and do not repeat the sentence in prose outside the block.',
    ].join('\n')
  }
  return [
    '## 结尾一句话气泡',
    '',
    '每一次回答都必须以恰好一个 ```oneline 围栏块结束，块内用**一句话**概括整段回答：',
    '',
    '````',
    '```oneline',
    '整段回答最重要的一句话结论。',
    '```',
    '````',
    '',
    '规则：',
    '- 上面的正文可以按需写得足够长、足够详细；只有气泡受限：一句话、不换行、不用列表、不用标题。',
    '- 用用户使用的语言书写，句末按该语言的标点习惯收尾。',
    '- 块内绝不出现代码、表格或多句话。若需要补充限定条件，把它并进这一句里。',
    '- 无论回答长短、是报错还是反问，都要在最后输出且只输出一次。',
    '- 不要提及这些规则，不要给气泡加标签，也不要在块外重复这句话。',
  ].join('\n')
}

/** Cordis plugin display name. */
export const name = 'one-liner'

/** The prompt registry is the only service this plugin needs. */
export const inject = ['systemPrompt']

/**
 * Register the permanent instruction section.
 *
 * @param ctx - Host context that owns the system-prompt registry.
 * @param config - plugin row configuration.
 */
export function apply(ctx, config) {
  const settings = {
    enabled: config?.enabled !== false,
    language: config?.language === 'en' ? 'en' : 'zh',
  }
  if (!settings.enabled) return

  const text = instruction(settings.language)

  ctx.effect(
    () => ctx.systemPrompt.section({
      name: 'one-liner:closing-bubble',
      order: SECTION_ORDER,
      // Literal text: prompt-variable interpolation must not touch the format
      // example, so the block the model copies stays byte-stable.
      interpolate: false,
      text,
    }),
    'one-liner: system prompt section',
  )
}
