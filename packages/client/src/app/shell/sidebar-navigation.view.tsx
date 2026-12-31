import { NoteIcon, QuizIcon, AssistantIcon, SourcesIcon, VideoSourceIcon } from '@study/icons';
import type { ProjectId } from '@study/server/api';
import { Sidebar } from '@study/ui';
import { Link } from '@tanstack/react-router';

import { useI18n } from '#client/lib/i18n.tsx';
import type { Section } from '#client/lib/navigation/route-contract.ts';
import { projectSearch } from '#client/lib/navigation/search-project.ts';
import { SettingsMenu } from '#client/pages/settings/menu.tsx';

import { NavigationLinkMenu } from './navigation-link-menu';
import type { useSidebarCounts } from './sidebar-counts.queries';

const sections = [
  ['/notes', 'notes', NoteIcon, 'Notes'],
  ['/uploads', 'uploads', SourcesIcon, 'UploadedMaterials'],
  ['/practice', 'practice', QuizIcon, 'Practice'],
  ['/shorts', 'shorts', VideoSourceIcon, 'Shorts'],
  ['/assistant', 'assistant', AssistantIcon, 'Assistant']
] as const;

/** Preserves subject scope in section links and passes resolved workspace ownership into settings. */
export function SidebarNavigation({
  section,
  settings,
  overview = false,
  project,
  workspaceProject,
  onNavigate,
  counts,
  compact = false
}: {
  counts?: ReturnType<typeof useSidebarCounts>;
  compact?: boolean;
  section: Section;
  settings: boolean;
  overview?: boolean;
  project: string | null;
  workspaceProject?: ProjectId;
  onNavigate: () => void;
}) {
  const { t } = useI18n();

  return (
    <Sidebar.NavigationGroup compact={compact}>
      <Sidebar.Navigation id="study-sidebar-navigation" aria-label={t('SidebarNavigation')}>
        {sections.map(([to, currentSection, Icon, label]) => (
          <NavigationLinkMenu
            key={to}
            to={to}
            search={projectSearch(project)}
            label={t(label)}
            onNavigate={onNavigate}
          >
            <Sidebar.NavigationItem
              label={t(label)}
              count={
                currentSection === 'notes' || currentSection === 'practice'
                  ? counts?.[currentSection].count
                  : undefined
              }
              render={
                <Link
                  to={to}
                  search={projectSearch(project)}
                  aria-current={
                    !settings && !overview && section === currentSection ? 'page' : undefined
                  }
                  onClick={onNavigate}
                />
              }
            >
              <Icon aria-hidden="true" />
            </Sidebar.NavigationItem>
          </NavigationLinkMenu>
        ))}
      </Sidebar.Navigation>
      <Sidebar.Footer aria-label={t('Settings')}>
        <SettingsMenu active={settings} onOpen={onNavigate} workspaceProject={workspaceProject} />
      </Sidebar.Footer>
    </Sidebar.NavigationGroup>
  );
}
