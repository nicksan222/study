import { catalogs } from '@study/localization';
import { projectSchema } from '@study/server/api';
import { screen, within } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { test } from '#client/test/scenarios.tsx';

const en = catalogs.english;

test.beforeEach(async ({ moduleMocks }) => {
  moduleMocks.use(
    vi.doMock('#client/lib/ai-readiness.ts', () => ({ useAiReadiness: () => 'setup' }))
  );
  await import('#client/app/router.ts');
});

test('explains the missing provider setup from every shorts launcher', async ({
  page,
  rpc,
  expect
}) => {
  const biology = projectSchema.parse({
    id: 1n,
    name: 'Biology',
    examOn: null,
    createdAt: 1n,
    updatedAt: 1n
  });

  rpc.given({
    'projects.list': { items: [biology], next: null },
    'projects.find': biology,
    'projects.get': biology
  });
  await page.open('/shorts?project=1');
  const main = within(await screen.findByRole('main'));

  await main.findByText(en.ShortsEmptyTitle);
  const launchers = main.getAllByRole('button', { name: en.ShortsCreate });

  for (const launcher of launchers) expect(launcher).toBeEnabled();

  await page.user.click(launchers[0]!);
  const dialog = within(await screen.findByRole('dialog', { name: en.ShortsCreate }));

  expect(dialog.getByText(en.AiReadinessSetup)).toBeVisible();
  expect(
    dialog.getByRole('button', { name: new RegExp(en.AiReadinessOpenSettings) })
  ).toBeEnabled();
  expect(dialog.getByRole('button', { name: en.PracticeGenerateStart })).toBeDisabled();
});
