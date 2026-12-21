import { ImportNoteIcon, UploadIcon } from '@study/icons';
import type { StaticMessageKey } from '@study/localization';
import type { ProjectId } from '@study/server/api';
import {
  Dialog,
  DialogBody,
  DialogFormActions,
  DialogHeading,
  DialogPopup,
  ErrorState,
  Field,
  FileDropZone,
  IconButton,
  Input,
  Spinner,
  StatusMessage,
  Toggle,
  ToggleGroup
} from '@study/ui';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { orpc, toStudyError } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

/** File types the server has an import strategy for; anything else is refused there too. */
const importableFiles = '.docx,.md,.markdown,.txt,.text,.html,.htm';

/** Mirrors the server's limit so an oversized file is refused before it is uploaded. */
const maxImportBytes = 16 * 1024 * 1024;

type Mode = 'file' | 'link';

type ImportRequest = { kind: 'file'; file: File } | { kind: 'url'; url: string };

/** The sidebar's Notes action: opens the import dialog for the current subject. */
export function ImportNoteAction({
  project,
  disabled
}: {
  project?: ProjectId;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <>
      <IconButton
        size="icon-sm"
        variant="ghost-muted"
        label={t('ImportNote')}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <ImportNoteIcon aria-hidden="true" />
      </IconButton>
      <ImportNoteDialog open={open} onOpenChange={setOpen} project={project} />
    </>
  );
}

/** Imports a document or a web page as a new note, then opens it. */
export function ImportNoteDialog({
  open,
  onOpenChange,
  project
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project?: ProjectId;
}) {
  const { t } = useI18n();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup closeLabel={t('Close')}>
        <DialogHeading title={t('ImportNote')} description={t('ImportNoteDescription')} />
        {open && <ImportNoteForm project={project} onImported={() => onOpenChange(false)} />}
      </DialogPopup>
    </Dialog>
  );
}

function ImportNoteForm({ project, onImported }: { project?: ProjectId; onImported: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>('file');
  const [url, setUrl] = useState('');
  const [problem, setProblem] = useState<StaticMessageKey>();
  const importing = useMutation({
    mutationFn: async (request: ImportRequest) =>
      request.kind === 'file'
        ? orpc.notes.importNote.call({
            kind: 'file',
            project,
            name: request.file.name,
            bytes: new Uint8Array(await request.file.arrayBuffer())
          })
        : orpc.notes.importNote.call({ kind: 'url', project, url: request.url }),
    onMutate: () => setProblem(undefined),
    onSuccess: async (note) => {
      onImported();
      await navigate({
        to: '/notes/$noteId',
        params: { noteId: note.id },
        search: project ? { project: String(project) } : {}
      });
    },
    onError: (error, request) => setProblem(importProblem(error, request.kind))
  });
  const pending = importing.isPending;

  function importFile(file: File) {
    if (file.size > maxImportBytes) return setProblem('ImportNoteTooLarge');

    importing.mutate({ kind: 'file', file });
  }

  function importLink() {
    const address = url.trim();

    if (!isWebAddress(address)) return setProblem('ImportNoteInvalidLink');

    importing.mutate({ kind: 'url', url: address });
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();

        if (!pending && mode === 'link') importLink();
      }}
    >
      <DialogBody>
        <ToggleGroup
          aria-label={t('ImportNoteMode')}
          value={[mode]}
          disabled={pending}
          onValueChange={(values) => {
            const next = values[0];

            if (next === 'file' || next === 'link') {
              setMode(next);
              setProblem(undefined);
            }
          }}
        >
          <Toggle value="file">{t('ImportNoteFromFile')}</Toggle>
          <Toggle value="link">{t('ImportNoteFromLink')}</Toggle>
        </ToggleGroup>
        {mode === 'file' ? (
          <FileDropZone
            accept={importableFiles}
            disabled={pending}
            icon={pending ? <Spinner label={t('ImportNoteImporting')} /> : <UploadIcon />}
            label={t(pending ? 'ImportNoteImporting' : 'ImportNoteChooseFile')}
            hint={t('ImportNoteFileTypes')}
            onFile={importFile}
          />
        ) : (
          <Field label={t('ImportNoteLink')} htmlFor="import-note-url">
            <Input
              id="import-note-url"
              type="url"
              inputMode="url"
              size="lg"
              placeholder="https://"
              value={url}
              disabled={pending}
              aria-invalid={problem === 'ImportNoteInvalidLink' || undefined}
              onValueChange={(value) => {
                setUrl(value);

                if (problem === 'ImportNoteInvalidLink') setProblem(undefined);
              }}
            />
            <StatusMessage variant="hint">{t('ImportNoteLinkHint')}</StatusMessage>
          </Field>
        )}
        {problem && <ErrorState layout="compact" title={t(problem)} />}
      </DialogBody>
      {mode === 'link' && (
        <DialogFormActions
          cancelLabel={t('Cancel')}
          submitLabel={t(pending ? 'ImportNoteImporting' : 'ImportNoteSubmit')}
          pending={pending}
          disabled={!url.trim()}
        />
      )}
    </form>
  );
}

function isWebAddress(value: string) {
  if (!URL.canParse(value)) return false;

  const { protocol } = new URL(value);

  return protocol === 'http:' || protocol === 'https:';
}

/** Names what the person can do about a refused import; the server's reason picks the message. */
function importProblem(cause: unknown, source: ImportRequest['kind']): StaticMessageKey {
  const error = toStudyError(cause);

  switch (error.reason) {
    case 'note_import.unsupported_format':
      return 'ImportNoteUnsupported';
    case 'note_import.empty':
      return 'ImportNoteEmpty';
    case 'note_import.too_large':
      return 'ImportNoteTooLarge';
  }

  if (error.kind === 'unsupported') return 'ImportNoteUnsupported';

  if (
    source === 'url' &&
    (error.kind === 'invalid_input' ||
      error.kind === 'not_found' ||
      error.kind === 'transient' ||
      error.kind === 'rate_limited')
  )
    return 'ImportNoteUnreachable';

  return 'ImportNoteFailed';
}
