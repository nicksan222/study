import {
  projectIdSchema,
  materialDetailSchema,
  materialSummarySchema,
  materialVersionDetailSchema
} from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

import { learningVersion, materialRpc } from '#client/features/material-library/test/support.tsx';
import type { StudyClient } from '#client/lib/api/testing.tsx';

import { ArchivedPracticeAction } from './archive-dialog';

const en = catalogs.english;

function fixture(kind: 'quiz' | 'flashcards', id: bigint) {
  const content =
    kind === 'quiz'
      ? {
          kind,
          questions: [
            {
              id: 4n,
              position: 0n,
              kind: 'single_choice',
              prompt: 'What is a prime number?',
              choices: [
                { id: 5n, position: 0n, text: 'Two', isCorrect: true },
                { id: 6n, position: 1n, text: 'Four', isCorrect: false }
              ],
              explanation: 'A prime has exactly two divisors.'
            }
          ]
        }
      : { kind, cards: [{ cardId: 11n, front: 'Smallest prime?', back: 'Two.' }] };
  const version = materialVersionDetailSchema.parse({
    ...learningVersion(102n, id),
    kind,
    content
  });
  const detail = materialDetailSchema.parse({
    id,
    kind,
    title: kind === 'quiz' ? 'Number theory quiz' : 'Prime flashcards',
    projectIds: [1n],
    created_at: 1n,
    updated_at: 1n,
    archived_at: 2n,
    version,
    latestPublishedVersion: version,
    latestDraftVersion: null
  });
  const summary = materialSummarySchema.parse({
    ...detail,
    latestVersion: version
  });

  return { detail, summary };
}

function mount(
  {
    vi,
    rpcHandlersTransport,
    render
  }: Pick<test.unit.Context, 'vi' | 'rpcHandlersTransport' | 'render'>,
  project = true,
  paginated = false,
  empty = false
) {
  const base = materialRpc({ vi });
  const quiz = fixture('quiz', 41n);
  const cards = fixture('flashcards', 42n);
  const extra = fixture('quiz', 43n);
  let restored = false;

  function cursorForFixture(
    cursor: Parameters<StudyClient['materials.list']>[0]['cursor'],
    limit: number | undefined
  ) {
    return paginated && !cursor && limit !== undefined && limit <= 30 ? extra.summary.id : null;
  }

  const rpc = {
    ...base,
    'materials.list': vi
      .fn<StudyClient['materials.list']>()
      .mockImplementation(async ({ cursor, limit }) => {
        const nextCursor = cursorForFixture(cursor, limit);

        if (empty) return { items: [], nextCursor };

        if (nextCursor !== null) return { items: [extra.summary], nextCursor };

        return { items: restored ? [cards.summary] : [quiz.summary, cards.summary], nextCursor };
      }),
    'materials.get': vi
      .fn<StudyClient['materials.get']>()
      .mockImplementation(({ id }) =>
        Promise.resolve(
          id === cards.detail.id
            ? cards.detail
            : { ...quiz.detail, archived_at: restored ? null : 2n }
        )
      ),
    'materials.unarchive': vi
      .fn<StudyClient['materials.unarchive']>()
      .mockImplementation(async () => {
        restored = true;

        return { ...quiz.detail, archived_at: null };
      })
  };

  const transport = rpcHandlersTransport(rpc);

  render(<ArchivedPracticeAction projectId={project ? projectIdSchema.parse(1n) : undefined} />, {
    wrapper: transport.wrapper
  });

  return { rpc, notify: transport.notify };
}

