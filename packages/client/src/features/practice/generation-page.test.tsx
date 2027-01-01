import { catalogs } from '@study/localization';
import {
  defaultQuizSettings,
  materialGenerationSnapshotSchema,
  projectIdSchema,
  StudyError
} from '@study/server/api';
import type { ErrorKind } from '@study/server/api';
import { screen, waitFor, within } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

const project = projectIdSchema.parse(3n);

const generation = (errorKind: ErrorKind | null) =>
  materialGenerationSnapshotSchema.parse({
    id: 'cards-request',
    projectId: project,
    title: 'Membrane transport',
    kind: 'flashcards',
    inputs: [
      { kind: 'page', versionId: 8n },
      { kind: 'page', versionId: 9n }
    ],
    cancelled: false,
    errorKind,
    resultVersionId: null
  });

const path = `/projects/${project}/practice/generations/cards-request`;

test.for(['english', 'italian'] as const)(
  'shows a running generation with its stop action in %s',
  async (locale, { page, expect }) => {
    const copy = catalogs[locale];

    await page.open(path, {
      locale,
      values: { 'materials.materialGeneration': generation(null) }
    });
    const main = within(await screen.findByRole('main'));

    expect(
      await main.findByRole('heading', {
        name: copy.PracticeGenerationDetailsTitle.replace('{title}', 'Membrane transport').replace(
          '{kind}',
          copy.PracticeGenerationKindFlashcards
        )
      })
    ).toBeVisible();
    expect(main.getByRole('button', { name: copy.PracticeGenerationStopAction })).toBeEnabled();
  }
);

test.for(['english', 'italian'] as const)(
  'offers retry and dismissal after a failed generation in %s',
  async (locale, { page, expect }) => {
    const copy = catalogs[locale];

    await page.open(path, {
      locale,
      values: { 'materials.materialGeneration': generation('invalid_input') }
    });
    const main = within(await screen.findByRole('main'));

    expect(
      await main.findByRole('heading', { name: copy.PracticeGenerationFailedFlashcards })
    ).toBeVisible();
    expect(
      main.getByText(
        `${copy.PracticeGenerationFailureInvalidInput} ${copy.PracticeGenerationFailedKept}`
      )
    ).toBeVisible();
    expect(main.queryByText('invalid_input')).not.toBeInTheDocument();
    expect(main.getByRole('button', { name: copy.PracticeGenerationRetryAction })).toBeEnabled();
    expect(main.getByRole('button', { name: copy.PracticeGenerationDismiss })).toBeEnabled();
  }
);

const kept = (copy: (typeof catalogs)['english' | 'italian'], reason: string) =>
  `${reason} ${copy.PracticeGenerationFailedKept}`;

test.for([
  ['english', 'auth', 'AiFailureAuth'],
  ['italian', 'auth', 'AiFailureAuth'],
  ['english', 'config', 'AiFailureConfig'],
  ['english', 'model_unavailable', 'AiFailureModelUnavailable'],
  ['english', 'rate_limited', 'AiFailureRateLimited']
] as const)(
  'the %s page names the %s failure and opens the AI settings over it',
  async ([locale, kind, reason], { page, expect }) => {
    const copy = catalogs[locale];
    const view = await page.open(path, {
      locale,
      values: { 'materials.materialGeneration': generation(kind) }
    });
    const main = within(await screen.findByRole('main'));

    expect(await main.findByText(kept(copy, copy[reason]))).toBeVisible();
    expect(main.getByRole('button', { name: copy.PracticeGenerationRetryAction })).toBeEnabled();
    await page.user.click(main.getByRole('button', { name: copy.AiReadinessOpenSettings }));
    expect(await screen.findByRole('dialog', { name: copy.Settings })).toBeVisible();
    expect(view.router.state.location.pathname).toContain('cards-request');
    await page.user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: copy.Settings })).not.toBeInTheDocument()
    );
    expect(main.getByRole('button', { name: copy.PracticeGenerationRetryAction })).toBeVisible();
  }
);

test.for(['english', 'italian'] as const)(
  'too little new practice leads to another request instead of the same setup in %s',
  async (locale, { page, expect }) => {
    const copy = catalogs[locale];

    await page.open(path, {
      locale,
      values: {
        'materials.materialGeneration': generation('not_enough'),
        'settings.quizSettings': defaultQuizSettings
      }
    });
    const main = within(await screen.findByRole('main'));

    expect(await main.findByText(copy.PracticeGenerationFailureNotEnough)).toBeVisible();
    expect(
      main
        .getAllByRole('button')
        .map((button) => button.textContent)
        .filter((label) => label !== '')
    ).toStrictEqual([
      copy.PracticeGenerate,
      copy.PracticeGenerationRetryAction,
      copy.PracticeGenerationDismiss
    ]);
    await page.user.click(main.getByRole('button', { name: copy.PracticeGenerate }));
    expect(await screen.findByRole('dialog', { name: copy.PracticeGenerate })).toBeVisible();
  }
);

