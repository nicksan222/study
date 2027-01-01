import { BookIcon } from '@study/icons';
import type { Project } from '@study/server/api';
import { Shell as PageShell, Sidebar as SidebarUI } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useMatches, useRouter, useSearch, useParams } from '@tanstack/react-router';
import type { ReactNode, Ref } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { NewSubjectContext, useNewSubjectState } from '#client/features/collections/index.ts';
import { WrittenExamProvider } from '#client/features/practice/index.ts';
import { MaterialUploadProvider, useNoMaterials } from '#client/features/source-library/index.ts';
import { SubjectIdentity } from '#client/features/subjects/index.ts';
import { subjectListOptions } from '#client/features/subjects/subject-list.queries.ts';
import { closeAiSettings, useAiSettingsOpen } from '#client/lib/ai-settings-dialog.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { sidebarSubjectDestination } from '#client/lib/navigation/sidebar-config.ts';
import { TopbarScope, useTopbar } from '#client/lib/topbar.tsx';
import { useNarrowLayout } from '#client/lib/viewport.ts';
import { Page as SettingsPage } from '#client/pages/settings/page.tsx';

import { DefaultContextMenu } from './default-context-menu';
import { Sidebar } from './sidebar';
import { useSidebarContext } from './sidebar-context.queries';
import { TopbarTitleMenu } from './topbar-title-menu';
import { useNoteLinks } from './use-note-links';

/** Owns sidebar visibility across responsive layouts. */
function useShellNavigation(notes: boolean, practice: boolean) {
  const responsive = notes || practice;
  const [navigation, setNavigation] = useState(() => ({
    responsive,
    open: !responsive || window.innerWidth >= 700
  }));
  const { open } = navigation;

  if (navigation.responsive !== responsive) {
    setNavigation({ responsive, open: !responsive || window.innerWidth >= 700 });
  }

  useEffect(() => {
    if (!responsive) return;

    const media = window.matchMedia('(min-width: 700px)');
    const resize = (event: MediaQueryListEvent) =>
      setNavigation({ responsive, open: event.matches });

    media.addEventListener('change', resize);

    return () => media.removeEventListener('change', resize);
  }, [responsive]);

  return {
    visible: !notes || open,
    collapsed: !open,
    open,
    toggle: () => setNavigation((current) => ({ ...current, open: !current.open }))
  };
}

/** Narrow workspaces use a drawer. The library routes use it as their primary content. */
function usePhoneNavigation(route: string, library: boolean) {
  const [state, setState] = useState({ route, open: false });
  const open = library || (state.route === route && state.open);

  if (state.route !== route) setState({ route, open: false });

  return {
    visible: open,
    collapsed: false,
    open,
    toggle: () => setState({ route, open: !open })
  };
}

/**
 * Moves focus to the visible sidebar toggle when the drawer hides or reveals the focused
 * control. Nothing moves when the person had not focused anything yet, such as when a wide
 * window narrows: script focus from a fresh page would draw a stray focus ring.
 */
function useDrawerFocus(narrow: boolean, visible: boolean) {
  const drawerToggle = useRef<HTMLButtonElement>(null);
  const revealToggle = useRef<HTMLButtonElement>(null);
  const previous = useRef({ narrow, visible });
  const lastFocused = useRef<Element | null>(null);

  useEffect(() => {
    const remember = (event: FocusEvent) => {
      lastFocused.current = event.target instanceof Element ? event.target : null;
    };

    document.addEventListener('focusin', remember);

    return () => document.removeEventListener('focusin', remember);
  }, []);

  useLayoutEffect(() => {
    const before = previous.current;

    previous.current = { narrow, visible };

    if (!(narrow || before.narrow) || before.visible === visible) return;

    const active = document.activeElement;
    const lost = lastFocused.current;
    const displaced =
      active === document.body
        ? lost !== null && (!lost.isConnected || lost.closest('[hidden], [inert]') !== null)
        : active?.closest('[hidden], [inert]');

    if (displaced) (visible ? drawerToggle : revealToggle).current?.focus({ preventScroll: true });
  }, [narrow, visible]);

  return { drawerToggle, revealToggle };
}

type Identity = { icon: ReactNode; kind: ReactNode };

