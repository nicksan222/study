import { test } from '@study/testing';

import type * as ProjectPageModule from './use-page.ts';

let usePage: typeof ProjectPageModule.usePage;

let project: string | undefined;

test.unit.beforeEach(async ({ mock }) => {
  project = undefined;
  mock('@tanstack/react-router', () => ({ useSearch: () => ({ project }) }));
  ({ usePage } = await import('./use-page.ts'));
});

test.unit.stable(
  'preserves subject precision and clears the unselected workspace',
  ({ rpcTestTransport, renderHook, expect }) => {
    project = '9007199254740993';
    const fixture = rpcTestTransport(async () => new Promise(() => {}));
    const { result, rerender, unmount } = renderHook(usePage, { wrapper: fixture.wrapper });

    expect(result.current.project).toBe(9007199254740993n);
    project = undefined;
    rerender();
    expect(result.current.project).toBeUndefined();
    expect(result.current.noSubjects).toBe(false);
    unmount();
  }
);

test.unit.stable(
  'reports a workspace without subjects',
  async ({ rpcTestTransport, renderHook, expect, waitFor }) => {
    const fixture = rpcTestTransport(async () => ({ items: [], next: null }));
    const { result, unmount } = renderHook(usePage, { wrapper: fixture.wrapper });

    await waitFor(() => expect(result.current.noSubjects).toBe(true));
    unmount();
  }
);
