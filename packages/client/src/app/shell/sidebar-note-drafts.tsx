import { CreateNoteIcon, CloseIcon } from '@study/icons';
import { IconButton, Sidebar } from '@study/ui';
import { Link, useLocation, useNavigate, useSearch } from '@tanstack/react-router';

import {
  startDrafts,
  startDraftKey,
  dismissStartDraft,
  startDraft,
  creationFlow
} from '#client/features/note-workspace/index.ts';
import { SubjectIdentity } from '#client/features/subjects/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useLocalCell } from '#client/lib/local-state.ts';
import { projectSearch } from '#client/lib/navigation/search-project.ts';

import type { SidebarModel } from './use-sidebar';

type Props = Pick<SidebarModel, 'project' | 'subjects'>;

/** Unsent work stays above saved notes, scoped like the rest of the sidebar. */
export function SidebarNoteDrafts({ project, subjects }: Props) {
  const drafts = useLocalCell(startDrafts);
  const scope = project ? drafts.find((draft) => draft === String(project)) : drafts[0];

  return scope ? <DraftRow key={scope} scope={scope} subjects={subjects} /> : null;
}

function DraftRow({ scope, subjects }: { scope: string; subjects: Props['subjects'] }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const search = useSearch({ from: '__root__' });
  const project = scope === 'unassigned' ? undefined : scope;
  const draft = { data: useLocalCell(startDraft(startDraftKey(project))) };
  const flow = { data: useLocalCell(creationFlow) };
  const owner = subjects.find((subject) => String(subject.id) === project);
  const active = /^\/notes\/?$/.test(location.pathname) && search.project === project;
  const label = draft.data.trim().split('\n')[0] || t('NewNote');
  const blocked = [flow.data.pending, flow.data.uncertain, flow.data.id].some(Boolean);

  return (
    <Sidebar.NoteEntry>
      <Sidebar.Item
        label={label}
        context={owner?.name}
        icon={
          owner ? (
            <SubjectIdentity name={owner.name} icon={owner.icon} />
          ) : (
            <CreateNoteIcon aria-hidden="true" />
          )
        }
        description={t('SidebarDraft')}
        aria-current={active ? 'page' : undefined}
        title={label}
        // Every open note sits beneath this path; only the draft's own page marks it current.
        render={
          <Link to="/notes" search={projectSearch(project)} activeOptions={{ exact: true }} />
        }
      />
      <Sidebar.NoteRowActions>
        <IconButton
          size="icon-xs"
          variant="ghost-muted"
          label={t('SidebarDismissDraft')}
          disabled={blocked}
          onClick={() => {
            dismissStartDraft(project);

            if (active) void navigate({ to: '/notes', search: projectSearch(project) });
          }}
        >
          <CloseIcon aria-hidden="true" />
        </IconButton>
      </Sidebar.NoteRowActions>
    </Sidebar.NoteEntry>
  );
}
