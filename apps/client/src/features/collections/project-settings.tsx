import { StudyError } from '@study/contracts';
import type { ProjectId, Project, ProjectPage } from '@study/contracts';
import {
  RetryButton,
  Button,
  DangerDialog,
  ErrorState,
  IdentityEditor,
  Input,
  Loading,
  PreviousButton,
  Settings,
  SubjectSettings,
  toastManager
} from '@study/ui';
import { skipToken, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import {
  useCursorRecovery,
  useCursorWindow,
  CursorWindowActions
} from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

import { SubjectIconEditor, SubjectIdentity, useSubjectIconPending } from '../subjects';
import { useCollectionState, validCollectionName } from './collection-state';

/** Opens the subjects index or an explicitly selected subject without changing workspace scope. */
export function ProjectSettings({
  initialProject,
  onDeleted
}: {
  initialProject?: ProjectId;
  onDeleted?: (id: ProjectId) => void;
}) {
  const { t } = useI18n();
  const window = useCursorWindow<ProjectId>('project-settings');
  const projects = useQuery(
    orpc.projects.list.queryOptions({ input: { limit: window.limit, before: window.cursor } })
  );

  useCursorRecovery(window, projects.error);
  const [selected, setSelected] = useState(initialProject);
  const selectedProject = useQuery(
    orpc.projects.get.queryOptions({ input: selected === undefined ? skipToken : { id: selected } })
  );
  const project = selectedProject.data ?? projects.data?.items.find((item) => item.id === selected);

  if (!project)
    return <ProjectIndex projects={projects} navigation={window} select={setSelected} />;

  return (
    <Settings.Section
      title={project.name}
      actions={
        <PreviousButton
          variant="ghost"
          size="sm"
          onClick={() => setSelected(undefined)}
          label={t('Projects')}
        />
      }
    >
      <SubjectManagement
        project={project}
        onDeleted={() => {
          setSelected(undefined);
          onDeleted?.(project.id);
        }}
      />
    </Settings.Section>
  );
}

function ProjectIndex({
  projects,
  navigation,
  select
}: {
  projects: {
    data: ProjectPage | undefined;
    isPending: boolean;
    isError: boolean;
    isSuccess: boolean;
    isFetching: boolean;
    refetch: () => unknown;
  };
  navigation: ReturnType<typeof useCursorWindow<ProjectId>>;
  select: (id: ProjectId) => void;
}) {
  const { t } = useI18n();
  const items = projects.data?.items ?? [];

  return (
    <Settings.Section title={t('ProjectSettingsTitle')}>
      {projects.isPending && <Loading label={t('LoadingSubjects')} />}
      {projects.isError && (
        <ErrorState
          layout="inline"
          title={t('SubjectsLoadError')}
          action={
            <RetryButton
              variant="outline"
              onClick={() => void projects.refetch()}
              label={t('Retry')}
            />
          }
        />
      )}
      <CursorWindowActions
        {...navigation}
        hasMore={!!projects.data?.next}
        pending={projects.isFetching}
        more={() => navigation.more(projects.data?.next)}
      />
      {projects.isSuccess && !items.length && <Settings.Empty>{t('NoProjectsYet')}</Settings.Empty>}
      {!!items.length && (
        <>
          <SubjectSettings.Introduction>
            {t('ProjectSettingsIndexHelp')}
          </SubjectSettings.Introduction>
          <Settings.Group>
            {items.map((item) => (
              <Settings.Item
                key={String(item.id)}
                label={item.name}
                icon={<SubjectIdentity name={item.name} icon={item.icon} />}
                onClick={() => select(item.id)}
              />
            ))}
          </Settings.Group>
        </>
      )}
    </Settings.Section>
  );
}

/** Subject writes and the subject's icon editor share one pending state. */
function useSubjectEditor(id: ProjectId) {
  const editor = useCollectionState();
  const iconPending = useSubjectIconPending(id);

  return { ...editor, busy: editor.state.pending || iconPending };
}

/** Keeps rename drafts bound to their subject and acknowledges only the submitted revision. */
export function SubjectManagement({
  project,
  onDeleted
}: {
  project: Project;
  onDeleted: () => void;
}) {
  const { t } = useI18n();
  const { state, changeName, acceptName, mutate, busy } = useSubjectEditor(project.id);
  const entry = state.names[String(project.id)];
  const name = entry?.text ?? project.name;

  async function rename() {
    if (busy || !validCollectionName(name)) return;

    await mutate(async () => {
      const changed = await orpc.projects.rename.call({ id: project.id, name: name.trim() });

      if (!changed) throw new StudyError('not_found', 'Subject no longer exists');

      acceptName(project.id, entry?.revision);
      toastManager.add({ title: t('ProjectSettingsSaved'), type: 'success' });
    });
  }

  return (
    <>
      <Settings.Section title={t('ProjectSettingsDetails')}>
        <Settings.Group>
          <Settings.Row title={t('ProjectName')} description={t('ProjectSettingsNameHelp')}>
            <SubjectSettings.NameForm
              onSubmit={(event) => {
                event.preventDefault();
                void rename();
              }}
            >
              <Input
                aria-label={t('ProjectName')}
                value={name}
                maxLength={200}
                onChange={(event) => {
                  changeName(project.id, event.target.value);
                }}
              />
              <Button
                variant="outline"
                type="submit"
                disabled={busy || name.trim() === project.name || !validCollectionName(name)}
              >
                {t('Save')}
              </Button>
            </SubjectSettings.NameForm>
          </Settings.Row>
          <Settings.Row title={t('SubjectIconTitle')} description={t('ProjectSettingsIconHelp')}>
            <IdentityEditor.Preview>
              <SubjectIdentity name={project.name} icon={project.icon} />
              <SubjectIconEditor project={project} disabled={busy} />
            </IdentityEditor.Preview>
          </Settings.Row>
        </Settings.Group>
        {state.error && (
          <ErrorState
            layout="inline"
            title={t('ErrorStateTitle')}
            description={t('collections.mutationError')}
          />
        )}
      </Settings.Section>
      <ProjectRemoval project={project} busy={busy} onDeleted={onDeleted} />
    </>
  );
}

/** Offers removal beside the subject details. */
function ProjectRemoval({
  project,
  busy,
  onDeleted
}: {
  project: Project;
  busy: boolean;
  onDeleted: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <Settings.Section title={t('ProjectSettingsDanger')}>
      <Settings.Group>
        <Settings.Row
          title={t('ProjectSettingsDelete')}
          description={t('ProjectSettingsDeleteHelp')}
        >
          <Button variant="destructive-outline" disabled={busy} onClick={() => setOpen(true)}>
            {t('ProjectSettingsDelete')}
          </Button>
        </Settings.Row>
      </Settings.Group>
      <SubjectRemovalDialog
        project={project}
        open={open}
        onOpenChange={setOpen}
        onDeleted={onDeleted}
      />
    </Settings.Section>
  );
}

/** Requires the current subject name before removing memberships while retaining independent content. */
export function SubjectRemovalDialog({
  project,
  open,
  onOpenChange,
  onDeleted
}: {
  project: Project;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const { t } = useI18n();
  const editor = useSubjectEditor(project.id);
  const { busy } = editor;

  return (
    <DangerDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('ProjectSettingsDelete')}
      description={t('ProjectSettingsDeleteHelp')}
      confirmation={{
        value: project.name,
        label: `${t('ProjectSettingsConfirmName')}: ${project.name}`,
        mismatch: t('ProjectSettingsConfirmMismatch'),
        identity: String(project.id)
      }}
      confirmLabel={t('ProjectSettingsDelete')}
      cancelLabel={t('Cancel')}
      pending={busy}
      onConfirm={() => {
        if (busy) return;

        return editor.mutate(async () => {
          const deleted = await orpc.projects.delete.call({ id: project.id });

          if (!deleted) throw new StudyError('not_found', 'Subject no longer exists');

          onOpenChange(false);
          onDeleted();
          toastManager.add({ title: t('SubjectDeleted'), type: 'success' });
        });
      }}
    >
      {editor.state.error && (
        <ErrorState
          layout="inline"
          title={t('ErrorStateTitle')}
          description={t('collections.mutationError')}
        />
      )}
    </DangerDialog>
  );
}
