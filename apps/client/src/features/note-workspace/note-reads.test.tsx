import { noteIdSchema, projectIdSchema, notePageInputSchema } from '@study/contracts';
import type { NotePageInput } from '@study/contracts';
import { test } from '@study/testing';

import { useNoteList } from './note-reads';

/** Interaction-level coverage; authoritative membership and transaction races are server tests. */
test.unit.stable(
  'keeps loaded note windows bounded, navigates beyond one hundred and resets on owner changes',
  async ({ rpcTestTransport, renderHook, waitFor, expect, act }) => {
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
          matches.length > selected.length && last
            ? { id: last.id, updatedAt: last.updatedAt }
            : null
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
    await waitFor(() =>
      expect(view.result.current.data?.items[0]?.id).toBe(noteIdSchema.parse(50n))
    );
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
  }
);
