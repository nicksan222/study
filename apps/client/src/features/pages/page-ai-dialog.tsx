import type { ProjectId, Page } from '@study/contracts';
import { Button, DialogFooter } from '@study/ui';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';
import { projectSearch } from '#client/lib/navigation/search-project.ts';
import { usePromiseMutation } from '#client/lib/study-client/promise-mutation.ts';

import { ContentReadError } from '../document-presentation';
import type { SelectedNote } from '../note-workspace';
import { NotePicker } from './note-picker';
import { PageActionDialog } from './page-action-dialog';
import { attachPageToNote } from './page-context.queries';

export function PageAiDialog({
  page,
  project,
  onClose
}: {
  page: Page;
  project?: ProjectId;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [selected, setSelected] = useState<SelectedNote[]>([]);
  const mutation = usePromiseMutation(async (input: Parameters<typeof attachPageToNote>[0]) => {
    await attachPageToNote(input);
    await navigate({
      to: '/notes/$noteId',
      params: { noteId: input.noteId },
      search: projectSearch(project)
    });
    onClose();
  });

  return (
    <PageActionDialog
      pending={mutation.isPending}
      onClose={onClose}
      title={t('PageAskAI')}
      description={t('PageAskAIHelp')}
    >
      <NotePicker
        project={project}
        selected={selected}
        onChange={(notes) => setSelected(notes.slice(-1))}
      />
      {mutation.error && <ContentReadError error={mutation.error} />}
      <DialogFooter>
        <Button
          disabled={!selected[0] || !page.headVersionId || mutation.isPending}
          onClick={() => {
            if (selected[0] && page.headVersionId)
              void mutation.mutate({
                pageId: page.id,
                versionId: page.headVersionId,
                noteId: selected[0].id
              });
          }}
        >
          {t('PageOpenAI')}
        </Button>
      </DialogFooter>
    </PageActionDialog>
  );
}