test('a connection failure offers the retry without the settings', async ({ page, expect }) => {
  const copy = catalogs.english;

  await page.open(path, { values: { 'materials.materialGeneration': generation('transient') } });
  const main = within(await screen.findByRole('main'));

  expect(await main.findByText(kept(copy, copy.AiFailureTransient))).toBeVisible();
  expect(
    main.queryByRole('button', { name: copy.AiReadinessOpenSettings })
  ).not.toBeInTheDocument();
});

test('a refused retry says why on the failed page and leads to the settings', async ({
  page,
  rpc,
  expect
}) => {
  const copy = catalogs.english;

  rpc.handle({
    'materials.retryMaterialGeneration': () =>
      Promise.reject(new StudyError('auth', 'Connect an account')),
    'workflows.executions': () => ({ items: [], next: null })
  });
  await page.open(path, { values: { 'materials.materialGeneration': generation('transient') } });
  const main = within(await screen.findByRole('main'));

  await page.user.click(
    await main.findByRole('button', { name: copy.PracticeGenerationRetryAction })
  );
  expect(
    await main.findByText(
      kept(copy, `${copy.PracticeGenerationRetryRefused} ${copy.AiFailureAuth}`)
    )
  ).toBeVisible();
  expect(main.getByRole('button', { name: copy.AiReadinessOpenSettings })).toBeEnabled();
  expect(main.getByRole('button', { name: copy.PracticeGenerationRetryAction })).toBeEnabled();
});

test('a retry refused for a missing source names it and promises nothing was kept', async ({
  page,
  rpc,
  expect
}) => {
  const copy = catalogs.english;

  rpc.handle({
    'materials.retryMaterialGeneration': () =>
      Promise.reject(new StudyError('not_found', 'Source is missing')),
    'workflows.executions': () => ({ items: [], next: null })
  });
  await page.open(path, { values: { 'materials.materialGeneration': generation('transient') } });
  const main = within(await screen.findByRole('main'));

  await page.user.click(
    await main.findByRole('button', { name: copy.PracticeGenerationRetryAction })
  );
  expect(
    await main.findByText(
      `${copy.PracticeGenerationRetryRefused} ${copy.PracticeGenerationFailureNotFound}`
    )
  ).toBeVisible();
  expect(main.queryByText(/your settings are kept/)).not.toBeInTheDocument();
});

test('a retry refused for a lost connection is forgotten once the account reconnects', async ({
  page,
  rpc,
  expect
}) => {
  const copy = catalogs.english;
  const refused = kept(copy, `${copy.PracticeGenerationRetryRefused} ${copy.AiFailureAuth}`);

  rpc.handle({
    'materials.retryMaterialGeneration': () =>
      Promise.reject(new StudyError('auth', 'Connect an account')),
    'workflows.executions': () => ({ items: [], next: null })
  });
  await page.open(path, { values: { 'materials.materialGeneration': generation('transient') } });
  const main = within(await screen.findByRole('main'));
  const retry = () => main.getByRole('button', { name: copy.PracticeGenerationRetryAction });

  await main.findByRole('button', { name: copy.PracticeGenerationRetryAction });
  await page.user.click(retry());
  expect(await main.findByText(refused)).toBeVisible();

  await rpc.update({ 'auth.status': { signedIn: true, email: null, sharing: true } });
  expect(await main.findByText(kept(copy, copy.AiFailureTransient))).toBeVisible();
  expect(
    main.queryByRole('button', { name: copy.AiReadinessOpenSettings })
  ).not.toBeInTheDocument();

  await page.user.click(retry());
  expect(await main.findByText(refused)).toBeVisible();
});

test('an unconfirmed retry and a failed dismissal stay visible on the failed page', async ({
  page,
  rpc,
  expect
}) => {
  const copy = catalogs.english;
  const offline = () => Promise.reject(new StudyError('transient', 'Offline'));

  rpc.handle({
    'materials.retryMaterialGeneration': offline,
    'materials.cancelMaterialGeneration': offline,
    'workflows.executions': () => ({ items: [], next: null })
  });
  await page.open(path, {
    values: { 'materials.materialGeneration': generation('invalid_input') }
  });
  const main = within(await screen.findByRole('main'));
  const reason = kept(copy, copy.PracticeGenerationFailureInvalidInput);

  await page.user.click(
    await main.findByRole('button', { name: copy.PracticeGenerationRetryAction })
  );
  const unconfirmed = await main.findByRole('alert', { name: copy.PracticeGenerationRetryError });

  expect(within(unconfirmed).getByText(copy.PracticeGenerationRetryErrorDescription)).toBeVisible();
  expect(main.getByText(reason)).toBeVisible();

  await page.user.click(main.getByRole('button', { name: copy.PracticeGenerationDismiss }));
  expect(
    await main.findByRole('alert', { name: copy.PracticeGenerationDismissError })
  ).toBeVisible();
  expect(
    main.queryByRole('alert', { name: copy.PracticeGenerationRetryError })
  ).not.toBeInTheDocument();
  expect(main.getByText(reason)).toBeVisible();
});
