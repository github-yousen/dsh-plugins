window.__ModuleLoader__.load({
  id: '@yousen/dsh-learning-quiz',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const en = {
      hint: 'Show hint', hintLabel: 'Hint', correct: 'Correct', wrong: 'Not quite',
      correctAnswer: 'Correct answer', yourAnswer: 'Your choice', answerIs: 'Correct answer:',
      change: 'Change', submit: 'Submit quiz', retry: 'Retry', restart: 'Start over', answered: 'answered',
      incomplete: 'Answer every question before submitting.',
      scoreLabel: 'Correct', perfect: 'Perfect score — you have this down.',
      great: 'Great work, nearly there.', pass: 'Good start. Review the explanations below.',
      keepGoing: 'Keep going — re-read the explanations and try again.',
      loading: 'Preparing your quiz…', errorTitle: 'This quiz could not be displayed.',
      errorBody: 'The quiz data is incomplete or invalid, so the card was skipped.',
      question: 'Question', reviewCorrect: 'correct', reviewWrong: 'incorrect',
    };

    const zh = {
      hint: '查看提示', hintLabel: '提示', correct: '回答正确', wrong: '答错了',
      correctAnswer: '正确答案', yourAnswer: '你的选择', answerIs: '正确答案：',
      change: '重选', submit: '整体提交', retry: '重试', restart: '重新作答', answered: '已作答',
      incomplete: '请完成所有题目后再提交。',
      scoreLabel: '答对', perfect: '全对，掌握得很扎实！',
      great: '很不错，离满分只差一点。', pass: '基础不错，看看下面的解析巩固一下。',
      keepGoing: '再接再厉，读一遍解析然后重试一遍吧。',
      loading: '测验生成中…', errorTitle: '测验无法显示',
      errorBody: '测验数据不完整或格式有误，已跳过卡片。',
      question: '第', reviewCorrect: '题正确', reviewWrong: '题错误',
    };

    function makeT(...candidates) {
      return (key) => {
        for (const t of candidates) {
          if (typeof t !== 'function') continue;
          try {
            const value = t(key);
            if (typeof value === 'string' && value.length > 0 && value !== key) return value;
          } catch { }
        }
        let lang = 'en';
        try {
          const raw = (typeof document !== 'undefined' && document.documentElement.lang)
            || (typeof navigator !== 'undefined' && navigator.language) || 'en';
          if (/^zh/i.test(raw)) lang = 'zh';
        } catch { }
        const dict = lang === 'zh' ? zh : en;
        return dict[key] !== undefined ? dict[key] : key;
      };
    }

    const CSS = `
.lq-root{--lq-r:12px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:var(--lq-r);padding:16px;margin:12px 0;font:inherit;font-size:var(--dsh-content-font-size,14px);box-sizing:border-box}
.lq-root *,.lq-root *::before,.lq-root *::after{box-sizing:border-box}
.lq-root :focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;border-radius:4px}
.lq-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.lq-title{font-size:1.07em;font-weight:600;margin:0;flex:1 1 180px;line-height:1.5}
.lq-progress{font-size:.86em;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.lq-bar{height:4px;background:var(--dsw-alias-bg-layer-2);border-radius:999px;overflow:hidden;margin:12px 0 14px}
.lq-bar>i{display:block;height:100%;background:var(--dsw-alias-brand-primary);border-radius:999px;transition:width .2s ease}
.lq-list{display:flex;flex-direction:column;gap:12px}
.lq-q{background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:12px;outline:none}
.lq-q[data-state="correct"]{border-color:var(--dsw-alias-state-success-primary)}
.lq-q[data-state="wrong"]{border-color:var(--dsw-alias-state-error-primary)}
.lq-q--pending:focus{outline:2px solid var(--dsw-alias-state-warn-primary);outline-offset:2px}
.lq-qhead{display:flex;align-items:flex-start;gap:8px}
.lq-num{flex:none;width:22px;height:22px;border-radius:6px;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l1);display:inline-flex;align-items:center;justify-content:center;font-size:.86em;font-weight:600;color:var(--dsw-alias-label-secondary)}
.lq-qtext{font-size:1em;line-height:1.6;font-weight:500;margin:1px 0 0;flex:1;white-space:pre-wrap;overflow-wrap:anywhere}
.lq-bulb{flex:none;width:28px;height:28px;padding:0;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-state-warn-primary);display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
.lq-bulb:hover{border-color:var(--dsw-alias-border-l2)}
.lq-bulb[aria-expanded="true"]{background:var(--dsw-alias-bg-overlay);border-color:var(--dsw-alias-state-warn-primary)}
.lq-hint,.lq-options,.lq-feedback{margin-left:30px}
.lq-hint{margin-top:10px;padding:8px 10px;border-left:2px solid var(--dsw-alias-state-warn-primary);background:var(--dsw-alias-bg-layer-1);border-radius:0 6px 6px 0;font-size:.93em;line-height:1.65;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere}
.lq-hint-label{font-weight:600;color:var(--dsw-alias-state-warn-primary);margin-right:6px}
.lq-options{display:flex;flex-direction:column;gap:6px;margin-top:10px}
.lq-opt{display:flex;align-items:flex-start;gap:8px;width:100%;text-align:left;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:.93em;line-height:1.55;cursor:pointer}
.lq-opt:hover:not([aria-disabled="true"]){border-color:var(--dsw-alias-brand-primary)}
.lq-opt[aria-disabled="true"]{cursor:default}
.lq-opt--answer{border-color:var(--dsw-alias-state-success-primary)}
.lq-opt--chosen:not(.lq-opt--answer){border-color:var(--dsw-alias-state-error-primary)}
.lq-optmark{flex:none;font-weight:600;color:var(--dsw-alias-label-secondary)}
.lq-opttext{flex:1;white-space:pre-wrap;overflow-wrap:anywhere}
.lq-tag{flex:none;font-size:.78em;padding:1px 6px;border-radius:999px;border:1px solid var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary);white-space:nowrap}
.lq-tag--wrong{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.lq-feedback{display:flex;gap:10px;align-items:flex-start;margin-top:10px;padding:10px;border-radius:8px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1)}
.lq-fb-badge{flex:none;font-size:.86em;font-weight:600;padding:2px 8px;border-radius:6px;border:1px solid currentColor}
.lq-ok{color:var(--dsw-alias-state-success-primary)}
.lq-no{color:var(--dsw-alias-state-error-primary)}
.lq-fb-body{font-size:.93em;line-height:1.65;min-width:0;flex:1}
.lq-fb-answer{font-weight:600;overflow-wrap:anywhere}
.lq-fb-expl{margin:4px 0 0;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere}
.lq-change{align-self:flex-start;flex:none;font:inherit;font-size:.8em;padding:2px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);cursor:pointer}
.lq-change:hover{border-color:var(--dsw-alias-brand-primary)}
.lq-foot{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1)}
.lq-foot-note{flex:1;font-size:.86em;color:var(--dsw-alias-label-secondary);min-height:1em}
.lq-foot-note[data-alert="true"]{color:var(--dsw-alias-state-warn-primary)}
.lq-btn{font:inherit;font-size:.93em;padding:7px 14px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);cursor:pointer}
.lq-btn:hover:not(:disabled){border-color:var(--dsw-alias-brand-primary)}
.lq-btn:disabled{opacity:.45;cursor:default}
.lq-btn--primary{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);font-weight:600}
.lq-btn--ghost{border-color:transparent;color:var(--dsw-alias-label-secondary)}
.lq-summary{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:12px;border-radius:10px;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l2);margin-bottom:14px}
.lq-score{display:flex;align-items:baseline;gap:6px}
.lq-score strong{font-size:1.57em}
.lq-score span{font-size:.86em;color:var(--dsw-alias-label-secondary)}
.lq-pct{font-size:1.28em;font-weight:600;color:var(--dsw-alias-brand-primary)}
.lq-msg{font-size:.93em;color:var(--dsw-alias-label-secondary);flex:1 1 160px}
.lq-review{display:flex;gap:6px;flex-wrap:wrap;width:100%}
.lq-rev{width:26px;height:26px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1);display:inline-flex;align-items:center;justify-content:center;font-size:.86em;color:var(--dsw-alias-label-secondary)}
.lq-rev--ok{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}
.lq-rev--no{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.lq-skel-line{height:10px;border-radius:5px;background:var(--dsw-alias-bg-layer-2);margin:10px 0}
.lq-loading{font-size:.93em;color:var(--dsw-alias-label-secondary)}
.lq-error{padding:10px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:8px;color:var(--dsw-alias-state-error-primary);font-size:.93em;line-height:1.6}
.lq-error strong{display:block;margin-bottom:2px}
`;

    function BulbIcon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round',
        strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M9 18h6' }),
        h('path', { d: 'M10 21h4' }),
        h('path', { d: 'M12 3a6 6 0 0 0-3.6 10.8c.6.45.95 1.1 1 1.8l.1.4h5l.1-.4c.05-.7.4-1.35 1-1.8A6 6 0 0 0 12 3Z' }),
      );
    }

    function letter(i) {
      return String.fromCharCode(65 + i);
    }

    function parseQuiz(raw) {
      let data;
      try { data = JSON.parse(String(raw == null ? '' : raw).trim()); }
      catch { return { ok: false }; }
      if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false };
      if (typeof data.title !== 'string' || !data.title.trim()) return { ok: false };
      if (!Array.isArray(data.questions) || data.questions.length === 0 || data.questions.length > 50) return { ok: false };
      const questions = [];
      for (const q of data.questions) {
        if (!q || typeof q !== 'object') return { ok: false };
        if (typeof q.question !== 'string' || !q.question.trim()) return { ok: false };
        if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6) return { ok: false };
        if (!q.options.every(o => typeof o === 'string' && o.trim())) return { ok: false };
        if (!Number.isInteger(q.answerIndex) || q.answerIndex < 0 || q.answerIndex >= q.options.length) return { ok: false };
        if (typeof q.hint !== 'string' || !q.hint.trim()) return { ok: false };
        if (typeof q.explanation !== 'string' || !q.explanation.trim()) return { ok: false };
        questions.push({
          question: q.question, options: q.options, answerIndex: q.answerIndex,
          hint: q.hint, explanation: q.explanation,
        });
      }
      return { ok: true, quiz: { title: data.title.trim(), questions } };
    }

    function Question({ q, index, answer, hintOpen, onChoose, onToggleHint, onChange, locked, pending, hintId, t }) {
      const answered = answer !== null;
      const isCorrect = answered && answer === q.answerIndex;
      const disabled = answered || locked;
      const optionRows = q.options.map((opt, oi) => {
        const chosen = answer === oi;
        const isAnswer = oi === q.answerIndex;
        let cls = 'lq-opt';
        if (answered && isAnswer) cls += ' lq-opt--answer';
        if (chosen) cls += ' lq-opt--chosen';
        return h('button', {
          key: oi, type: 'button', className: cls, 'aria-disabled': disabled,
          'aria-pressed': chosen,
          onClick: () => { if (!disabled) onChoose(oi); },
        },
          h('span', { className: 'lq-optmark' }, letter(oi)),
          h('span', { className: 'lq-opttext' }, opt),
          answered && isAnswer ? h('span', { className: 'lq-tag' }, t('correctAnswer')) : null,
          chosen && !isAnswer ? h('span', { className: 'lq-tag lq-tag--wrong' }, t('yourAnswer')) : null,
        );
      });
      return h('section', {
        className: 'lq-q' + (answered ? '' : ' lq-q--pending'),
        'data-state': answered ? (isCorrect ? 'correct' : 'wrong') : 'idle',
        'data-q-index': index, tabIndex: -1,
      },
        h('div', { className: 'lq-qhead' },
          h('span', { className: 'lq-num' }, String(index + 1)),
          h('h4', { className: 'lq-qtext' }, q.question),
          h('button', {
            type: 'button', className: 'lq-bulb', title: t('hint'), 'aria-label': t('hint'),
            'aria-expanded': hintOpen, 'aria-controls': hintId, onClick: onToggleHint,
          }, h(BulbIcon)),
        ),
        h('div', { id: hintId, className: 'lq-hint', hidden: !hintOpen },
          h('span', { className: 'lq-hint-label' }, t('hintLabel') + ' · '), q.hint),
        h('div', { className: 'lq-options' }, optionRows),
        answered ? h('div', { className: 'lq-feedback' },
          h('span', { className: 'lq-fb-badge ' + (isCorrect ? 'lq-ok' : 'lq-no') },
            isCorrect ? t('correct') : t('wrong')),
          h('div', { className: 'lq-fb-body' },
            h('div', { className: 'lq-fb-answer' },
              t('answerIs') + ' ' + letter(q.answerIndex) + '. ' + q.options[q.answerIndex]),
            h('p', { className: 'lq-fb-expl' }, q.explanation),
          ),
          !locked ? h('button', { type: 'button', className: 'lq-change', onClick: onChange }, t('change')) : null,
        ) : null,
      );
    }

    function Summary({ quiz, answers, t }) {
      const total = quiz.questions.length;
      const correct = answers.reduce((acc, a, i) => acc + (a === quiz.questions[i].answerIndex ? 1 : 0), 0);
      const pct = Math.round((correct / total) * 100);
      const msg = pct === 100 ? t('perfect') : pct >= 80 ? t('great') : pct >= 60 ? t('pass') : t('keepGoing');
      const review = quiz.questions.map((q, i) => {
        const ok = answers[i] === q.answerIndex;
        return h('span', {
          key: i, className: 'lq-rev ' + (ok ? 'lq-rev--ok' : 'lq-rev--no'),
          'aria-label': t('question') + (i + 1) + (ok ? t('reviewCorrect') : t('reviewWrong')),
          title: t('question') + (i + 1) + (ok ? t('reviewCorrect') : t('reviewWrong')),
        }, ok ? '✓' : '✗');
      });
      return h('div', { className: 'lq-summary', role: 'status' },
        h('div', { className: 'lq-score' },
          h('strong', null, correct + ' / ' + total), h('span', null, t('scoreLabel'))),
        h('div', { className: 'lq-pct' }, pct + '%'),
        h('div', { className: 'lq-msg' }, msg),
        h('div', { className: 'lq-review' }, review),
      );
    }

    function Quiz({ quiz, t }) {
      const n = quiz.questions.length;
      const uid = React.useId();
      const rootRef = React.useRef(null);
      const [answers, setAnswers] = React.useState(() => Array(n).fill(null));
      const [hints, setHints] = React.useState(() => Array(n).fill(false));
      const [submitted, setSubmitted] = React.useState(false);
      const [note, setNote] = React.useState('');
      const [alert, setAlert] = React.useState(false);
      const answered = answers.reduce((acc, a) => acc + (a === null ? 0 : 1), 0);

      const choose = (i, oi) => {
        if (submitted) return;
        setAnswers(prev => {
          if (prev[i] !== null) return prev;
          const next = prev.slice(); next[i] = oi; return next;
        });
        setNote(''); setAlert(false);
      };
      const change = (i) => {
        if (submitted) return;
        setAnswers(prev => { const next = prev.slice(); next[i] = null; return next; });
        setNote(''); setAlert(false);
      };
      const toggleHint = (i) => setHints(prev => {
        const next = prev.slice(); next[i] = !next[i]; return next;
      });
      const restart = () => {
        setAnswers(Array(n).fill(null)); setHints(Array(n).fill(false));
        setSubmitted(false); setNote(''); setAlert(false);
      };
      const submit = () => {
        const first = answers.findIndex(a => a === null);
        if (first !== -1) {
          setNote(t('incomplete')); setAlert(true);
          const el = rootRef.current && rootRef.current.querySelector('[data-q-index="' + first + '"]');
          if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center', behavior: 'smooth' });
          if (el && typeof el.focus === 'function') el.focus({ preventScroll: true });
          return;
        }
        setNote(''); setAlert(false); setSubmitted(true);
        if (rootRef.current && typeof rootRef.current.scrollIntoView === 'function') {
          rootRef.current.scrollIntoView({ block: 'start', behavior: 'smooth' });
        }
      };

      const rows = quiz.questions.map((q, i) => h(Question, {
        key: i, q, index: i, answer: answers[i], hintOpen: hints[i],
        onChoose: (oi) => choose(i, oi), onToggleHint: () => toggleHint(i),
        onChange: () => change(i), locked: submitted, pending: answers[i] === null,
        hintId: uid + '-hint-' + i, t,
      }));

      return h('div', { className: 'lq-root', 'data-learning-quiz': '', ref: rootRef },
        h('style', null, CSS),
        h('div', { className: 'lq-head' },
          h('h3', { className: 'lq-title' }, quiz.title),
          h('span', { className: 'lq-progress' }, answered + ' / ' + n + ' ' + t('answered')),
        ),
        h('div', { className: 'lq-bar' }, h('i', { style: { width: Math.round((answered / n) * 100) + '%' } })),
        submitted ? h(Summary, { quiz, answers, t }) : null,
        h('div', { className: 'lq-list' }, rows),
        h('div', { className: 'lq-foot' },
          h('span', {
            id: uid + '-note', className: 'lq-foot-note', 'data-alert': alert,
            role: 'status', 'aria-live': 'polite',
          }, note || (!submitted && answered < n ? t('incomplete') : '')),
          !submitted && answered > 0 ? h('button', {
            type: 'button', className: 'lq-btn lq-btn--ghost', onClick: restart,
          }, t('restart')) : null,
          submitted
            ? h('button', { type: 'button', className: 'lq-btn lq-btn--primary', onClick: restart }, t('retry'))
            : h('button', {
              type: 'button', className: 'lq-btn lq-btn--primary',
              'aria-describedby': uid + '-note', onClick: submit,
            }, t('submit')),
        ),
      );
    }

    function Skeleton({ t }) {
      return h('div', { className: 'lq-root' },
        h('style', null, CSS),
        h('div', { className: 'lq-loading' }, t('loading')),
        h('div', { className: 'lq-skel-line', style: { width: '45%' } }),
        h('div', { className: 'lq-skel-line', style: { width: '88%' } }),
        h('div', { className: 'lq-skel-line', style: { width: '70%' } }),
      );
    }

    function ErrorNote({ t }) {
      return h('div', { className: 'lq-root' },
        h('style', null, CSS),
        h('div', { className: 'lq-error' },
          h('strong', null, t('errorTitle')), t('errorBody')),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const locale = ctx.locale || ctx.get('locale');
        let bound;
        try { if (locale && typeof locale.bind === 'function') bound = locale.bind('learningQuiz'); }
        catch { bound = undefined; }

        function QuizFenceLayer(props) {
          const t = makeT(props.t, bound);
          if (props.streaming) return h(Skeleton, { t });
          const parsed = parseQuiz(props.code);
          if (!parsed.ok) return h(ErrorNote, { t });
          return h(Quiz, { quiz: parsed.quiz, t });
        }

        if (locale && typeof locale.register === 'function') {
          try {
            ctx.effect(() => locale.register('learningQuiz', { en, zh }), 'learning-quiz: dictionaries');
          } catch { }
        }

        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence', key: 'quiz',
          id: '@yousen/dsh-learning-quiz/fence/quiz', locale: 'learningQuiz',
        }, QuizFenceLayer));
      },
    };
  },
});
