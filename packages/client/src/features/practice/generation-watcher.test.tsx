import { catalogs } from '@study/localization';
import { materialGenerationSnapshotSchema } from '@study/server/api';
import type { ErrorKind, MaterialGenerationSnapshot } from '@study/server/api';
import { vi } from 'vite-plus/test';

import { closeAiSettings, useAiSettingsOpen } from '#client/lib/ai-settings-dialog.ts';
import { test } from '#client/test/scenarios.tsx';

import { GenerationWatcher } from './generation-watcher';

const en = catalogs.english;

const generation = (kind: MaterialGenerationSnapshot['kind'], errorKind: ErrorKind) =>
  materialGenerationSnapshotSchema.parse({
    id: 'watched',
    projectId: 1n,
    title: 'Cell division',
    kind,
    inputs: [{ kind: 'page', versionId: 8n }],
    cancelled: false,
    errorKind,
    resultVersionId: null
  });

function Watched({ settled }: { settled: (id: string) => void }) {
  return (
    <>
      <GenerationWatcher id="watched" settled={settled} />
      {useAiSettingsOpen() && <p>settings open</p>}
    </>
  );
}

test('a failed generation announces its real cause and opens the AI settings', async ({
  react,
  rpc,
  expect
}) => {
  const { screen, user } = react;
  const settled = vi.fn<(id: string) => void>();

  rpc.given({ 'materials.materialGeneration': generation('quiz', 'auth') });
  react.render(<Watched settled={settled} />);
  expect(await screen.findByText(en.PracticeGenerationFailedQuiz)).toBeVisible();
  expect(screen.getByText(en.AiFailureAuth)).toBeVisible();
  expect(screen.queryByText(en.QuizGenerateError)).not.toBeInTheDocument();
  expect(settled).toHaveBeenCalledExactlyOnceWith('watched');
  await user.click(screen.getByRole('button', { name: en.AiReadinessOpenSettings }));
  expect(await screen.findByText('settings open')).toBeVisible();
  react.act(() => closeAiSettings());
});

test('a failure that settings cannot fix is announced without them', async ({
  react,
  rpc,
  expect
}) => {
  const { screen } = react;

  rpc.given({ 'materials.materialGeneration': generation('flashcards', 'not_enough') });
  react.render(<Watched settled={() => {}} />);
  expect(await screen.findByText(en.PracticeGenerationFailedFlashcards)).toBeVisible();
  expect(screen.getByText(en.PracticeGenerationFailureNotEnough)).toBeVisible();
  expect(screen.queryByRole('button', { name: en.AiReadinessOpenSettings })).toBeNull();
});
