import { catalogs } from '@study/localization';
import { projectIdSchema } from '@study/server/api';
import type { ShortRequest } from '@study/server/api';
import { screen } from '@testing-library/react';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import { ShortsSidebarEntry } from './sidebar-entry.tsx';

const project = projectIdSchema.parse(1n);

const request: ShortRequest = {
  id: 'request-1',
  projectId: project,
  topic: 'The Moon',
  inputs: [],
  style: 'storybook',
  status: 'writing',
  errorKind: null,
  createdAt: 1n
};

test.for([
  { status: 'writing', errorKind: null, description: catalogs.english.ShortsWriting },
  { status: 'failed', errorKind: 'auth', description: catalogs.english.ShortsWritingFailed }
] as const)(
  'says a first request is $status',
  async ({ status, errorKind, description }, { expect, renderInRouter }) => {
    const fixture = rpcTestTransport(async (tag) =>
      tag === 'shorts.list' ? { items: [], next: null } : [{ ...request, status, errorKind }]
    );

    renderInRouter(
      <fixture.wrapper>
        <ShortsSidebarEntry project={project} />
      </fixture.wrapper>
    );

    expect(await screen.findByText(description)).toBeVisible();
  }
);
