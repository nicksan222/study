import { test } from '@study/testing';
import { useRef, useState } from 'react';

import { useContainerWidth } from './container-width.ts';

function LateWorkspace() {
  const [shown, setShown] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const { workspace, width } = useContainerWidth({ panel, toggle });

  return (
    <div data-container>
      <output>{width}</output>
      <button onClick={() => setShown(true)}>Show</button>
      {shown && <div ref={workspace} />}
    </div>
  );
}

test.unit.stable(
  'measures a workspace that mounts after the first render',
  async ({ vi, render, screen, userEvent, expect }) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      return this.hasAttribute('data-container') ? 720 : 0;
    });
    render(<LateWorkspace />);

    expect(screen.getByRole('status')).toHaveTextContent('0');
    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByRole('status')).toHaveTextContent('720');
  }
);
