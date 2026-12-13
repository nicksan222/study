import { catalogs } from '@study/localization';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import * as host from '#client/lib/host.ts';
import { LanguageProvider } from '#client/lib/i18n.tsx';
import { useNativeAction } from '#client/lib/native-task.ts';
import { test } from '#client/test/scenarios.tsx';

import { ServerConnection } from './server-connection';

const healthy = { protocolVersion: 1, workersRunning: true, testMode: false };

function Draft({ save }: { save: () => Promise<void> }) {
  const [value, setValue] = useState('');
  const action = useNativeAction(save);

  return (
    <>
      <label>
        Draft
        <input value={value} onChange={(event) => setValue(event.target.value)} />
      </label>
      <button onClick={() => action.mutate(undefined)}>Save draft</button>
      <p>open tab</p>
      {createPortal(<div role="dialog">Existing dialog</div>, document.body)}
    </>
  );
}

test.for(['english', 'italian'] as const)(
  'live outage recovery in %s preserves drafts and portals without replaying writes',
  async (locale, { expect }) => {
    const health = vi.fn().mockResolvedValue(healthy);
    const save = vi.fn().mockRejectedValue(new Error('Offline'));
    const fixture = rpcTestTransport(async () => health());
    const reconnect = vi.fn();
    const report = vi.spyOn(host, 'reportServerConnected').mockImplementation(() => {});

    render(
      <LanguageProvider locale={locale}>
        <fixture.wrapper>
          <ServerConnection onReconnect={reconnect} onReload={() => Promise.resolve()}>
            <Draft save={save} />
          </ServerConnection>
        </fixture.wrapper>
      </LanguageProvider>
    );
    expect(report).not.toHaveBeenCalled();
    await waitFor(() => expect(report).toHaveBeenCalledOnce());
    const input = screen.getByRole('textbox', { name: 'Draft' });

    fireEvent.change(input, { target: { value: 'My unsent question' } });
    const portal = screen.getByRole('dialog');

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    health.mockRejectedValue(new Error('Offline'));
    await act(async () => {
      await fixture.notify();
    });
    expect(
      await screen.findByRole('heading', { name: catalogs[locale].ServerConnectionTitle })
    ).toBeVisible();
    expect(input).not.toBeVisible();
    expect(portal).not.toBeVisible();
    health.mockResolvedValue(healthy);
    await act(async () => {
      await fixture.notify();
    });
    await waitFor(() => expect(input).toBeVisible());
    expect(input).toHaveValue('My unsent question');
    expect(portal).toBeVisible();
    expect(reconnect).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledOnce();
  }
);
