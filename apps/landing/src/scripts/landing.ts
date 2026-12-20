// The landing page's working samples. Every word is already in the page; this only shows,
// hides and marks it. Without scripts the samples stay at rest, and landing.css hides the
// buttons that would start them until `scripted` is set below.

const still = matchMedia('(prefers-reduced-motion: reduce)');

const each = <T extends Element>(root: ParentNode, selector: string) => [
  ...root.querySelectorAll<T>(selector)
];

const fill = (template: string, values: Record<string, number>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

/** Marks headings and groups as seen when they scroll in, which their styles animate. */
function reveal() {
  const targets = each<HTMLElement>(document, '[data-reveal], [data-seen]');

  if (still.matches || !('IntersectionObserver' in window)) return;

  document.documentElement.classList.add('reveals');

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;

        entry.target.classList.add('is-seen');
        observer.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px' }
  );

  for (const target of targets) observer.observe(target);
}

function quiz(demo: HTMLElement) {
  const panels = each<HTMLElement>(demo, '[data-panel]');
  const questions = each<HTMLElement>(demo, '[data-question]');
  const main = demo.querySelector<HTMLElement>('.demo-main');
  const live = demo.querySelector<HTMLElement>('[data-live]');
  const status = demo.querySelector<HTMLElement>('[data-status]');
  const activity = demo.querySelector<HTMLElement>('[data-activity]');
  const progress = demo.querySelector<HTMLElement>('[data-progress]');
  const progressLabel = demo.querySelector<HTMLElement>('[data-progress-label]');
  const scoreLabel = demo.querySelector<HTMLElement>('[data-score-label]');
  const total = questions.length;

  let current = 0;
  let score = 0;
  let timers: number[] = [];

  const show = (name: string) => {
    for (const panel of panels) panel.hidden = panel.dataset.panel !== name;

    if (status) status.textContent = status.dataset[name === 'done' ? 'quiz' : name] ?? '';

    // An answered question is taller than an open one; the box only shrinks back at rest.
    if (main && name === 'idle') main.style.minHeight = '';
  };

  /** Says what just happened to screen readers and moves keyboard focus to what appeared. */
  const announce = (text: string, target: HTMLElement | null | undefined) => {
    if (live) live.textContent = text;

    target?.focus({ preventScroll: true });
  };

  const paint = (answered: boolean) => {
    for (const [index, question] of questions.entries()) question.hidden = index !== current;

    if (progress) progress.style.width = `${((current + (answered ? 1 : 0)) / total) * 100}%`;

    if (progressLabel)
      progressLabel.textContent = fill(progressLabel.dataset.template ?? '', {
        current: current + 1,
        total
      });
  };

  /** Shows the current question and puts focus on its text. */
  const ask = () => {
    paint(false);
    announce(
      progressLabel?.textContent ?? '',
      questions[current]?.querySelector<HTMLElement>('[data-focus]')
    );
  };

  const clear = (question: HTMLElement) => {
    for (const option of each<HTMLButtonElement>(question, '[data-option]')) {
      option.disabled = false;
      option.classList.remove('is-correct', 'is-wrong');
      option.removeAttribute('aria-pressed');

      const mark = option.querySelector<HTMLElement>('.option-mark');

      if (mark) mark.textContent = '';
    }

    for (const part of each<HTMLElement>(question, '[data-feedback], [data-next-row]'))
      part.hidden = true;
  };

  const begin = () => {
    current = 0;
    score = 0;
    questions.forEach(clear);
    show('quiz');
    ask();
  };

  const generate = () => {
    for (const timer of timers) clearTimeout(timer);

    if (activity) activity.textContent = activity.dataset.reading ?? '';

    show('working');
    announce(activity?.textContent ?? '', activity?.closest<HTMLElement>('[data-focus]'));
    timers = [
      window.setTimeout(() => {
        if (activity) activity.textContent = activity.dataset.generating ?? '';
      }, 1100),
      window.setTimeout(begin, 2300)
    ];
  };

  /** Locks the question, marks the right option and the visitor's own, and shows why. */
  const answer = (question: HTMLElement, picked: HTMLButtonElement) => {
    const right = picked.hasAttribute('data-correct');

    if (right) score += 1;

    for (const option of each<HTMLButtonElement>(question, '[data-option]'))
      grade(option, option === picked);

    const verdict = question.querySelector<HTMLElement>('[data-verdict]');

    if (verdict) {
      verdict.textContent = (right ? verdict.dataset.correctText : verdict.dataset.wrongText) ?? '';
      verdict.classList.toggle('is-wrong', !right);
    }

    for (const part of each<HTMLElement>(question, '[data-feedback], [data-next-row]'))
      part.hidden = false;

    paint(true);

    if (main) main.style.minHeight = `${main.offsetHeight}px`;

    // The picked option is disabled now, so focus moves on to the next step.
    announce(
      each<HTMLElement>(question, '[data-feedback] p')
        .map((line) => line.textContent?.trim())
        .join(' '),
      question.querySelector<HTMLElement>('[data-next]')
    );
  };

  const next = () => {
    if (current < total - 1) {
      current += 1;
      ask();

      return;
    }

    if (scoreLabel) scoreLabel.textContent = fill(demo.dataset.score ?? '', { score, total });

    show('done');
    announce(scoreLabel?.textContent ?? '', scoreLabel);
  };

  const on = (selector: string, run: (button: HTMLButtonElement) => void) => {
    for (const button of each<HTMLButtonElement>(demo, selector))
      button.addEventListener('click', () => run(button));
  };

  on('[data-generate]', generate);
  on('[data-retry]', begin);
  on('[data-reset]', () => {
    show('idle');
    announce('', demo.querySelector<HTMLElement>('[data-generate]'));
  });
  on('[data-next]', next);
  on('[data-option]', (option) => {
    const question = questions[current];

    if (question) answer(question, option);
  });
}

