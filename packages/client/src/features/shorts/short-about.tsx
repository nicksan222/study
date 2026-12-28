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
  SelectControl,
  ShortAbout,
  ShortDetails
} from '@study/ui';
import type { ReactNode } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { fileSize, partLabel, styleOptions } from './labels.ts';
import { useDeleteShort, useRedrawShort } from './shorts.queries.ts';

/** Links to what a short was made from; the page supplies them. */
export type RenderEvidence = (inputs: readonly ContentInput[]) => ReactNode;

type ShortProps = { short: Short; renderEvidence: RenderEvidence };

export function ShortSummary({ short, renderEvidence }: ShortProps) {
  const { t } = useI18n();

  return (
    <ShortDetails title={short.title} part={partLabel(short, t)}>
      <AboutShort short={short} renderEvidence={renderEvidence} />
      <DeleteShort short={short} />
    </ShortDetails>
  );
}

function AboutShort({ short, renderEvidence }: ShortProps) {
  const { t, number } = useI18n();
  const { durationMs, bytes } = short;

  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button variant="outline">
            <InfoIcon aria-hidden="true" />
            {t('ShortsAbout')}
          </Button>
        }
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

function DeleteShort({ short }: { short: Short }) {
  const { t } = useI18n();
  const remove = useDeleteShort();

  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button variant="ghost">
            <DeleteIcon aria-hidden="true" />
            {t('ShortsDelete')}
          </Button>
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
