const SKILL = {
  name: 'learning-quiz',
  description: 'Create an interactive multiple-choice knowledge quiz rendered as a card inside the answer.',
  whenToUse: 'Use when the user wants to practise, review, self-test or consolidate knowledge on a topic (e.g. "quiz me", "出几道题", "巩固一下", "测一测"). Produces one ```quiz fenced JSON block; the card handles hints, per-question feedback and the final score locally.',
  source: 'runtime',
  content: `# Learning quiz

Emit exactly ONE fenced code block whose language is \`quiz\`, containing a single JSON object. Do not wrap it in another code fence, do not add prose inside the block, and do not split the quiz across messages. Prepare every question, answer, hint and explanation up front — the card never asks the model again.

## Format

\`\`\`\`quiz
{
  "title": "A+B 模型第二关：混合增长率专项训练",
  "questions": [
    {
      "question": "某地区 2024 年城镇生产总值基期量为 400 亿元，同比增长 8%……整体增长率为多少？",
      "options": ["9.6%", "10.0%", "10.4%", "11.2%"],
      "answerIndex": 2,
      "hint": "整体增长率 = 总增长量 ÷ 总基期量，不是两个增长率的算术平均。",
      "explanation": "城镇增长 400×8%=32 亿元，农村增长 600×12%=72 亿元，合计 104 亿元；除以基期总量 1000 亿元，得 10.4%。"
    }
  ]
}
\`\`\`\`

## Rules

- \`title\`: short, in the user's language.
- \`questions\`: 5–10 items, each with a single unambiguous correct answer.
- \`options\`: 2–6 strings, in the user's language; put them in a natural order, do not always place the correct answer in the same position.
- \`answerIndex\`: zero-based index into \`options\` of the correct answer.
- \`hint\`: a nudge that points at the method without revealing the answer; keep it short. The user sees it only after clicking the light bulb.
- \`explanation\`: the reasoning that leads to the correct answer, shown immediately after the user picks an option. Include the key computation or concept, not just the letter.
- All quiz text must be in the same language as the user's request. Every string must be valid JSON (escape quotes and newlines properly).
- Output ONLY the \`quiz\` block plus a one-sentence invitation before it. Do not list the answers or explanations in prose outside the block.

The card lists every question with a hint bulb, locks each choice with immediate right/wrong feedback plus the explanation (changeable before submitting), and offers a final Submit for the overall score and a Retry button.`,
};

export const inject = ['skills'];

export function apply(ctx) {
  ctx.effect(() => ctx.skills.register(SKILL), 'learning-quiz: skill');
}
