import { catalogs } from '@study/localization';
import { materialSummarySchema } from '@study/server/api';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import { summary } from '#client/features/material-library/test/support.tsx';
import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type { StudyClient } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import { LibraryListView } from '../library/library-list.view';

for (const kind of ['quiz', 'flashcards'] as const) {
  test(`${kind} sidebar items expose scoped destinations, copy their link and archive without opening the row`, async ({
    renderInRouter,
    expect
  }) => {
    const user = userEvent.setup();
    const material = materialSummarySchema.parse({
      ...summary(),
      kind,
      title: 'Cell biology'
    });
    const archive = vi
      .fn<StudyClient['materials.archive']>()
      .mockReturnValue(new Promise<never>(() => {}));
    const rpc = { 'materials.archive': archive };

    const fixture = rpcHandlersTransport(rpc);

    renderInRouter(
      <fixture.wrapper>
        <LibraryListView
          state={{ status: 'success', data: [{ type: 'material', value: material }] }}
          subjects={[]}
          blocked={false}
          query=""
          search={{ project: '1' }}
          reload={() => {}}
        />
      </fixture.wrapper>
    );
    await user.pointer({
      target: await screen.findByRole('link', { name: new RegExp(material.title) }),
      keys: '[MouseRight]'
    });
    const open = await screen.findByRole('menuitem', {
      name: catalogs.english.OpenPractice
    });

    expect(open).toHaveAttribute(
      'href',
      `/${kind === 'quiz' ? 'practice' : 'flashcards'}/${material.id}?project=1`
    );
    expect(
      screen.getByRole('menuitem', { name: catalogs.english.PracticeViewMaterial })
    ).toHaveAttribute('href', `/materials/${material.id}?project=1`);
    expect(
      screen.queryByRole('menuitem', { name: catalogs.english.PracticeAttempts }) !== null
    ).toBe(kind === 'quiz');
    await user.click(screen.getByRole('menuitem', { name: catalogs.english.Copy }));
    fireEvent.click(await screen.findByRole('menuitem', { name: catalogs.english.CopyLink }));
    expect(await navigator.clipboard.readText()).toMatch(
      new RegExp(`/${kind === 'quiz' ? 'practice' : 'flashcards'}/${material.id}\\?project=1$`)
    );
    await user.pointer({
      target: screen.getByRole('link', { name: new RegExp(material.title) }),
      keys: '[MouseRight]'
    });
    await user.click(
      await screen.findByRole('menuitem', { name: catalogs.english.PracticeArchiveMaterial })
    );
    await waitFor(() => expect(archive).toHaveBeenCalledWith({ id: material.id }));
    expect(screen.getByRole('link', { name: new RegExp(material.title) })).toBeVisible();
  });
}
