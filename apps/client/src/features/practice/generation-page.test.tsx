import { materialGenerationSnapshotSchema, projectIdSchema } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';
import { Schema } from 'effect';

const project = Schema.decodeUnknownSync(projectIdSchema)(3n);

const generation = (errorKind: 'invalid_input' | null) =>
  Schema.decodeUnknownSync(materialGenerationSnapshotSchema)({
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

const path = `/practice/generations/cards-request?project=${project}`;

test.unit.stable.for(['english', 'italian'] as const)(
  'shows a running generation with its stop action in %s',
  async (locale, { page, expect, screen, within }) => {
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

test.unit.stable.for(['english', 'italian'] as const)(
  'offers retry and dismissal after a failed generation in %s',
  async (locale, { page, expect, screen, within }) => {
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
