import {
  Button,
  Dialog,
  DialogBody,
  DialogDismissButton,
  DialogFooter,
  DialogFormActions,
  DialogHeading,
  DialogPopup,
  ErrorState,
  Settings
} from '@study/ui';
import { useState } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';
import { useTursoConnect, useTursoStop } from '#client/lib/storage-mode.queries.ts';
import { TursoFields } from '#client/lib/turso-fields.tsx';
import type { TursoConnection } from '#client/lib/turso-fields.tsx';

/** Connect a database, or give the connected one a new token; the server verifies it first. */
export function TursoConnectRow({ url }: { url?: string }) {
  const { t } = useI18n();
  const turso = useTursoConnect();
  const [value, setValue] = useState<TursoConnection>();
  const replacing = url !== undefined;
  const title = t(replacing ? 'StorageTursoReplaceToken' : 'StorageTurso');
  const save = () => {
    if (value && !turso.pending) turso.connect(value, () => setValue(undefined));
  };

  return (
    <Settings.Row
      title={title}
      description={t(replacing ? 'StorageTursoReplaceTokenDescription' : 'StorageTursoHelp')}
    >
      <Button
        variant="outline"
        onClick={() => {
          turso.reset();
          setValue({ url: url ?? '', token: '' });
        }}
      >
        {t(replacing ? 'StorageTursoReplaceToken' : 'StorageTursoConnect')}
      </Button>
      <Dialog
        open={Boolean(value)}
        onOpenChange={(open) => {
          if (!open) setValue(undefined);
        }}
      >
        <DialogPopup closeLabel={t('Close')}>
          <DialogHeading title={title} description={t('StorageTursoSyncHelp')} />
          <form
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <DialogBody>
              {value && (
                <TursoFields
                  value={value}
                  disabled={turso.pending}
                  onChange={setValue}
                  onSubmit={save}
                />
              )}
              {turso.failure && (
                <ErrorState title={t('ErrorStateTitle')} description={t(turso.failure)} />
              )}
            </DialogBody>
            <DialogFormActions
              cancelLabel={t('Cancel')}
              submitLabel={t(turso.pending ? 'Saving' : 'Save')}
              pending={turso.pending}
            />
          </form>
        </DialogPopup>
      </Dialog>
    </Settings.Row>
  );
}

/** Stop syncing once confirmed: the library stays here and the database keeps its copy. */
export function TursoStopRow() {
  const { t } = useI18n();
  const turso = useTursoStop();
  const [confirming, setConfirming] = useState(false);

  return (
    <Settings.Row title={t('StorageTursoStop')} description={t('StorageTursoStopDescription')}>
      <Button
        variant="outline"
        onClick={() => {
          turso.reset();
          setConfirming(true);
        }}
      >
        {t('StorageTursoStop')}
      </Button>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogPopup closeLabel={t('Close')}>
          <DialogHeading
            title={t('StorageTursoStopConfirmTitle')}
            description={t('StorageTursoStopWarning')}
          />
          {turso.failed && (
            <DialogBody>
              <ErrorState title={t('ErrorStateTitle')} description={t('StorageChoiceFailed')} />
            </DialogBody>
          )}
          <DialogFooter>
            <DialogDismissButton label={t('Cancel')} disabled={turso.pending} />
            <Button
              variant="destructive"
              aria-disabled={turso.pending}
              aria-busy={turso.pending}
              onClick={() => {
                if (!turso.pending) turso.stop(() => setConfirming(false));
              }}
            >
              {t('StorageTursoStop')}
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </Settings.Row>
  );
}
