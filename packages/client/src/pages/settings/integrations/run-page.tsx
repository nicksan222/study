import { CancelledIcon, ErrorIcon, SuccessIcon } from '@study/icons';
import type { IntegrationImport } from '@study/server/api';
import { Button, Disclosure, ErrorState, Settings } from '@study/ui';
import { Link } from '@tanstack/react-router';
import { memo } from 'react';
import type { MouseEvent, ReactNode } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { foundNothing, statusLabels, warningLabels } from './presentation';
import type { useIntegrations } from './use-integrations';

type Model = ReturnType<typeof useIntegrations>;

type Run = IntegrationImport;

interface PageProps {
  model: Model;
  run: Run;
}

interface OpenNoteProps {
  /** Settings cover the workspace, so they have to give way to a note opened from them. */
  onOpenNote: () => void;
}

const statusIcons: Partial<Record<Run['status'], ReactNode>> = {
  completed: <SuccessIcon />,
  cancelled: <CancelledIcon />,
  failed: <ErrorIcon />
};

/** One import from its preview to its result. What to do next stays above a list of any length. */
export function RunPage({ model, run, onOpenNote }: PageProps & OpenNoteProps) {
  const { t } = useI18n();

  if (foundNothing(run))
    return (
      <>
        <Settings.Section>
          <Settings.Empty title={t('IntegrationNothing')} variant="feature">
            {t('IntegrationNothingHelp')}
          </Settings.Empty>
        </Settings.Section>
        <Warnings run={run} />
      </>
    );

  return (
    <>
      <Settings.Section>
        <Settings.Group>
          <Overview model={model} run={run} />
          {run.status === 'preview' && <Destination model={model} />}
        </Settings.Group>
        {model.action.isError && <ErrorState title={t('IntegrationError')} />}
      </Settings.Section>
      <Warnings run={run} />
      {run.status === 'preview' && <Choices model={model} run={run} />}
      {hasResults(run) && <Results run={run} onOpenNote={onOpenNote} />}
    </>
  );
}

/** Notes are listed once the import stops, so a long list neither shifts nor redraws as it runs. */
const hasResults = (run: Run) =>
  run.attempt > 0 && run.status !== 'preview' && run.status !== 'running';

/** Where the import stands, announced as it changes, beside what can be done about it. */
function Overview({ model, run }: PageProps) {
  const { t, number } = useI18n();
  const included = run.items.filter((item) => item.status !== 'excluded');
  const imported = included.filter(
    (item) => item.status === 'imported' || item.status === 'unchanged'
  );
  const help = useOverviewHelp(run);
  const progress = t('IntegrationProgress', {
    completed: number(imported.length),
    total: number(included.length)
  });

  return (
    <>
      <Settings.Row
        title={t(statusLabels[run.status])}
        description={help}
        icon={statusIcons[run.status]}
      >
        <Settings.RowActions>
          {run.status !== 'preview' && (
            <Settings.Feedback role="status" aria-live="polite">
              {progress}
            </Settings.Feedback>
          )}
          <RunActions model={model} run={run} />
        </Settings.RowActions>
      </Settings.Row>
      {run.status === 'running' && (
        <Settings.Progress label={progress} value={imported.length} max={included.length} />
      )}
    </>
  );
}

function useOverviewHelp(run: Run) {
  const { t } = useI18n();

  if (run.items.some((item) => item.status === 'conflict')) return t('IntegrationConflictHelp');

  if (run.status === 'preview') return t('IntegrationReadyHelp');

  if (run.status === 'running') return t('IntegrationRunningHelp');

  if (run.status === 'failed') return t('IntegrationFailedHelp');

  if (run.status === 'cancelled' && run.attempt > 0) return t('IntegrationCancelHelp');

  return undefined;
}

function RunActions({ model, run }: PageProps) {
  const { t, count } = useI18n();
  const selected = run.items.length - model.excluded.size;

  if (run.status === 'preview')
    return (
      <>
        <Button variant="outline" disabled={model.busy} onClick={() => model.act(run, 'cancel')}>
          {t('Cancel')}
        </Button>
        <Button
          disabled={model.busy || !selected || model.projects.isPending}
          onClick={() => model.act(run, 'start')}
        >
          {t('IntegrationStart', { notes: count('note', selected) })}
        </Button>
      </>
    );

  if (run.status === 'running')
    return (
      <Button variant="outline" disabled={model.busy} onClick={() => model.act(run, 'cancel')}>
        {t('Cancel')}
      </Button>
    );

  if (run.status === 'failed' || (run.status === 'cancelled' && run.attempt > 0))
    return (
      <Button disabled={model.busy} onClick={() => model.act(run, 'retry')}>
        {t(run.status === 'failed' ? 'Retry' : 'IntegrationResume')}
      </Button>
    );

  return null;
}

