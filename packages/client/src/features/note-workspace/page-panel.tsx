import type { NoteId } from '@study/server/api';
import { Disclosure, WorkspaceDeskSurface as Desk, RichNoteContent } from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

import { Description } from './description';
import { PageDetails } from './history';
import { NoteEditor } from './note-editor';
import { usePageAutosave } from './page-autosave.queries';
import { pageIdentity } from './page-identity';
import type { PageTarget } from './page-identity';
import { SaveRecoveryNotice, SaveStatus } from './save-recovery';

type Model = ReturnType<typeof usePageAutosave>;

export function PagePanel({ id, target }: { id: NoteId; target: PageTarget }) {
  const model = usePageAutosave(id, target);
  const { draft } = model;

  return (
    <>
      <SaveRecovery model={model} />
      <Desk.Editor>
        <NoteEditor
          targetKey={`${id}:${pageIdentity(target)}`}
          value={draft.text}
          onChange={model.setText}
          toolbarEnd={
            <>
              <SaveStatus
                pending={draft.pending}
                dirty={draft.text !== draft.savedText}
                failed={!!draft.error}
              />
              {target.kind === 'message' && (
                <>
                  <Description message={target.message} />
                  <PageDetails message={target.message} />
                </>
              )}
            </>
          }
        />
      </Desk.Editor>
    </>
  );
}

function SaveRecovery({ model }: { model: Model }) {
  const { t } = useI18n();
  const { draft } = model;

  if (draft.error === undefined) return null;

  return (
    <Desk.Recovery>
      <SaveRecoveryNotice
        conflict={!!draft.conflict}
        onAccept={model.acceptSavedVersion}
        onRetry={() => void model.save()}
      />
      {draft.conflict && (
        <Disclosure summary={<> {t('NoteSavedPage')} </>}>
          <RichNoteContent
            value={
              draft.conflict.versions.find(
                (version) => version.id === draft.conflict?.activeVersionId
              )?.text ?? ''
            }
          />
        </Disclosure>
      )}
    </Desk.Recovery>
  );
}
