import { act, renderHook, waitFor } from '@testing-library/react';
import { vi, test } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';

import { useStudySettings } from './use-study';

function createApi() {
  return { load: vi.fn(), save: vi.fn() };
}

let api: ReturnType<typeof createApi>;

test.beforeEach(() => {
  api = createApi();
  api.load.mockResolvedValue({ newCardsPerDay: 20 });
  api.save.mockResolvedValue({});
});

function setup({
  rpcTestTransport,
  renderHook
}: Pick<ClientTestContext, 'rpcTestTransport' | 'renderHook'>) {
  const fixture = rpcTestTransport(async (tag, input) => {
    if (tag === 'settings.reviewSettings') return api.load();

    if (tag === 'settings.saveReviewSettings') {
      const result = await api.save(input);

      await fixture.notify();

      return result;
    }

    throw new Error(`Unexpected endpoint ${tag}`);
  });

  return renderHook(() => useStudySettings(), { wrapper: fixture.wrapper });
}

test('rejects empty, fractional and out-of-range values without sending a request', async ({
  expect
}) => {
  const { result } = setup({ rpcTestTransport, renderHook });

  await waitFor(() => expect(result.current.draft).toBe('20'));

  for (const value of ['', '-1', '1.5', '10001']) {
    act(() => result.current.setDraft(value));
    expect(result.current.valid).toBe(false);
  }

  expect(api.save).not.toHaveBeenCalled();
});

test('saves zero and reloads the committed allowance', async ({ expect }) => {
  const { result } = setup({ rpcTestTransport, renderHook });

  await waitFor(() => expect(result.current.draft).toBe('20'));
  api.load.mockResolvedValue({ newCardsPerDay: 0 });
  act(() => result.current.setDraft('0'));
  await waitFor(() => expect(api.save).toHaveBeenCalledWith({ newCardsPerDay: 0 }));
  await waitFor(() => expect(result.current.data?.newCardsPerDay).toBe(0));
  expect(result.current.draft).toBe('0');
});

test('retains the failed allowance and recovers by retrying', async ({ expect }) => {
  const { result } = setup({ rpcTestTransport, renderHook });

  await waitFor(() => expect(result.current.draft).toBe('20'));
  api.save.mockRejectedValueOnce(new Error('offline'));
  act(() => result.current.setDraft('30'));
  await waitFor(() => expect(result.current.error).toBe(true));
  expect(result.current.draft).toBe('30');
  api.load.mockResolvedValue({ newCardsPerDay: 30 });
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.error).toBe(false));
  await waitFor(() => expect(result.current.data?.newCardsPerDay).toBe(30));
});

test('keeps the latest edit when it returns to the original value during a save', async ({
  expect
}) => {
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });

  api.save.mockImplementationOnce(async () => {
    await blocked;

    return {};
  });
  const { result } = setup({ rpcTestTransport, renderHook });

  await waitFor(() => expect(result.current.draft).toBe('20'));
  act(() => {
    result.current.setDraft('30');
    result.current.setDraft('20');
  });
  await waitFor(() => expect(api.save).toHaveBeenCalledWith({ newCardsPerDay: 30 }));
  api.load.mockResolvedValue({ newCardsPerDay: 30 });
  await act(async () => {
    release();
  });
  await waitFor(() => expect(api.save).toHaveBeenLastCalledWith({ newCardsPerDay: 20 }));
});