/** One option after an answer: disabled, with its mark if it is the right one or the one picked. */
function grade(option: HTMLButtonElement, picked: boolean) {
  const correct = option.hasAttribute('data-correct');
  const mark = option.querySelector<HTMLElement>('.option-mark');

  option.disabled = true;
  option.classList.toggle('is-correct', correct);
  option.classList.toggle('is-wrong', picked && !correct);

  if (picked) option.setAttribute('aria-pressed', 'true');

  if (!mark) return;

  if (correct) mark.textContent = mark.dataset.correctMark ?? '';
  else if (picked) mark.textContent = mark.dataset.pickedMark ?? '';
}

function note(sample: HTMLElement) {
  const toggle = sample.querySelector<HTMLButtonElement>('[data-note-toggle]');

  toggle?.addEventListener('click', () => {
    const on = !sample.querySelector('.mark-toggle.is-on');

    for (const label of each<HTMLElement>(toggle, '[data-when]'))
      label.hidden = (label.dataset.when === 'on') !== on;

    for (const mark of each(sample, '.mark-toggle')) mark.classList.toggle('is-on', on);
  });
}

function flashcard(card: HTMLButtonElement) {
  card.addEventListener('click', () => {
    for (const face of each<HTMLElement>(card, '[data-face]')) face.hidden = !face.hidden;
  });
}

function miniQuiz(sample: HTMLElement) {
  const text = sample.querySelector<HTMLElement>('[data-note-text]');
  const options = each<HTMLButtonElement>(sample, '[data-option]');

  for (const option of options)
    option.addEventListener('click', () => {
      const right = option.hasAttribute('data-correct');

      for (const other of options) {
        other.setAttribute('aria-pressed', String(other === option));
        other.classList.remove('is-correct', 'is-wrong');
      }

      option.classList.add(right ? 'is-correct' : 'is-wrong');

      if (text) {
        text.textContent = (right ? text.dataset.correctText : text.dataset.wrongText) ?? '';
        text.classList.toggle('is-wrong', !right);
      }
    });
}

function assistant(sample: HTMLElement) {
  const answer = sample.querySelector<HTMLElement>('[data-answer]');
  const caret = sample.querySelector<HTMLElement>('[data-caret]');
  const cite = sample.querySelector<HTMLButtonElement>('[data-cite]');
  const passage = sample.querySelector<HTMLElement>('[data-passage]');
  const ask = sample.querySelector<HTMLButtonElement>('[data-ask]');

  if (!answer || !cite || !passage) return;

  const words = (answer.textContent ?? '').split(' ');

  let typing = 0;

  cite.addEventListener('click', () => {
    const on = cite.getAttribute('aria-pressed') !== 'true';

    cite.setAttribute('aria-pressed', String(on));
    passage.classList.toggle('is-on', on);
  });

  ask?.addEventListener('click', () => {
    if (still.matches) return;

    clearInterval(typing);

    let shown = 0;

    answer.textContent = '';
    cite.hidden = true;
    passage.classList.remove('is-on');

    if (caret) caret.hidden = false;

    typing = window.setInterval(() => {
      shown += 1;
      answer.textContent = words.slice(0, shown).join(' ');

      if (shown < words.length) return;

      clearInterval(typing);
      cite.hidden = false;
      cite.setAttribute('aria-pressed', 'true');
      passage.classList.add('is-on');

      if (caret) caret.hidden = true;
    }, 70);
  });
}

/** Brings a card into view when the keyboard reaches a control in a swipeable row. */
function follow(row: HTMLElement) {
  row.addEventListener('focusin', (event) => {
    if (!(event.target instanceof Element)) return;

    event.target.closest('.card, .step')?.scrollIntoView({ inline: 'start', block: 'nearest' });
  });
}

document.documentElement.classList.add('scripted');
reveal();
each<HTMLElement>(document, '.snap').forEach(follow);
each<HTMLElement>(document, '[data-demo]').forEach(quiz);
each<HTMLElement>(document, '[data-note]').forEach(note);
each<HTMLButtonElement>(document, '[data-flashcard]').forEach(flashcard);
each<HTMLElement>(document, '[data-mini-quiz]').forEach(miniQuiz);
each<HTMLElement>(document, '[data-assistant]').forEach(assistant);
