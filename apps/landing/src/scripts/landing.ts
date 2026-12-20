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

    const sources = sample.querySelector<HTMLElement>('[data-note-sources]');

    if (sources) sources.hidden = !on;
  });
}

function flashcard(card: HTMLButtonElement) {
  const source = card.closest('.card')?.querySelector<HTMLElement>('.deck-source');

  card.addEventListener('click', () => {
    for (const face of each<HTMLElement>(card, '[data-face]')) face.hidden = !face.hidden;

    if (source)
      source.hidden = card.querySelector<HTMLElement>('[data-face="back"]')?.hidden ?? true;
  });
}

function miniQuiz(sample: HTMLElement) {
  const text = sample.querySelector<HTMLElement>('[data-note-text]');
  const options = each<HTMLButtonElement>(sample, '[data-option]');
  const source = sample.querySelector<HTMLElement>('.source-link');

  for (const option of options)
    option.addEventListener('click', () => {
      const right = option.hasAttribute('data-correct');

      if (source) source.hidden = false;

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

type Block = { kind: 'heading' | 'subheading' | 'paragraph'; text: string; page: number };

type Paper = {
  id: string;
  doi: string;
  title: string;
  authors: string[];
  journal: string;
  year: number;
  licence: { name: string; url: string };
  pages: number;
  blocks: Block[];
};

/**
 * Opens a paper, the way Study shows an imported PDF: its text page by page, with the quoted
 * passage marked and scrolled to. Every material and every source button names its paper.
 */
function reader(dialog: HTMLDialogElement) {
  const at = <T extends HTMLElement>(name: string) => {
    const node = dialog.querySelector<T>(`[data-reader-${name}]`);

    if (!node) throw new Error(`The reader has no ${name} part.`);

    return node;
  };

  const title = at('title');
  const meta = at('meta');
  const body = at('body');
  const text = at('text');
  const loading = at('loading');
  const failed = at('failed');
  const retry = at('retry');
  const licence = at<HTMLAnchorElement>('licence');
  const licenceName = at('licence-name');
  const original = at<HTMLAnchorElement>('original');
  const cache = new Map<string, Promise<Paper>>();

  let opened: { id: string; quote: string } | undefined;

  const load = (id: string) => {
    let pending = cache.get(id);

    if (!pending) {
      pending = fetch(`${dialog.dataset.papers}${id}.json`).then((response) => {
        if (!response.ok) throw new Error(`${response.status}`);

        return response.json() as Promise<Paper>;
      });
      pending.catch(() => cache.delete(id));
      cache.set(id, pending);
    }

    return pending;
  };

  const element = (tag: string, className: string, content: string) => {
    const node = document.createElement(tag);

    node.className = className;
    node.textContent = content;

    return node;
  };

  /** One block, with the quote inside a mark when it is the block that holds it. */
  const block = (of: Block, quote: string) => {
    const tag = of.kind === 'heading' ? 'h3' : of.kind === 'subheading' ? 'h4' : 'p';
    const node = document.createElement(tag);
    const start = quote ? of.text.indexOf(quote) : -1;

    if (start < 0) {
      node.textContent = of.text;

      return { node, mark: undefined };
    }

    const mark = element('mark', '', quote);

    node.append(of.text.slice(0, start), mark, of.text.slice(start + quote.length));

    return { node, mark };
  };

  /** The paper's text with a marker at each new page; returns the mark around the quote. */
  const render = (paper: Paper, quote: string) => {
    const pageLabel = dialog.dataset.page ?? '';
    const nodes: Node[] = [];

    let page = 0;
    let found: HTMLElement | undefined;

    for (const of of paper.blocks) {
      if (of.page !== page) {
        page = of.page;
        nodes.push(element('p', 'reader-page mono', fill(pageLabel, { page })));
      }

      const { node, mark } = block(of, found ? '' : quote);

      found ??= mark;
      nodes.push(node);
    }

    text.replaceChildren(...nodes);

    return found;
  };

  const describe = (paper: Paper) => {
    title.textContent = paper.title;
    meta.textContent = [
      paper.authors.join(', '),
      `${paper.journal} ${paper.year}`,
      fill(dialog.dataset.pages ?? '', { count: paper.pages })
    ].join(' · ');
    licence.href = paper.licence.url;
    licenceName.textContent = paper.licence.name;
    original.href = `https://doi.org/${paper.doi}`;
  };

  const show = (state: 'loading' | 'failed' | 'ready') => {
    loading.hidden = state !== 'loading';
    failed.hidden = state !== 'failed';
  };

  const open = async (id: string, quote: string) => {
    const current = { id, quote };

    opened = current;
    show('loading');
    text.replaceChildren();

    if (!dialog.open) dialog.showModal();

    try {
      const paper = await load(id);

      // A second source opened while this one was loading wins.
      if (opened !== current) return;

      describe(paper);

      const mark = render(paper, quote);

      show('ready');

      if (mark)
        mark.scrollIntoView({ block: 'center', behavior: still.matches ? 'auto' : 'smooth' });
      else body.scrollTo({ top: 0 });
    } catch {
      if (opened !== current) return;

      show('failed');
      retry.focus();
    }
  };

  document.addEventListener('click', (event) => {
    const trigger =
      event.target instanceof Element ? event.target.closest<HTMLElement>('[data-paper]') : null;

    if (!trigger?.dataset.paper) return;

    void open(trigger.dataset.paper, trigger.dataset.quote ?? '');
  });

  at('close').addEventListener('click', () => dialog.close());
  retry.addEventListener('click', () => {
    if (opened) void open(opened.id, opened.quote);
  });

  // A click on the backdrop lands on the dialog itself, outside its box.
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;

    const box = dialog.getBoundingClientRect();
    const inside =
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom;

    if (!inside) dialog.close();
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
each<HTMLDialogElement>(document, '[data-reader]').forEach(reader);
