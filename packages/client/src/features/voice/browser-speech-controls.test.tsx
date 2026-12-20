import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import { allowBrowserService } from './browser-speech';
import { BrowserSpeechSettings } from './browser-speech-controls';

type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

function stubRecognition(onDevice: Availability) {
  const install = vi.fn(async () => true);

  vi.stubGlobal(
    'SpeechRecognition',
    Object.assign(class {}, {
      available: async ({ processLocally }: { processLocally: boolean }) =>
        processLocally ? onDevice : 'available',
      install
    })
  );

  return install;
}

function renderSettings() {
  const api = rpcHandlersTransport({});

  render(<BrowserSpeechSettings />, { wrapper: api.wrapper });
}

test.afterEach(() => {
  allowBrowserService(false);
  vi.unstubAllGlobals();
});

test('offers the language install first and online recognition as an opt-in switch', async ({
  expect
}) => {
  const install = stubRecognition('downloadable');

  renderSettings();

  const online = await screen.findByRole('switch', { name: 'Online recognition' });

  expect(online).not.toBeChecked();
  expect(
    screen.getByText('Sends your audio to the company that makes this browser.')
  ).toBeVisible();

  await userEvent.click(online);
  expect(online).toBeChecked();

  await userEvent.click(screen.getByRole('button', { name: 'Install language' }));
  expect(install).toHaveBeenCalledOnce();
});

test('shows an installed language without offering online recognition', async ({ expect }) => {
  stubRecognition('available');

  renderSettings();

  expect(await screen.findByText('Installed')).toBeVisible();
  expect(screen.getByText('Your audio stays on this device.')).toBeVisible();
  expect(screen.queryByRole('switch')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Install language' })).toBeNull();
});

test('explains when this browser cannot recognize speech', async ({ expect }) => {
  vi.stubGlobal('SpeechRecognition', undefined);

  renderSettings();

  expect(await screen.findByText(/This browser cannot recognize speech/)).toBeVisible();
  expect(screen.queryByText('On-device recognition')).toBeNull();
  expect(screen.queryByRole('switch')).toBeNull();
});
