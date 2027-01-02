import { sequenceNames, shortStyles } from '@study/server/api';
import type { ErrorKind, SequenceName, Short, ShortStyle } from '@study/server/api';

import { aiFailures } from '#client/lib/ai-failure.tsx';
import type { useI18n } from '#client/lib/i18n.tsx';

type I18n = ReturnType<typeof useI18n>;

const styleLabels = {
  storybook: 'ShortsStyleStorybook',
  chalkboard: 'ShortsStyleChalkboard',
  bold: 'ShortsStyleBold',
  notebook: 'ShortsStyleNotebook',
  blueprint: 'ShortsStyleBlueprint'
} as const satisfies Record<ShortStyle, string>;

const sequenceLabels = {
  explain_concept: 'ShortsSequenceExplainConcept',
  bust_myth: 'ShortsSequenceBustMyth',
  character_story: 'ShortsSequenceCharacterStory',
  compare_two: 'ShortsSequenceCompareTwo',
  step_by_step: 'ShortsSequenceStepByStep',
  exam_drill: 'ShortsSequenceExamDrill',
  full_list: 'ShortsSequenceFullList',
  picture_tour: 'ShortsSequencePictureTour'
} as const satisfies Record<SequenceName, string>;

/** Why a request for shorts was not written. */
export const shortsFailures = {
  ...aiFailures,
  cancelled: 'PracticeGenerationFailureCancelled',
  internal: 'ShortsFailureInternal',
  invalid_input: 'ShortsFailureInvalidInput',
  not_enough: 'ShortsFailureNotEnough',
  not_found: 'PracticeGenerationFailureNotFound',
  unsupported: 'ShortsFailureUnsupported'
} as const satisfies Record<ErrorKind, string>;

export const styleOptions = (t: I18n['t']) =>
  shortStyles.map((value) => ({ value, label: t(styleLabels[value]) }));

export const sequenceOptions = (t: I18n['t']) =>
  sequenceNames.map((value) => ({ value, label: t(sequenceLabels[value]) }));

export const partLabel = ({ part, parts }: Short, t: I18n['t']) =>
  parts > 1 ? t('ShortsPart', { part, parts }) : undefined;

/** What a request led to beyond what it may keep, said once after its last short. */
export const leftOutNote = ({ leftOut }: Short, { t, count }: Pick<I18n, 't' | 'count'>) =>
  leftOut > 0 ? t('ShortsLeftOut', { shorts: count('short', leftOut) }) : undefined;

export const fileSize = (bytes: number, number: I18n['number']) =>
  number(bytes / 1_000_000, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 });
