# Learning quiz

An interactive self-check card rendered **inside** an assistant answer in the DeepSeek Harness Web GUI.

## What it does

When the model emits a single ` ```quiz ` fenced JSON block, this plugin replaces that fence with a card:

- One title and a set of 5–10 multiple-choice questions.
- A **hint light bulb** per question — click it to reveal a short nudge (the hint never gives the answer away).
- Pick an option and the question **locks immediately**: you see whether you were right or wrong, the correct answer, and the reasoning that leads to it.
- A progress bar and an answered counter.
- **Submit quiz** → an overall summary: score (`x / n`), percentage, a short message, and a per-question ✓/✗ review strip.
- **Retry** clears all answers and hints so you can do the whole set again.

Everything — hints, scoring, feedback and the summary — is computed locally in the browser. The quiz content is prepared up front by the model in one shot; answering never triggers another model request, and the card never talks to a server.

## How to use it

1. Install and enable this bundle (**Plugins** → **Add plugin** → this directory).
2. In a conversation, ask for practise, e.g. *"quiz me on mixed growth rates"* / *"出 10 道题帮我巩固一下"*, or load the `learning-quiz` skill directly (type `/learning-quiz`).
3. The model emits one `quiz` block; the card appears in the answer. While the answer is still streaming, a skeleton is shown so the raw JSON (which contains the answers) is never exposed.

## Data format

The model writes exactly one block:

````
```quiz
{
  "title": "...",
  "questions": [
    {
      "question": "...",
      "options": ["...", "...", "...", "..."],
      "answerIndex": 2,
      "hint": "...",
      "explanation": "..."
    }
  ]
}
```
````

`answerIndex` is zero-based. All strings are in the user's language. Invalid or incomplete data is rejected and the card shows a short error note instead of breaking the conversation.

## Notes and limitations

- This is a **Client-rendered** feature: no Host tool, Remote, projection or session event type is added. The quiz lives entirely in the assistant message, so fork, resume and replay reconstruct it from the log.
- Answer progress is kept in component state only. Refreshing the page or reopening the session resets the card to its original questions; the model is not asked again.
- Disabling the plugin leaves past `quiz` blocks as ordinary (read-only) code blocks — the answers stay visible as text, so do not use this for high-stakes grading.
- The runtime skill that teaches the model this format is registered by the bundle's Host half; it adds no tokens until the skill is loaded.