/** Keeps a page heading accessible when the note layout hides its visual top bar. */
function ShellHeader({
  notes,
  visible,
  title,
  onToggle,
  toggleRef,
  header,
  parentSubject,
  materials,
  identity
}: {
  header?: 'workspace';
  identity?: Identity;
  materials: boolean;
  parentSubject?: Project;
  notes: boolean;
  visible: boolean;
  title: string;
  onToggle: () => void;
  toggleRef: Ref<HTMLButtonElement>;
}) {
  const { t } = useI18n();

  const toggle = visible ? null : (
    <SidebarUI.Toggle
      ref={toggleRef}
      aria-controls="study-sidebar-navigation"
      placement={header === 'workspace' || notes ? 'reveal' : 'default'}
      label={t(materials ? 'UploadedMaterialsBack' : 'ToggleSidebar')}
      expanded={false}
      onClick={onToggle}
    />
  );

  if (header === 'workspace') return toggle;

  if (!notes)
    return (
      <ShellTopbar
        parentSubject={parentSubject}
        identity={identity}
        title={title}
        toggle={toggle}
      />
    );

  return (
    <>
      <SidebarUI.ScreenReaderHeading>{title}</SidebarUI.ScreenReaderHeading>
      {toggle}
    </>
  );
}

/**
 * The visible top bar: the sidebar toggle leads, and the open page names itself under its
 * subject and places its commands at the end.
 */
function ShellTopbar({
  parentSubject,
  identity,
  title,
  toggle
}: {
  parentSubject?: Project;
  identity?: Identity;
  title: string;
  toggle: ReactNode;
}) {
  const { t } = useI18n();
  const { page, actionsRef } = useTopbar();
  const shown = page ?? { ...identity, title };
  const mark = page && parentSubject && (
    <SubjectIdentity name={parentSubject.name} icon={parentSubject.icon} />
  );

  return (
    <SidebarUI.Topbar
      parent={parentSubject?.name ?? t('AppName')}
      parentMark={mark}
      icon={shown.icon}
      kind={shown.kind}
      title={<TopbarTitleMenu title={shown.title} />}
      toggle={toggle}
      actionsRef={actionsRef}
    />
  );
}

function usePageLayout(notes: boolean, workspace: boolean, noSubjects: boolean) {
  const search = useSearch({ from: '__root__' });
  const params = useParams({ strict: false });
  const editingPage = params.pageId !== undefined && !search.pageVersion;

  return notes || editingPage || workspace || noSubjects ? 'bleed' : 'padded';
}

function libraryRoute(path: string, project: boolean, noSubjects: boolean, noMaterials: boolean) {
  if (path === '/uploads') return project && !noMaterials;

  if (path === '/projects') return !project && !noSubjects;

  return path === '/flashcards';
}

/** Names the subject overview in the top bar and detects the workspace before its first subject. */
function useSubjectHeading(
  title: ReturnType<typeof useShellRoute>['metadata']['title'],
  scope: ReturnType<typeof useContextMenuScope>,
  requested: boolean
) {
  const { t } = useI18n();

  if (title !== 'Projects') return { title: t(title), emptyOverview: false };

  return {
    title: scope.subject?.name ?? t(title),
    identity: { icon: <BookIcon aria-hidden="true" />, kind: t('SubjectKind') },
    emptyOverview: !requested && scope.noSubjects
  };
}

function useNavigation(
  pathname: string,
  notebook: boolean,
  practice: boolean,
  noSubjects: boolean
) {
  const phone = useNarrowLayout();
  const search = useSearch({ from: '__root__' });
  const path = pathname.replace(/\/$/, '');
  const noMaterials = useNoMaterials(path === '/uploads');
  const library = libraryRoute(path, Boolean(search.project), noSubjects, noMaterials);
  const desktop = useShellNavigation(notebook && !phone, practice && !phone);
  const drawer = usePhoneNavigation(`${path}:${search.project ?? ''}`, library);

  const navigation = phone ? drawer : desktop;

  return { ...navigation, phone, library, scrim: phone && navigation.open && !library };
}

/** Selects the note layout from route metadata and composes the shared application shell. */
export function Shell() {
  useNoteLinks();

  return (
    <WrittenExamProvider>
      <TopbarScope>
        <ShellContent />
      </TopbarScope>
    </WrittenExamProvider>
  );
}

function useShellRoute() {
  const { t } = useI18n();
  const matches = useMatches();
  const match = matches.at(-1);
  const {
    title = 'Home',
    section = 'notes',
    scope = 'project',
    sidebar,
    header
  } = match?.staticData ?? {};
  const fromUploads = useSearch({
    from: '__root__',
    select: (search) => search.fromUploads === '1'
  });
  const materialReader = title === 'AnswerSources' && fromUploads;
  const metadata = materialReader
    ? {
        title: 'UploadedMaterials' as const,
        section: 'uploads' as const,
        scope: 'project' as const
      }
    : { title, section, scope, sidebar };

  const pageTitle = t('WorkspaceWindowTitle', { section: t(metadata.title), app: t('AppName') });

  useEffect(() => {
    document.title = pageTitle;
  }, [pageTitle]);

  return {
    metadata,
    header,
    pathname: match?.pathname ?? '',
    workspaceHeader: header === 'workspace' || metadata.section === 'uploads'
  };
}

