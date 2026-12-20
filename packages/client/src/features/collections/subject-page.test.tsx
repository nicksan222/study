import { catalogs } from '@study/localization';
import { StudyError, projectSchema } from '@study/server/api';
import { fireEvent, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import { SubjectPage } from './subject-page';

const en = catalogs.english;

const biology = projectSchema.parse({
  id: 4n,
  name: 'Biology',
  icon: { kind: 'automatic', color: 'neutral' },
  examOn: null,
  createdAt: 1n,
  updatedAt: 1n
});

function renderSubject(renderInRouter: (children: ReactNode) => unknown) {
  const fixture = rpcTestTransport(async (tag) => {
    if (tag === 'projects.get') return biology;

    if (tag === 'notes.list')
      return {
        items: [
          {
            id: 42n,
            projectIds: [4n],
            title: 'Cell division',
            titleSource: 'user',
            archivedAt: null,
            createdAt: 0n,
            updatedAt: 0n
          }
        ],
        next: null
      };

    throw new StudyError('unsupported', `Unexpected test RPC: ${tag}`);
  });

  renderInRouter(
    <fixture.wrapper>
      <SubjectPage project={biology.id} />
    </fixture.wrapper>
  );
}

test('offers the subject commands on its heading and confirms deletion', async ({
  renderInRouter,
  expect
}) => {
  const user = userEvent.setup();

  renderSubject(renderInRouter);
  fireEvent.contextMenu(await screen.findByRole('heading', { name: 'Biology' }));
  const menu = await screen.findByRole('menu', { name: 'Biology' });

  expect(within(menu).getByRole('menuitem', { name: en.NewNote })).toHaveAttribute(
    'href',
    '/notes?project=4'
  );
  expect(
    within(menu).getByRole('menuitem', { name: en.SubjectWorkspaceManage })
  ).toBeInTheDocument();
  await user.click(within(menu).getByRole('menuitem', { name: en.ContextMenuCopyName }));
  expect(await navigator.clipboard.readText()).toBe('Biology');

  fireEvent.contextMenu(screen.getByRole('heading', { name: 'Biology' }));
  await user.click(await screen.findByRole('menuitem', { name: en.ProjectSettingsDelete }));
  expect(await screen.findByText(en.ProjectSettingsDeleteHelp)).toBeInTheDocument();
});

test('opens or copies a subject item from its row menu', async ({ renderInRouter, expect }) => {
  const user = userEvent.setup();

  renderSubject(renderInRouter);
  fireEvent.contextMenu(await screen.findByRole('link', { name: /Cell division/ }));
  expect(await screen.findByRole('menuitem', { name: en.ContextMenuOpen })).toHaveAttribute(
    'href',
    '/notes/42?project=4'
  );
  await user.click(screen.getByRole('menuitem', { name: en.CopyLink }));
  expect(await navigator.clipboard.readText()).toBe(`${location.origin}/notes/42?project=4`);
});
