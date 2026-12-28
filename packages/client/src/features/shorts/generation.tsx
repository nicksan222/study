import type { ContentInput, ProjectId, SequenceName, ShortStyle } from '@study/server/api';
import { Input, Label, SelectControl } from '@study/ui';
import { useState } from 'react';

import { useNarratorMissing } from '#client/features/voice/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { sequenceOptions, styleOptions } from './labels.ts';
import { useCreateShorts, useShortsAvailability } from './shorts.queries.ts';

const TOPIC_LIMIT = 4000;

const ANY_SEQUENCE = 'any';

/** The draft behind the shorts choice of the practice dialog. */
export function useShortsGeneration(accepted: () => void) {
  const [topic, setTopic] = useState('');
  const [style, setStyle] = useState<ShortStyle>('storybook');
  const [sequence, setSequence] = useState<SequenceName>();
  const availability = useShortsAvailability();
  const silent = useNarratorMissing();
  const create = useCreateShorts();

  return {
    topic,
    setTopic,
    style,
    setStyle,
    sequence,
    setSequence,
    silent,
    unavailable: availability.data?.available === false,
    ready: availability.data?.available === true && topic.trim() !== '',
    isPending: create.isPending,
    isError: create.isError,
    start: (projectId: ProjectId, inputs: ContentInput[]) =>
      create.mutate(
        { topic: topic.trim(), inputs, style, sequence, projectId },
        { onSuccess: accepted }
      )
  };
}

type ShortsGeneration = ReturnType<typeof useShortsGeneration>;

export function ShortsGenerationFields({
  shorts,
  disabled
}: {
  shorts: ShortsGeneration;
  disabled: boolean;
}) {
  const { t } = useI18n();

  return (
    <>
      <Label>
        {t('ShortsTopic')}
        <Input
          value={shorts.topic}
          maxLength={TOPIC_LIMIT}
          placeholder={t('ShortsTopicPlaceholder')}
          disabled={disabled}
          onChange={(event) => shorts.setTopic(event.target.value)}
        />
      </Label>
      <SelectControl
        label={t('ShortsStyle')}
        value={shorts.style}
        options={styleOptions(t)}
        disabled={disabled}
        onValueChange={(style) => shorts.setStyle(style as ShortStyle)}
      />
      <SelectControl
        label={t('ShortsSequence')}
        value={shorts.sequence ?? ANY_SEQUENCE}
        options={[{ value: ANY_SEQUENCE, label: t('ShortsSequenceAny') }, ...sequenceOptions(t)]}
        disabled={disabled}
        onValueChange={(value) =>
          shorts.setSequence(value === ANY_SEQUENCE ? undefined : (value as SequenceName))
        }
      />
    </>
  );
}
