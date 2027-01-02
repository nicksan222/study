import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vite-plus/test';

import { Dialog, DialogPopup, DialogTitle } from './dialog.tsx';

afterEach(cleanup);

/** The upper dialog belongs to another part of the tree, as one the app shell renders does. */
function Stacked() {
  const [lower, setLower] = useState(true);
  const [upper, setUpper] = useState(false);

  return (
    <>
      <Dialog open={lower} onOpenChange={setLower}>
        <DialogPopup closeLabel="Close lower">
          <DialogTitle>Lower</DialogTitle>
          <button type="button" onClick={() => setUpper(true)}>
            Open upper
          </button>
        </DialogPopup>
      </Dialog>
      <Dialog open={upper} onOpenChange={setUpper}>
        <DialogPopup closeLabel="Close upper">
          <DialogTitle>Upper</DialogTitle>
        </DialogPopup>
      </Dialog>
    </>
  );
}

const dialog = (name: string) => screen.queryByRole('dialog', { name, hidden: true });

describe('Dialog', () => {
  it.each([
    ['the covered dialog', () => screen.getByText('Open upper')],
    ['the page', () => document.body]
  ])('closes only the top dialog when Escape reaches %s', async (_, target) => {
    render(<Stacked />);
    fireEvent.click(screen.getByText('Open upper'));
    expect(dialog('Upper')).not.toBeNull();

    await act(async () => fireEvent.keyDown(target(), { key: 'Escape' }));

    await waitFor(() => expect(dialog('Upper')).toBeNull());
    expect(dialog('Lower')).not.toBeNull();

    await act(async () => fireEvent.keyDown(target(), { key: 'Escape' }));

    await waitFor(() => expect(dialog('Lower')).toBeNull());
  });

  it('closes a nested dialog that opened together with its parent', async () => {
    render(
      <Dialog defaultOpen>
        <DialogPopup closeLabel="Close outer">
          <DialogTitle>Outer</DialogTitle>
          <Dialog defaultOpen>
            <DialogPopup closeLabel="Close inner">
              <DialogTitle>Inner</DialogTitle>
            </DialogPopup>
          </Dialog>
        </DialogPopup>
      </Dialog>
    );

    await act(async () => fireEvent.keyDown(dialog('Inner')!, { key: 'Escape' }));

    await waitFor(() => expect(dialog('Inner')).toBeNull());
    expect(dialog('Outer')).not.toBeNull();
  });
});
