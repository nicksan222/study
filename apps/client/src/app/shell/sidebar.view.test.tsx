import { catalogs } from '@study/localization';
import {
  automaticProjectIcon,
  defaultWorkspacePreferences,
  projectIdSchema
} from '@study/server/api';
import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';
import { sidebarModel } from '#client/test/sidebar-model.ts';

import { SidebarView } from './sidebar.view';

const biology = {
  id: projectIdSchema.parse(1n),
  name: 'Biology',
  icon: automaticProjectIcon,
  examOn: null,
  createdAt: 1n,
  updatedAt: 1n
};

function renderSidebar(
  {
    rpcTestTransport,
    renderInRouter
  }: Pick<ClientTestContext, 'rpcTestTransport' | 'renderInRouter'>,
  children: ReactNode
) {
  const fixture = rpcTestTransport(async (tag) =>
    tag === 'notes.noteSummaries' ? { items: [] } : defaultWorkspacePreferences
  );

  return renderInRouter(<fixture.wrapper>{children}</fixture.wrapper>);
}

test('renders invalid subjects and invokes retry callbacks without fetching data', async ({
  expect,
  renderInRouter
}) => {
  const user = userEvent.setup();
  const reloadSubjects = vi.fn();
  const fetch = vi.spyOn(globalThis, 'fetch');

  renderSidebar(
    { rpcTestTransport, renderInRouter },
    <SidebarView
      {...sidebarModel()}
      invalidSubject
      subjectState="error"
      reloadSubjects={reloadSubjects}
      collection={null}
    />
  );
  expect(await screen.findByText(catalogs.english.SubjectNotFound)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: catalogs.english.SubjectsLoadError }));
  expect(reloadSubjects).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
});

test('allows creating an unfiled note from an empty note list', async ({
  expect,
  renderInRouter
}) => {
  const user = userEvent.setup();
  const createNote = vi.fn();

  renderSidebar(
    { rpcTestTransport, renderInRouter },
    <SidebarView
      {...sidebarModel()}
      subjects={[biology]}
      createNote={createNote}
      collection={null}
    />
  );
  expect(await screen.findByText(catalogs.english.DashboardNoNotes)).toBeInTheDocument();
  const create = screen.getByRole('button', { name: catalogs.english.NewNote });

  expect(create).toBeEnabled();
  await user.click(create);
  expect(createNote).toHaveBeenCalledOnce();
});

test('explains subjects before the first one exists', async ({ expect, renderInRouter }) => {
  renderSidebar(
    { rpcTestTransport, renderInRouter },
    <SidebarView {...sidebarModel()} collection={null} />
  );
  expect(await screen.findByText(catalogs.english.SidebarNoSubjects)).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: catalogs.english.ChooseProject })).toHaveTextContent(
    catalogs.english.NoSubjectYet
  );
});

test('announces note loading once through the shared indicator', async ({
  expect,
  renderInRouter
}) => {
  renderSidebar(
    { rpcTestTransport, renderInRouter },
    <SidebarView {...sidebarModel()} noteState="loading" collection={null} />
  );

  expect(await screen.findByRole('status')).toHaveTextContent(catalogs.english.LoadingNotes);
  expect(screen.getAllByRole('status')).toHaveLength(1);
});

test('shows the shared search indicator while search results are pending', async ({
  expect,
  renderInRouter
}) => {
  renderSidebar(
    { rpcTestTransport, renderInRouter },
    <SidebarView {...sidebarModel()} query="biology" collection={null} />
  );

  expect(await screen.findByRole('status')).toHaveTextContent(catalogs.english.Searching);
  expect(screen.getAllByRole('status')).toHaveLength(1);
});

test('shows localized loading in the subject picker', async ({ expect, renderInRouter }) => {
  renderSidebar(
    { rpcTestTransport, renderInRouter },
    <SidebarView {...sidebarModel()} pickerOpen subjectState="loading" collection={null} />
  );

  expect(await screen.findByText(catalogs.english.LoadingSubjects)).toBeInTheDocument();
});

test('keeps a saving subject disabled with one loading announcement in the dialog', async ({
  expect,
  renderInRouter
}) => {
  renderSidebar(
    { rpcTestTransport, renderInRouter },
    <SidebarView {...sidebarModel()} newSubjectOpen creating name="Biology" collection={null} />
  );
  const dialog = await screen.findByRole('dialog');
  const saving = within(dialog).getByRole('button', { name: catalogs.english.Saving });

  expect(saving).toBeDisabled();
  expect(within(dialog).getAllByRole('status')).toHaveLength(1);
  expect(within(dialog).getByRole('status')).toHaveTextContent(catalogs.english.Saving);
});

test('does not offer note creation on unrelated pages', async ({ expect, renderInRouter }) => {
  renderSidebar(
    { rpcTestTransport, renderInRouter },
    <SidebarView
      {...sidebarModel()}
      metadata={{ title: 'Help', section: 'notes', scope: 'global' }}
      collection={null}
    />
  );

  await screen.findByRole('button', { name: catalogs.english.NewProject });
  expect(screen.queryByRole('button', { name: catalogs.english.NewNote })).not.toBeInTheDocument();
});
