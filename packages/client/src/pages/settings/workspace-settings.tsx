import { InfoIcon } from '@study/icons';
import type { StaticMessageKey } from '@study/localization';
import type { WorkspacePreferences } from '@study/server/api';
import { Loading, Notice, NoticeAction, RetryButton, Settings } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';

import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { validSettingsNumber, isPersistedNumberDraft } from '#client/lib/settings-autosave.ts';
import { useWorkspacePreferenceControls } from '#client/lib/workspace-preferences.queries.ts';

import { unsavedSettingDetail } from './unsaved-setting.ts';
import type { SavedSettingValue } from './unsaved-setting.ts';

const PreferenceContext = createContext<{
  data: WorkspacePreferences;
  mutation: ReturnType<typeof useWorkspacePreferenceControls>['mutation'];
} | null>(null);

type BooleanField =
  | 'spellcheck'
  | 'autoTitleNotes'
  | 'autoAnswerQuestions'
  | 'sidebarCompactNavigation'
  | 'expandPages';

type NumberField = 'autosaveIntervalSeconds' | 'editorFontSize' | 'readerFontSize';

type SelectField =
  | 'defaultExportFormat'
  | 'textConversionMode'
  | 'defaultAiDetail'
  | 'sidebarDensity'
  | 'sidebarTimeFormat';

const preferenceTitles: Record<keyof WorkspacePreferences, StaticMessageKey> = {
  autosaveIntervalSeconds: 'WorkspaceAutosave',
  editorFontSize: 'WorkspaceEditorFont',
  readerFontSize: 'WorkspaceReaderFont',
  spellcheck: 'WorkspaceSpellcheck',
  expandPages: 'WorkspaceExpandPages',
  autoTitleNotes: 'WorkspaceAutoTitles',
  autoAnswerQuestions: 'WorkspaceAutoAnswerQuestions',
  sidebarCompactNavigation: 'SidebarCompactNavigation',
  sidebarDensity: 'WorkspaceDensity',
  sidebarTimeFormat: 'WorkspaceTimeFormat',
  defaultExportFormat: 'WorkspaceExportFormat',
  defaultAiDetail: 'WorkspaceAiDetail',
  textConversionMode: 'WorkspaceConversionMode',
  textConversionStrategy: 'WorkspaceConversionStrategy'
};

const numberUnits: Record<NumberField, 'second' | 'pixel'> = {
  autosaveIntervalSeconds: 'second',
  editorFontSize: 'pixel',
  readerFontSize: 'pixel'
};

const selectOptions: {
  [K in SelectField]: readonly { value: WorkspacePreferences[K]; label: StaticMessageKey }[];
} = {
  sidebarDensity: [
    { value: 'comfortable', label: 'WorkspaceComfortable' },
    { value: 'compact', label: 'WorkspaceCompact' }
  ],
  sidebarTimeFormat: [
    { value: 'relative', label: 'WorkspaceRelativeTime' },
    { value: 'absolute', label: 'WorkspaceAbsoluteTime' }
  ],
  defaultExportFormat: [
    { value: 'aid_json', label: 'ExportAidJson' },
    { value: 'csv', label: 'ExportCsv' }
  ],
  defaultAiDetail: [
    { value: 'brief', label: 'NoteDetailBrief' },
    { value: 'balanced', label: 'NoteDetailBalanced' },
    { value: 'detailed', label: 'NoteDetailDetailed' }
  ],
  textConversionMode: [
    { value: 'manual', label: 'WorkspaceConversionManual' },
    { value: 'automatic', label: 'WorkspaceConversionAutomatic' }
  ]
};

/** Describes the persisted value of a preference whose latest change failed to save. */
function savedPreference(
  data: WorkspacePreferences,
  field: keyof WorkspacePreferences
): SavedSettingValue {
  if (field in numberUnits) {
    const number = field as NumberField;

    return { kind: 'count', unit: numberUnits[number], value: data[number] };
  }

  const value = data[field];

  if (typeof value === 'boolean') return { kind: 'switch', value };

  const label = (
    selectOptions[field as SelectField] as
      | readonly { value: unknown; label: StaticMessageKey }[]
      | undefined
  )?.find((option) => option.value === value)?.label;

  return label ? { kind: 'choice', label } : { kind: 'unknown' };
}

