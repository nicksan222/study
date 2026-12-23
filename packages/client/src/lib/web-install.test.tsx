import { act, render, screen } from '@testing-library/react';
import { onTestFinished, vi } from 'vite-plus/test';

import { promptWebInstall, useWebInstall, watchWebInstall } from '#client/lib/web-install.ts';
import { test } from '#client/test/scenarios.tsx';

const agents = {
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1',
  iphoneWebView:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  safari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  oldSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15',
  macChrome:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:143.0) Gecko/20100101 Firefox/143.0'
};

function State() {
  return <output>{useWebInstall()}</output>;
}

function watch({ agent = agents.macChrome, touchPoints = 0, standalone = false } = {}) {
  const persist = vi.fn().mockResolvedValue(true);

  vi.stubGlobal('navigator', {
    userAgent: agent,
    maxTouchPoints: touchPoints,
    storage: { persist }
  });
  vi.stubGlobal('matchMedia', () => ({ matches: standalone }));
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  onTestFinished(watchWebInstall());
  render(<State />);

  return { state: () => screen.getByRole('status').textContent, persist };
}

function offerInstall(prompt: () => Promise<unknown>) {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt });

  act(() => void window.dispatchEvent(event));

  return event;
}

test.for([
  ['Safari on iPhone', 'home-screen', agents.iphone, 5],
  ['Chrome on iPhone', 'home-screen', agents.iphoneChrome, 5],
  ['a web view on iPhone', 'unavailable', agents.iphoneWebView, 5],
  ['Safari on iPad', 'home-screen', agents.safari, 5],
  ['Safari on a Mac', 'dock', agents.safari, 0],
  ['Safari before the Dock command', 'unavailable', agents.oldSafari, 0],
  ['Chrome before its offer', 'unavailable', agents.macChrome, 0],
  ['Firefox', 'unavailable', agents.firefox, 0]
] as const)('%s: %s', ([, expected, agent, touchPoints], { expect }) => {
  expect(watch({ agent, touchPoints }).state()).toBe(expected);
});

test('an app opened in its own window is installed and keeps its storage', ({ expect }) => {
  const { state, persist } = watch({ agent: agents.iphone, touchPoints: 5, standalone: true });

  expect(state()).toBe('installed');
  expect(persist).toHaveBeenCalledOnce();
});

test('accepting the offer once installs the app', async ({ expect }) => {
  const { state, persist } = watch();
  const prompt = vi.fn().mockResolvedValue({ outcome: 'accepted' });

  expect(offerInstall(prompt).defaultPrevented).toBe(true);
  expect(state()).toBe('prompt');
  expect(persist).not.toHaveBeenCalled();
  prompt.mockImplementation(async () => window.dispatchEvent(new Event('appinstalled')));
  await act(promptWebInstall);
  await act(promptWebInstall);
  expect(prompt).toHaveBeenCalledOnce();
  expect(state()).toBe('installed');
  expect(persist).toHaveBeenCalledOnce();
});

test('a dismissed offer ends until the browser makes another', async ({ expect }) => {
  const { state } = watch();

  offerInstall(async () => ({ outcome: 'dismissed' }));
  await act(promptWebInstall);
  expect(state()).toBe('unavailable');
  offerInstall(async () => ({ outcome: 'dismissed' }));
  expect(state()).toBe('prompt');
});
