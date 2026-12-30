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
  DialogTrigger,
  ErrorState,
  IconButton,
  SelectControl,
  ShortAbout,
  ShortAction,
  ShortDetails
} from '@study/ui';
import type { ReactNode } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { fileSize, partLabel, styleOptions } from './labels.ts';
import { useDeleteShort, useRedrawShort } from './shorts.queries.ts';

/** Links to what a short was made from; the page supplies them. */
export type RenderEvidence = (inputs: readonly ContentInput[]) => ReactNode;

type ShortProps = Readonly<{
  short: Short;
  renderEvidence: RenderEvidence;
  /** Told when a dialog about the short opens or closes. */
  onCoveredChange: (covered: boolean) => void;
}>;

export function ShortSummary({ short, renderEvidence, onCoveredChange }: ShortProps) {
  const { t } = useI18n();

  return (
    <ShortDetails title={short.title} part={partLabel(short, t)} note={redrawNote(short, t)}>
      <AboutShort short={short} renderEvidence={renderEvidence} onCoveredChange={onCoveredChange} />
      <DeleteShort short={short} onCoveredChange={onCoveredChange} />
    </ShortDetails>
  );
}

/** What became of drawing a short again, while its earlier video still plays. */
function redrawNote(short: Short, t: ReturnType<typeof useI18n>['t']) {
  if (short.durationMs === null) return undefined;

  if (short.status === 'rendering') return t('ShortsRedrawing');

  return short.errorKind === null ? undefined : t('ShortsRedrawFailed');
}

function AboutShort({ short, renderEvidence, onCoveredChange }: ShortProps) {
  const { t, number } = useI18n();
  const { durationMs, bytes } = short;

  return (
    <Dialog onOpenChange={onCoveredChange}>
      <DialogTrigger
        render={<ShortAction icon={<InfoIcon aria-hidden="true" />} label={t('ShortsAbout')} />}
      />
      <DialogPopup closeLabel={t('Close')}>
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

function DeleteShort({ short, onCoveredChange }: Omit<ShortProps, 'renderEvidence'>) {
  const { t } = useI18n();
  const remove = useDeleteShort();

  return (
    <Dialog onOpenChange={onCoveredChange}>
      <DialogTrigger
        render={
          <IconButton variant="ghost-muted" label={t('ShortsDelete')}>
            <DeleteIcon aria-hidden="true" />
          </IconButton>
        }
      />
      <DialogPopup size="sm" closeLabel={t('Close')}>
        <DialogHeading
          title={t('ShortsDeleteTitle', { title: short.title })}
          description={t('ShortsDeleteBody')}
        />
        {remove.isError && <ErrorState layout="inline" title={t('ShortsDeleteError')} />}
        <DialogFooter>
          <DialogDismissButton label={t('Cancel')} />
          <Button
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate({ id: short.id })}
          >
            {t('ShortsDelete')}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