function useControls() {
  const model = useContext(PreferenceContext);

  if (!model) throw new Error('Workspace preference controls require their settings section');

  return model;
}

/** Shares persisted preferences and failure recovery across a settings section. */
function PreferenceSection({
  title,
  description,
  notice,
  children
}: {
  title: StaticMessageKey;
  description: StaticMessageKey;
  notice?: ReactNode;
  children: ReactNode;
}) {
  const localization = useI18n();
  const { t } = localization;
  const { query, mutation } = useWorkspacePreferenceControls();
  const unsaved = query.data && !query.error ? mutation.failedFields[0] : undefined;

  return (
    <Settings.Section title={t(title)} busy={mutation.isPending}>
      <Settings.Intro>{t(description)}</Settings.Intro>
      {notice}
      {unsaved && query.data ? (
        <Settings.Status
          title={t('SettingUnsavedTitle')}
          action={<RetryButton onClick={mutation.reset} label={t('SettingUnsavedRetry')} />}
        >
          {unsavedSettingDetail(
            localization,
            t(preferenceTitles[unsaved]),
            savedPreference(query.data, unsaved)
          )}
        </Settings.Status>
      ) : (
        (query.error || mutation.error) && (
          <Settings.Status
            action={
              <RetryButton
                size="sm"
                variant="outline"
                onClick={() => {
                  mutation.reset();
                  void query.refetch();
                }}
                label={t('Retry')}
              />
            }
          >
            {t('WorkspaceSettingsFailed')}
          </Settings.Status>
        )
      )}
      {query.isPending && <Settings.Skeleton label={t('LoadingSettings')} />}
      {query.data && (
        <PreferenceContext value={{ data: query.data, mutation }}>
          <Settings.Group>{children}</Settings.Group>
        </PreferenceContext>
      )}
    </Settings.Section>
  );
}

/** Saves one switch while preserving unrelated preferences from other windows. */
function PreferenceToggle({
  field,
  description
}: {
  field: BooleanField;
  description: StaticMessageKey;
}) {
  const { t } = useI18n();
  const { data, mutation } = useControls();

  return (
    <Settings.ToggleRow
      title={t(preferenceTitles[field])}
      description={t(description)}
      checked={data[field]}
      disabled={mutation.isPending}
      onCheckedChange={(value) => mutation.mutate({ [field]: value })}
    />
  );
}

/** Keeps a rejected numeric draft editable and clears it only after a confirmed save. */
function PreferenceNumber({
  field,
  description,
  min,
  max
}: {
  field: NumberField;
  description: StaticMessageKey;
  min: number;
  max: number;
}) {
  const { t } = useI18n();
  const { data, mutation } = useControls();
  const [draft, setDraft] = useState<string>();

  if (!mutation.isPending && !mutation.error && isPersistedNumberDraft(draft, data[field]))
    setDraft(undefined);

  const value = draft ?? String(data[field]);
  const valid = validSettingsNumber(value, min, max);

  return (
    <Settings.NumberRow
      title={t(preferenceTitles[field])}
      description={t(description)}
      min={min}
      max={max}
      value={value}
      onValueChange={(value) => {
        setDraft(value);

        if (validSettingsNumber(value, min, max)) mutation.mutate({ [field]: Number(value) });
      }}
      error={valid ? undefined : t('WorkspaceNumberValidation')}
      invalid={mutation.failedFields.includes(field)}
    />
  );
}

/** Maps select values through the allowed typed options before saving them. */
function PreferenceSelect<K extends SelectField>({
  field,
  description
}: {
  field: K;
  description: StaticMessageKey;
}) {
  const { t } = useI18n();
  const { data, mutation } = useControls();
  const options = selectOptions[field] as readonly {
    value: WorkspacePreferences[K];
    label: StaticMessageKey;
  }[];

  return (
    <Settings.SelectRow
      title={t(preferenceTitles[field])}
      description={t(description)}
      value={data[field]}
      disabled={mutation.isPending}
      options={options.map((item) => ({ value: item.value, label: t(item.label) }))}
      onValueChange={(value) => {
        const option = options.find((item) => item.value === value);

        if (option) mutation.mutate({ [field]: option.value });
      }}
    />
  );
}

