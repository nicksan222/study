import { automaticProjectIcon } from '@study/contracts';
import type { ProjectId } from '@study/contracts';
import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../../../server/test/testing/create-test-app.ts';
import type { TestApp } from '../../../../server/test/testing/create-test-app.ts';
import { createRpcTransport } from './client.ts';
import { RpcProvider, rpc } from './rpc.ts';
import { createRpcScenario } from './testing.tsx';

function Projects() {
  const projects = rpc.projects.list.useQuery({ limit: 50 });
  const create = rpc.projects.create.useMutation();

  return (
    <>
      <ul aria-label="projects">
        {projects.data?.items.map((project) => (
          <li key={String(project.id)}>{project.name}</li>
        ))}
      </ul>
      <button type="button" onClick={() => void create.mutate({ name: 'Biology' })}>
        create
      </button>
      <output>{create.status}</output>
    </>
  );
}

let app: TestApp | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

test('a live list shows a project created through a mutation on the real server', async () => {
  const server = await createTestApp({ allowedOrigins: [window.location.origin] });

  app = server;
  const transport = createRpcTransport({ url: () => server.url });
  const wrapper = ({ children }: { readonly children: ReactNode }) => (
    <RpcProvider transport={transport}>{children}</RpcProvider>
  );

  await server.client.projects.create({ name: 'Algebra' });
  render(<Projects />, { wrapper });

  await screen.findByText('Algebra');
  expect(screen.queryByText('Biology')).toBeNull();

  await act(async () => screen.getByRole('button', { name: 'create' }).click());

  await screen.findByText('Biology');
  expect(screen.getByRole('status').textContent).toBe('success');
  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Biology',
    'Algebra'
  ]);
});

test('the scenario transport refreshes live reads after a mutation', async () => {
  const scenario = createRpcScenario();
  const names: string[] = [];

  scenario.handle({
    'projects.list': () => ({
      items: names.map((name, index) => ({
        id: BigInt(index + 1) as ProjectId,
        name,
        icon: automaticProjectIcon,
        examOn: null,
        createdAt: 0n,
        updatedAt: 0n
      })),
      next: null
    }),
    'projects.create': ({ name }) => {
      names.unshift(name);

      return {
        id: BigInt(names.length) as ProjectId,
        name,
        icon: automaticProjectIcon,
        examOn: null,
        createdAt: 0n,
        updatedAt: 0n
      };
    }
  });
  render(<Projects />, { wrapper: scenario.wrapper });

  await act(async () => screen.getByRole('button', { name: 'create' }).click());

  await screen.findByText('Biology');
  scenario.verify();
});
