import { noteIdSchema, projectIdSchema, notePageInputSchema } from '@study/server/api';
import type { NotePageInput } from '@study/server/api';
import { act, renderHook, waitFor } from '@testing-library/react';
import { test } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';

import { useNoteList } from './note-reads';

/** Interaction-level coverage; authoritative membership and transaction races are server tests. */
test('keeps loaded note windows bounded, navigates beyond one hundred and resets on owner changes', async ({
  expect
}) => {
  const items = Array.from({ length: 150 }, (_, index) => {
    const value = BigInt(150 - index);

    return {
      id: noteIdSchema.parse(value),
      title: `Note ${value}`,
      titleSource: 'user',
      projectIds: [],
      archivedAt: null,
      createdAt: value,
      updatedAt: value
    };
  });
  const reads: NotePageInput[] = [];
  const fixture = rpcTestTransport(async (_tag, input) => {
    const request = notePageInputSchema.parse(input);

    reads.push(request);
    const matches = items.filter((item) => !request.before || item.id < request.before.id);
    const selected = matches.slice(0, request.limit);
    const last = selected.at(-1);

    return {
      items: selected,
      next:
        matches.length > selected.length && last ? { id: last.id, updatedAt: last.updatedAt } : null
    };
  });
  const view = renderHook(({ project }) => useNoteList(project), {
    wrapper: fixture.wrapper,
    initialProps: { project: projectIdSchema.parse(1n) }
  });

  await waitFor(() => expect(view.result.current.data?.items).toHaveLength(30));

  for (const limit of [60, 90, 100]) {
    act(() => view.result.current.fetchNextPage());
    await waitFor(() => expect(view.result.current.data?.items).toHaveLength(limit));
  }

  act(() => view.result.current.fetchNextPage());
  await waitFor(() => expect(view.result.current.data?.items[0]?.id).toBe(noteIdSchema.parse(50n)));
  expect(view.result.current.pagination.hasPrevious).toBe(true);
  act(() => view.result.current.pagination.previous());
  await waitFor(() =>
    expect(view.result.current.data?.items[0]?.id).toBe(noteIdSchema.parse(150n))
  );
  view.rerender({ project: projectIdSchema.parse(2n) });
  await waitFor(() => expect(reads.at(-1)?.project).toBe(projectIdSchema.parse(2n)));
  expect(reads.at(-1)?.before).toBeUndefined();
  expect(reads.at(-1)?.limit).toBe(30);
  expect(reads.every((request) => request.limit <= 100)).toBe(true);
});
