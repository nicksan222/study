import { Button, StateMessage } from '@study/ui';
import { useContext } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { NewSubjectContext } from './new-subject';

/** Invites the first subject when the workspace has none. */
export function SubjectsEmpty() {
  const { t } = useI18n();
  const dialog = useContext(NewSubjectContext);

  return (
    <StateMessage
      placement="page"
      tone="empty"
      art="note"
      title={t('SubjectsEmptyTitle')}
      body={t('SubjectsEmptyBody')}
      actions={
        <Button disabled={!dialog} onClick={() => dialog?.setOpen(true)}>
          {t('NewProject')}
        </Button>
      }
    />
  );
}