test.unit.stable(
  'opens the sidebar archive, previews saved content, and restores through the real mutation',
  async ({ userEvent, screen, expect, within, waitFor, vi, rpcHandlersTransport, render }) => {
    const { rpc } = mount({ vi, rpcHandlersTransport, render });
    const user = userEvent.setup();
    const trigger = screen.getByRole('button', { name: en.PracticeArchived });

    expect(rpc['materials.list']).not.toHaveBeenCalled();
    await user.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: en.PracticeArchived });

    await user.click(await within(dialog).findByRole('button', { name: /Number theory quiz/ }));
    expect(await within(dialog).findByText('What is a prime number?')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('radio', { name: 'Two. ' + en.ReaderCorrectAnswer })
    ).toBeChecked();
    expect(
      within(dialog).getByRole('radio', { name: 'Four. ' + en.PracticeArchiveOtherOption })
    ).not.toBeChecked();
    expect(within(dialog).getByText(en.PracticeArchiveExplanation)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: en.PracticeRestore }));
    await waitFor(() =>
      expect(within(dialog).queryByRole('button', { name: /Number theory quiz/ })).toBeNull()
    );
    expect(rpc['materials.unarchive']).toHaveBeenCalledExactlyOnceWith({ id: 41n });
    expect(rpc['materials.list']).toHaveBeenCalledWith({
      projectId: 1n,
      archived: true,
      cursor: undefined,
      limit: 30
    });
    expect(rpc['materials.unarchive']).toHaveBeenCalledWith({ id: 41n });
    await user.click(within(dialog).getByRole('button', { name: en.Close }));
    await waitFor(() => expect(trigger).toHaveFocus());
  }
);

test.unit.stable(
  'pages through the global archive, and searches quizzes and flashcards',
  async ({ userEvent, screen, within, expect, vi, rpcHandlersTransport, render }) => {
    const { rpc } = mount({ vi, rpcHandlersTransport, render }, false, true);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: en.PracticeArchived }));
    const dialog = await screen.findByRole('dialog', { name: en.PracticeArchived });

    await user.click(await within(dialog).findByRole('button', { name: en.LibraryMore }));
    expect(
      await within(dialog).findByRole('button', { name: /Prime flashcards/ })
    ).toBeInTheDocument();
    expect(rpc['materials.list']).toHaveBeenLastCalledWith({
      projectId: undefined,
      archived: true,
      cursor: undefined,
      limit: 60
    });
    await user.type(
      within(dialog).getByRole('searchbox', { name: en.PracticeSearchArchived }),
      'Prime'
    );
    expect(within(dialog).getByRole('button', { name: /Prime flashcards/ })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Number theory quiz/ })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: /Prime flashcards/ }));
    expect(
      await within(dialog).findByRole('heading', { name: 'Smallest prime?' })
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Two.')).toBeInTheDocument();
    expect(within(dialog).getByText(en.CardBack)).toBeInTheDocument();
  }
);

test.unit.stable(
  'uses the shared empty presentation and automatically previews available archived items',
  async ({ userEvent, screen, within, expect, vi, rpcHandlersTransport, render }) => {
    const { rpc, notify } = mount({ vi, rpcHandlersTransport, render }, true, false, true);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: en.PracticeArchived }));
    const dialog = await screen.findByRole('dialog', { name: en.PracticeArchived });
    const empty = await within(dialog).findByRole('status');

    expect(empty).toHaveTextContent(en.PracticeArchiveEmpty);
    expect(empty).toHaveTextContent(en.PracticeArchiveHelp);
    expect(empty).toHaveClass('ui-selection-empty');
    expect(empty).toHaveAttribute('aria-live', 'polite');
    expect(within(dialog).queryByRole('button', { name: en.PracticeRestore })).toBeNull();
    rpc['materials.list'].mockReturnValue(
      Promise.resolve({ items: [fixture('flashcards', 42n).summary], nextCursor: null })
    );
    await notify();
    expect(
      await within(dialog).findByRole('heading', { name: 'Smallest prime?' })
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(en.PracticeChooseArchived)).toBeNull();
    await user.type(
      within(dialog).getByRole('searchbox', { name: en.PracticeSearchArchived }),
      'no matching material'
    );
    const noMatches = await within(dialog).findByRole('status');

    expect(noMatches).toHaveTextContent(en.SearchNoResults);
    expect(noMatches).toHaveTextContent(en.PracticeArchiveSearchHelp);
    expect(noMatches).toHaveClass('ui-selection-empty');
  }
);