export function WritingSettings() {
  return (
    <PreferenceSection title="WorkspaceWritingTitle" description="WorkspaceWritingDescription">
      <PreferenceNumber
        field="autosaveIntervalSeconds"
        description="WorkspaceAutosaveHelp"
        min={1}
        max={30}
      />
      <PreferenceNumber
        field="editorFontSize"
        description="WorkspaceEditorFontHelp"
        min={14}
        max={24}
      />
      <PreferenceToggle field="spellcheck" description="WorkspaceSpellcheckHelp" />
      <PreferenceToggle field="expandPages" description="WorkspaceExpandPagesHelp" />
    </PreferenceSection>
  );
}

export function SidebarDisplaySettings() {
  return (
    <PreferenceSection title="WorkspaceSidebarTitle" description="WorkspaceSidebarDescription">
      <PreferenceSelect field="sidebarDensity" description="WorkspaceDensityHelp" />
      <PreferenceSelect field="sidebarTimeFormat" description="WorkspaceTimeFormatHelp" />
      <PreferenceToggle
        field="sidebarCompactNavigation"
        description="SidebarCompactNavigationHelp"
      />
    </PreferenceSection>
  );
}

export function ReadingSettings() {
  return (
    <PreferenceSection title="WorkspaceReadingTitle" description="WorkspaceReadingDescription">
      <PreferenceNumber
        field="readerFontSize"
        description="WorkspaceReaderFontHelp"
        min={14}
        max={24}
      />
      <PreferenceSelect field="defaultExportFormat" description="WorkspaceExportFormatHelp" />
    </PreferenceSection>
  );
}

/** Groups writing behavior with automatic conversion and provider preferences. */
export function AiWritingSettings({ onOpenModels }: { onOpenModels?: () => void }) {
  return (
    <PreferenceSection
      title="WorkspaceAiTitle"
      description="WorkspaceAiDescription"
      notice={<ProviderNeeded onOpenModels={onOpenModels} />}
    >
      <PreferenceSelect field="defaultAiDetail" description="WorkspaceAiDetailHelp" />
      <PreferenceSelect field="textConversionMode" description="WorkspaceConversionModeHelp" />
      <ConversionStrategySetting />
      <PreferenceToggle
        field="autoAnswerQuestions"
        description="WorkspaceAutoAnswerQuestionsHelp"
      />
      <PreferenceToggle field="autoTitleNotes" description="WorkspaceAutoTitlesHelp" />
    </PreferenceSection>
  );
}

/** The switches stay on without a provider, so this says why nothing happens yet. */
function ProviderNeeded({ onOpenModels }: { onOpenModels?: () => void }) {
  const { t } = useI18n();
  const titles = useAiReadiness('tiny');
  const replies = useAiReadiness('medium');

  if (titles !== 'setup' && replies !== 'setup') return null;

  return (
    <Notice
      icon={<InfoIcon />}
      action={
        onOpenModels && <NoticeAction onClick={onOpenModels}>{t('AiSettingsTitle')}</NoticeAction>
      }
    >
      {t('WorkspaceAiNeedsProvider')}
    </Notice>
  );
}

/** Allows replacement of removed methods and recovery of failed capability queries. */
function ConversionStrategySetting() {
  const { t } = useI18n();
  const { data, mutation } = useControls();
  const strategies = useQuery(orpc.sources.conversionStrategies.queryOptions({ input: {} }));
  const selected = data.textConversionStrategy;

  if (strategies.error)
    return (
      <Settings.Status
        action={<RetryButton label={t('Retry')} onClick={() => void strategies.refetch()} />}
      >
        {t('WorkspaceSettingsFailed')}
      </Settings.Status>
    );

  const options = strategies.data;

  if (!options) return <Loading label={t('LoadingSettings')} />;

  const available = options.some((strategy) => strategy.id === selected);

  return (
    <>
      {!available && <Settings.Status>{t('WorkspaceConversionUnavailable')}</Settings.Status>}
      <Settings.SelectRow
        title={t(preferenceTitles.textConversionStrategy)}
        description={t('WorkspaceConversionStrategyHelp')}
        value={available ? selected : ''}
        disabled={mutation.isPending || (available && options.length === 1)}
        options={options.map((strategy) => ({
          value: strategy.id,
          label: strategy.name
        }))}
        onValueChange={(value) => {
          if (options.some((strategy) => strategy.id === value))
            mutation.mutate({ textConversionStrategy: value });
        }}
      />
    </>
  );
}