/** Every AI notice and failure opens the same settings section without leaving its page. */
function AiSettingsDialog({ project }: { project?: Project['id'] }) {
  const { history } = useRouter();
  const open = useAiSettingsOpen();

  // On a phone the dialog covers the page, so going back under it would look like nothing
  // happened. Pages that move on by themselves leave it open.
  useEffect(
    () =>
      open
        ? history.subscribe(({ action }) => {
            if (['BACK', 'FORWARD', 'GO'].includes(action.type)) closeAiSettings();
          })
        : undefined,
    [history, open]
  );

  return open ? (
    <SettingsPage initialSection="models" workspaceProject={project} onClose={closeAiSettings} />
  ) : null;
}

function ShellContent() {
  const { t } = useI18n();
  const { metadata, header, pathname, workspaceHeader } = useShellRoute();
  const { title, section } = metadata;
  const notes = title === 'Notes';
  const notebook = ['Notes', 'Assistant'].includes(title);
  const context = useSidebarContext(metadata);
  const scope = useContextMenuScope(metadata.scope, context);
  const { project, subject, shortcutsDisabled } = scope;
  const heading = useSubjectHeading(title, scope, Boolean(context.requestedProject));
  const layout = usePageLayout(notes, workspaceHeader, heading.emptyOverview);
  const navigation = useNavigation(
    pathname,
    notebook,
    section === 'practice',
    heading.emptyOverview
  );
  const primarySidebar = navigation.phone && navigation.library;
  const { drawerToggle, revealToggle } = useDrawerFocus(navigation.phone, navigation.visible);
  const newSubject = useNewSubjectState();

  return (
    <NewSubjectContext value={newSubject}>
      <MaterialUploadProvider enabled={section === 'uploads'}>
        <DefaultContextMenu
          project={project}
          disabled={shortcutsDisabled}
          subjects={scope.subjects}
          subjectDestination={sidebarSubjectDestination(metadata, context.owned)}
        >
          <SidebarUI.Frame
            variant={notebook ? 'note-entry' : 'default'}
            data-entry-navigation={navigation.open}
            data-phone-navigation={navigation.phone}
            data-phone-library={primarySidebar}
            collapsed={navigation.collapsed}
            defaultWidth={280}
            minWidth={224}
            minContentWidth={360}
            storageKey="study-sidebar-width"
            resizeLabel={t('ResizeSidebar')}
            resizeHint={t('ResizeSidebarHint')}
          >
            <Sidebar
              metadata={metadata}
              collapsed={navigation.collapsed}
              hidden={!navigation.visible}
              primary={primarySidebar}
              onToggle={navigation.toggle}
              toggleRef={drawerToggle}
            />
            <SidebarUI.Scrim open={navigation.scrim} onDismiss={navigation.toggle} />
            <SidebarUI.Main data-section={section} inert={navigation.phone && navigation.open}>
              <ShellHeader
                header={header}
                materials={section === 'uploads'}
                parentSubject={section === 'uploads' ? subject : undefined}
                notes={notebook}
                identity={heading.identity}
                visible={navigation.visible}
                title={heading.title}
                onToggle={navigation.toggle}
                toggleRef={revealToggle}
              />
              <PageShell.PageBody layout={layout}>
                <Outlet />
              </PageShell.PageBody>
            </SidebarUI.Main>
          </SidebarUI.Frame>
        </DefaultContextMenu>
        <AiSettingsDialog project={project} />
      </MaterialUploadProvider>
    </NewSubjectContext>
  );
}

function useContextMenuScope(
  scope: 'global' | 'project' | undefined,
  context: ReturnType<typeof useSidebarContext>
) {
  const subjects = useQuery(subjectListOptions());
  const subject =
    scope === 'global'
      ? undefined
      : subjects.data?.items.find((subject) => String(subject.id) === context.requestedProject);
  const shortcutsDisabled =
    !context.ready ||
    (scope !== 'global' &&
      Boolean(context.requestedProject) &&
      (!subjects.isSuccess || subject === undefined));

  return {
    project: subject?.id,
    subject,
    subjects: subjects.data?.items ?? [],
    noSubjects: subjects.data?.items.length === 0,
    shortcutsDisabled
  };
}