function Destination({ model }: { model: Model }) {
  const { t } = useI18n();

  return (
    <Settings.SelectRow
      title={t('IntegrationDestination')}
      value={model.project}
      options={[
        { value: 'none', label: t('IntegrationNoProject') },
        ...(model.projects.data ?? []).map((project) => ({
          value: String(project.id),
          label: project.name
        }))
      ]}
      disabled={model.busy}
      onValueChange={model.setProject}
    />
  );
}

/** The preview's notes, each of which can be left out. */
function Choices({ model, run }: PageProps) {
  const { t, number } = useI18n();
  const { excluded, setExcluded } = model;
  const selected = run.items.length - excluded.size;
  const folders = foldersOf(run.items);

  return (
    <Settings.Section
      title={t('IntegrationSelected', {
        selected: number(selected),
        total: number(run.items.length)
      })}
      actions={
        <Button
          variant="ghost"
          size="sm"
          disabled={model.busy}
          onClick={() => setExcluded(new Set(selected ? run.items.map((item) => item.key) : []))}
        >
          {t(selected ? 'IntegrationSelectNone' : 'IntegrationSelectAll')}
        </Button>
      }
    >
      <Settings.Group variant="list">
        {run.items.map((item) => (
          <Choice
            key={item.key}
            id={item.key}
            title={item.title}
            folder={folders.get(item.key)}
            included={!excluded.has(item.key)}
            disabled={model.busy}
            setExcluded={setExcluded}
          />
        ))}
      </Settings.Group>
    </Settings.Section>
  );
}

/** Kept from redrawing with its neighbours, of which there can be two thousand. */
const Choice = memo(function Choice({
  id,
  title,
  folder,
  included,
  disabled,
  setExcluded
}: {
  id: string;
  title: string;
  folder: string | undefined;
  included: boolean;
  disabled: boolean;
  setExcluded: Model['setExcluded'];
}) {
  return (
    <Settings.ToggleRow
      title={title}
      description={folder}
      checked={included}
      disabled={disabled}
      onCheckedChange={(checked) =>
        setExcluded((excluded) => {
          const next = new Set(excluded);

          if (checked) next.delete(id);
          else next.add(id);

          return next;
        })
      }
    />
  );
});

/** With a modifier held, the browser opens the note elsewhere and settings stay. */
const opensHere = (event: MouseEvent) =>
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

function Results({ run, onOpenNote }: { run: Run } & OpenNoteProps) {
  const { t } = useI18n();
  const folders = foldersOf(run.items);

  return (
    <Settings.Section title={t('IntegrationNotes')}>
      <Settings.Group variant="list">
        {needingReviewFirst(run.items).map((item) => (
          <Settings.Row
            key={item.key}
            title={item.title}
            description={[
              item.status !== 'imported' && t(statusLabels[item.status]),
              folders.get(item.key)
            ]
              .filter(Boolean)
              .join(' · ')}
          >
            {item.noteId && (
              <Button
                variant="ghost"
                size="sm"
                render={
                  <Link
                    to="/notes/$noteId"
                    params={{ noteId: item.noteId }}
                    onClick={(event) => {
                      if (opensHere(event)) onOpenNote();
                    }}
                  />
                }
              >
                {t('IntegrationOpenNote')}
              </Button>
            )}
          </Settings.Row>
        ))}
      </Settings.Group>
    </Settings.Section>
  );
}

/** What will not come over as it was, folded by kind so one noisy kind cannot bury the others. */
function Warnings({ run }: { run: Run }) {
  const { t, number } = useI18n();

  if (!run.warnings.length) return null;

  return (
    <Settings.Section title={t('IntegrationWarnings')}>
      <Settings.Intro>{t('IntegrationWarningsHelp')}</Settings.Intro>
      <Settings.Group variant="list">
        {warningsByCode(run).map(([code, places]) => (
          <Disclosure
            key={code}
            variant="row"
            summary={`${t(warningLabels[code])} (${number(places.length)})`}
          >
            <ul>
              {places.map((place) => (
                <li key={place}>{place}</li>
              ))}
            </ul>
          </Disclosure>
        ))}
      </Settings.Group>
    </Settings.Section>
  );
}

function warningsByCode(run: Run) {
  const groups = new Map<Run['warnings'][number]['code'], Set<string>>();

  for (const { code, path, target } of run.warnings) {
    const places = groups.get(code) ?? new Set();

    places.add([path, target].filter(Boolean).join(' → '));
    groups.set(code, places);
  }

  return [...groups].map(([code, places]) => [code, [...places]] as const);
}

const needingReviewFirst = (items: Run['items']) => [
  ...items.filter((item) => item.status === 'conflict'),
  ...items.filter((item) => item.status !== 'conflict')
];

/** Places the notes in their folders, unless one folder holds them all and says nothing. */
function foldersOf(items: Run['items']) {
  const folders = new Map(
    items.map(({ key }) => [key, key.split('/').slice(0, -1).join(' / ') || undefined])
  );

  return new Set(folders.values()).size > 1 ? folders : new Map<string, undefined>();
}
