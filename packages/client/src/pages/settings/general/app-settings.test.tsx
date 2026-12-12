import { useQuery } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { vi, test } from 'vite-plus/test';

import { orpc } from '#client/lib/api/index.ts';
import { rpcTestTransport } from '#client/lib/api/testing.tsx';

import { useAppSettingsPatch } from './app-settings';

const saved = { language: 2 as const, appearance: 3 as const, zoomPercent: 125, onboarded: true };

test('partial appearance and language edits preserve freshly committed unrelated preferences', async ({
  expect
}) => {
  const read = vi.fn().mockResolvedValue(saved);
  const write = vi.fn().mockResolvedValue({});
  const fixture = rpcTestTransport(async (tag, input) =>
    tag === 'settings.appSettings' ? read() : write(input)
  );
  const hook = renderHook(useAppSettingsPatch, { wrapper: fixture.wrapper });

  await act(async () => {
    await hook.result.current.mutateAsync({ appearance: 1 });
  });
  expect(write).toHaveBeenLastCalledWith({ ...saved, appearance: 1 });
  read.mockResolvedValue({ ...saved, zoomPercent: 150 });
  await act(async () => {
    await hook.result.current.mutateAsync({ language: 1 });
  });
  expect(write).toHaveBeenLastCalledWith({ ...saved, zoomPercent: 150, language: 1 });
});

test('a failed freshness read never submits a guessed preference snapshot', async ({ expect }) => {
  const write = vi.fn();
  const fixture = rpcTestTransport(async (tag, input) => {
    if (tag === 'settings.appSettings') throw new Error('Offline');

    return write(input);
  });
  const hook = renderHook(useAppSettingsPatch, { wrapper: fixture.wrapper });

  await act(async () => {
    await expect(hook.result.current.mutateAsync({ zoomPercent: 150 })).rejects.toBeDefined();
  });
  await waitFor(() => expect(hook.result.current.isError).toBe(true));
  expect(write).not.toHaveBeenCalled();
});

test('stays pending until the settings read shows the save', async ({ expect }) => {
  let stored = saved;
  let releaseRead = () => {};
  const fixture = rpcTestTransport(async (tag, input) => {
    if (tag !== 'settings.appSettings') {
      stored = input as typeof saved;

      return {};
    }

    const snapshot = stored;

    // Hold the refresh that follows the write.
    if (snapshot !== saved) await new Promise<void>((resolve) => (releaseRead = resolve));

    return snapshot;
  });
  const hook = renderHook(
    () => ({
      settings: useQuery(orpc.settings.appSettings.queryOptions({ input: {} })),
      patch: useAppSettingsPatch()
    }),
    { wrapper: fixture.wrapper }
  );

  await waitFor(() => expect(hook.result.current.settings.data?.zoomPercent).toBe(125));
  let saving!: Promise<unknown>;

  act(() => {
    saving = hook.result.current.patch.mutateAsync({ zoomPercent: 150 });
  });
  await waitFor(() => expect(stored.zoomPercent).toBe(150));
  // Controls reconcile to the read value once pending ends; a stale read would undo the edit.
  expect(hook.result.current.patch.isPending).toBe(true);
  expect(hook.result.current.settings.data?.zoomPercent).toBe(125);
  await act(async () => {
    releaseRead();
    await saving;
  });
  expect(hook.result.current.patch.isPending).toBe(false);
  expect(hook.result.current.settings.data?.zoomPercent).toBe(150);
});
