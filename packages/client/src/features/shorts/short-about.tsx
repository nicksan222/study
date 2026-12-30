import { DeleteIcon, InfoIcon } from '@study/icons';
import type { ContentInput, Short } from '@study/server/api';
import {
  Button,
  Dialog,
  DialogBody,
  DialogDismissButton,
  DialogFooter,
  DialogHeading,
  DialogPopup,
  ErrorState,
  IconButton,
  SelectControl,
  ShortAbout,
  ShortAction,
  ShortDetails
} from '@study/ui';
import type { MouseEvent, ReactNode } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { fileSize, leftOutNote, partLabel, styleOptions } from './labels.ts';
import { useDeleteShort, useRedrawShort } from './shorts.queries.ts';

/** Links to what a short was made from; the page supplies them. */
export type RenderEvidence = (inputs: readonly ContentInput[]) => ReactNode;

export type ShortDialog = 'about' | 'delete';

/** Opens a dialog about a short from the button that asks for it. */
export type OpenShortDialog = (dialog: ShortDialog, from: HTMLElement) => void;

type ShortSummaryProps = Readonly<{ short: Short; openDialog: OpenShortDialog }>;

export function ShortSummary({ short, openDialog }: ShortSummaryProps) {
  const { t, count } = useI18n();
  const note = redrawNote(short, t) ?? leftOutNote(short, { t, count });
  const opens = (dialog: ShortDialog) => ({
    'aria-haspopup': 'dialog' as const,
    onClick: (event: MouseEvent<HTMLElement>) => openDialog(dialog, event.currentTarget)
  });

  return (
    <ShortDetails title={short.title} part={partLabel(short, t)} note={note}>
      <ShortAction
        icon={<InfoIcon aria-hidden="true" />}
        label={t('ShortsAbout')}
        {...opens('about')}
      />
      <IconButton variant="ghost-muted" label={t('ShortsDelete')} {...opens('delete')}>
        <DeleteIcon aria-hidden="true" />
      </IconButton>
    </ShortDetails>
  );
}

/** What became of drawing a short again, while its earlier video still plays. */
function redrawNote(short: Short, t: ReturnType<typeof useI18n>['t']) {
  if (short.durationMs === null) return undefined;

  if (short.status === 'rendering') return t('ShortsRedrawing');

  return short.errorKind === null ? undefined : t('ShortsRedrawFailed');
}

type DialogProps = Readonly<{
  short: Short;
  open: boolean;
  close: () => void;
  /** Where the focus goes as it closes. */
  finalFocus: () => HTMLElement | null;
}>;

export function AboutShort({
  short,
  renderEvidence,
  open,
  close,
  finalFocus
}: DialogProps & Readonly<{ renderEvidence: RenderEvidence }>) {
  const { t, number } = useI18n();
  const { durationMs, bytes } = short;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogPopup closeLabel={t('Close')} finalFocus={finalFocus}>
        <DialogHeading
          title={short.title}
          description={
            durationMs !== null && bytes !== null
              ? t('ShortsFile', {
                  length: number(Math.round(durationMs / 1000), { style: 'unit', unit: 'second' }),
                  size: fileSize(bytes, number)
                })
              : partLabel(short, t)
          }
        />
        <DialogBody>
          <ShortAbout>
            <StyleChoice short={short} />
            <section>
              <h3>{t('ShortsSpoken')}</h3>
              <p>{short.transcript}</p>
            </section>
            {short.inputs.length > 0 && (
              <section>
                <h3>{t('ShortsSources')}</h3>
                {renderEvidence(short.inputs)}
              </section>
            )}
          </ShortAbout>
        </DialogBody>
        <DialogFooter>
          <DialogDismissButton label={t('Close')} />
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function StyleChoice({ short }: { short: Short }) {
  const { t } = useI18n();
  const redraw = useRedrawShort();

  return (
    <section>
      <h3>{t('ShortsStyle')}</h3>
      <SelectControl
        label={t('ShortsStyle')}
        value={short.style}
        options={styleOptions(t)}
        disabled={redraw.isPending || short.status === 'rendering'}
        onValueChange={(style) => redraw.mutate({ id: short.id, style: style as Short['style'] })}
      />
      <p>{t('ShortsStyleHelp')}</p>
      {redraw.isError && <ErrorState layout="inline" title={t('ShortsDrawingFailed')} />}
    </section>
  );
}

export function DeleteShort({
  short,
  open,
  close,
  onDeleted,
  finalFocus
}: DialogProps & Readonly<{ onDeleted: () => void }>) {
  const { t } = useI18n();
  const remove = useDeleteShort();
  const failed = remove.isError && remove.variables.id === short.id;
  const dismiss = () => {
    // An error is not shown again when the dialog is next opened.
    remove.reset();
    close();
  };

  return (
    <Dialog open={open} onOpenChange={dismiss}>
      <DialogPopup size="sm" closeLabel={t('Close')} finalFocus={finalFocus}>
        <DialogHeading
          title={t('ShortsDeleteTitle', { title: short.title })}
          description={t('ShortsDeleteBody')}
        />
        {failed && <ErrorState layout="inline" title={t('ShortsDeleteError')} />}
        <DialogFooter>
          <DialogDismissButton label={t('Cancel')} />
          <Button
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate({ id: short.id }, { onSuccess: onDeleted })}
          >
            {t('ShortsDelete')}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
