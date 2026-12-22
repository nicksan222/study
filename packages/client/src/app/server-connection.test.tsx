import { catalogs } from '@study/localization';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { vi } from 'vite-plus/test';

import { connectBackend } from '#client/lib/api/index.ts';
import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import * as host from '#client/lib/host.ts';
import { LanguageProvider } from '#client/lib/i18n.tsx';
import { localCell } from '#client/lib/local-state.ts';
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
          <ServerConnection onReconnect={reconnect}>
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

test.for(['english', 'italian'] as const)(
  'a library open in another tab is explained in %s until that tab closes',
  async (locale, { expect, onTestFinished }) => {
    const fixture = rpcTestTransport(async () => healthy);
    const openElsewhere = localCell(true);
    const reconnect = vi.fn();

    onTestFinished(
      connectBackend({
        link: fixture.transport,
        speech: 'browser',
        signInReturn: 'page',
        openElsewhere
      })
    );
    render(
      <LanguageProvider locale={locale}>
        <fixture.wrapper>
          <ServerConnection onReconnect={reconnect}>
            <p>Library</p>
          </ServerConnection>
        </fixture.wrapper>
      </LanguageProvider>
    );
    const notice = screen.getByRole('alert');

    expect(notice).toHaveTextContent(catalogs[locale].OpenElsewhereTitle);
    expect(notice).toHaveTextContent(catalogs[locale].OpenElsewhereDescription);
    expect(screen.getByText('Library')).not.toBeVisible();

    act(() => openElsewhere.set(false));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Library')).toBeVisible();
    expect(reconnect).not.toHaveBeenCalled();
  }
);
