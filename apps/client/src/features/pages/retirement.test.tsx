import { StudyError } from '@study/contracts';
import { test } from '@study/testing';

import type * as Harness from '#client/lib/api/testing.tsx';

import { authoredPage } from '../document-editing/test-support';
import type * as Subject from './retirement.queries';

let usePageRetirement: typeof Subject.usePageRetirement;

let rpcHandlersTransport: typeof Harness.rpcHandlersTransport;

let navigate: ReturnType<test.Mock['fn']>;

test.unit.beforeEach(async ({ mock }) => {
  navigate = mock.fn();
  mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
  ({ usePageRetirement } = await import('./retirement.queries'));
  // Module mocks reload the client, so the harness must share that fresh RPC context.
  ({ rpcHandlersTransport } = await import('#client/lib/api/testing.tsx'));
});

for (const uncertain of [false, true])
  test.unit.stable(
    `retirement ${uncertain ? 'keeps unknown outcome explicit without replay' : 'completes only after the canonical mutation receipt'}`,
    async ({ vi, renderHook, act, waitFor, expect }) => {
      const page = authoredPage(10n, 'Private body', 101n);
      const preview = {
        pageId: page.id,
        token: 'exact-preview',
        versionIds: [page.version!.id],
        blockedVersionIds: [],
        semantics: 'retire_bodies_retain_identities' as const
      };
      const remove = vi
        .fn()
        .mockImplementation(() =>
          uncertain
            ? Promise.reject(new StudyError('transient', 'Lost response'))
            : Promise.resolve(undefined)
        );
      const harness = rpcHandlersTransport({
        'pages.previewDeletion': async () => preview,
        'pages.delete': remove
      });
      const view = renderHook(() => usePageRetirement(page), { wrapper: harness.wrapper });

      act(() => view.result.current.open('deletion'));
      await waitFor(() => expect(view.result.current.preview?.token).toBe(preview.token));
      await act(async () => {
        await view.result.current.retire.mutateAsync().catch(() => undefined);
      });
      expect(remove).toHaveBeenCalledExactlyOnceWith({ pageId: page.id, token: preview.token });

      if (uncertain) {
        expect(view.result.current.retire.isError).toBe(true);
        expect(view.result.current.mode).toBe('deletion');
      } else expect(view.result.current.mode).toBeUndefined();

      view.unmount();
    }
  );
