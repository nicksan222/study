import { catalogs } from '@study/localization';
import { test } from '@study/testing';
import { Dialog, DialogHeading, DialogPopup, DialogTrigger } from '@study/ui';

import { PracticeWorkspace } from './workspace';

for (const [width, initiallyOpen] of [
  [959, false],
  [960, true],
  [992, true]
] as const) {
  test.unit.stable(
    `uses the available ${width}px container to initialize practice actions`,
    async ({ vi, userEvent, render, screen, expect }) => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
      const user = userEvent.setup();

      render(
        <div>
          <PracticeWorkspace title="Recall" actions={<button>Source action</button>}>
            <h2>Core question</h2>
          </PracticeWorkspace>
        </div>
      );
      const toggle = screen.getByRole('button', { name: catalogs.english.PracticeActions });
      const panel = document.getElementById(toggle.getAttribute('aria-controls')!)!;

      expect(toggle).toHaveAttribute('aria-expanded', String(initiallyOpen));
      expect(panel.hidden).toBe(!initiallyOpen);
      await user.click(toggle);
      expect(panel.hidden).toBe(initiallyOpen);
      expect(screen.getByRole('heading', { name: 'Core question' })).toBeInTheDocument();

      if (initiallyOpen) await user.click(toggle);

      screen.getByRole('button', { name: 'Source action' }).focus();
      await user.keyboard('{Escape}');
      expect(panel.hidden).toBe(true);
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(toggle).toHaveFocus();
    }
  );
}

test.unit.stable(
  'settles the default context panel with container layout while preserving explicit toggles',
  async ({ vi, render, screen, userEvent, act, expect }) => {
    let width = 992;
    let resize = (_target: Element) => {};

    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      return this.hasAttribute('data-practice-container') ? width : 540;
    });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private target?: Element;

        constructor(callback: () => void) {
          resize = (target) => {
            if (this.target === target) callback();
          };
        }

        observe(target: Element) {
          this.target = target;
        }

        disconnect() {}
      }
    );
    let unmount: (() => void) | undefined;

    try {
      const view = render(
        <div data-practice-container>
          <PracticeWorkspace title="Recall" actions={<button>Source action</button>}>
            <button>Core question</button>
          </PracticeWorkspace>
        </div>
      );

      unmount = view.unmount;
      const container = view.container.querySelector('[data-practice-container]')!;
      const toggle = screen.getByRole('button', { name: catalogs.english.PracticeActions });
      const question = screen.getByRole('button', { name: 'Core question' });

      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      screen.getByRole('button', { name: 'Source action' }).focus();
      act(() => {
        width = 736;
        resize(container);
      });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(toggle).toHaveFocus();
      act(() => {
        width = 992;
        resize(container);
      });
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      question.focus();
      act(() => {
        width = 736;
        resize(container);
      });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(question).toHaveFocus();
      act(() => {
        width = 992;
        resize(container);
      });
      await userEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      act(() => {
        width = 736;
        resize(container);
        width = 992;
        resize(container);
      });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await userEvent.click(toggle);
      act(() => {
        width = 736;
        resize(container);
      });
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
    } finally {
      try {
        unmount?.();
      } finally {
        vi.unstubAllGlobals();
      }
    }
  }
);

test.unit.stable(
  'keeps the phone details sheet open for actions that open their own dialog',
  async ({ vi, render, screen, userEvent, expect }) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(540);
    render(
      <div>
        <PracticeWorkspace
          title="Recall"
          actions={
            <>
              <Dialog>
                <DialogTrigger>Attempts</DialogTrigger>
                <DialogPopup closeLabel="Close attempts">
                  <DialogHeading title="Attempt history" />
                  <button>Earlier attempt</button>
                </DialogPopup>
              </Dialog>
              <button>Show hint</button>
            </>
          }
        >
          <h2>Core question</h2>
        </PracticeWorkspace>
      </div>
    );
    const details = { name: catalogs.english.PracticeDetails };
    const toggle = screen.getByRole('button', { name: catalogs.english.PracticeActions });

    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole('button', { name: 'Attempts' }));
    expect(screen.getByRole('dialog', { name: 'Attempt history' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Earlier attempt' }));
    expect(screen.getByRole('dialog', { name: 'Attempt history' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Close attempts' }));
    expect(screen.getByRole('dialog', details)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Show hint' }));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  }
);
