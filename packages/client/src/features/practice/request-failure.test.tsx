import { catalogs } from '@study/localization';
import { render, screen } from '@testing-library/react';

import type { AiReadiness } from '#client/lib/ai-readiness.ts';
import { test } from '#client/test/scenarios.tsx';

import { RequestFailure } from './request-failure';

const en = catalogs.english;

const failure = (readiness: AiReadiness) => (
  <RequestFailure
    title="The quiz was not created"
    cause="AiFailureAuth"
    kind="auth"
    readiness={readiness}
    retry={{ onClick: () => {} }}
  />
);

test('a failure fixed in Settings keeps its retry and drops the outdated cause', ({ expect }) => {
  const view = render(failure('ready'));

  expect(screen.getByText(en.AiFailureAuth)).toBeVisible();
  expect(screen.getByRole('button', { name: en.AiReadinessOpenSettings })).toBeEnabled();

  view.rerender(failure('setup'));
  expect(screen.queryByText('The quiz was not created')).not.toBeInTheDocument();

  view.rerender(failure('checking'));
  view.rerender(failure('ready'));
  expect(screen.getByText('The quiz was not created')).toBeVisible();
  expect(screen.getByRole('button', { name: en.Retry })).toBeEnabled();
  expect(screen.queryByText(en.AiFailureAuth)).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: en.AiReadinessOpenSettings })
  ).not.toBeInTheDocument();
});
