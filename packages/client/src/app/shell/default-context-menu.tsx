import {
  AssistantIcon,
  CompassIcon,
  FlashcardsIcon,
  EditIcon,
  OpenProjectIcon,
  QuizIcon,
  HelpIcon,
  NoteIcon,
  SettingsIcon,
  SourcesIcon,
  CreateNoteIcon,
  ImportNoteIcon,
  VideoSourceIcon
} from '@study/icons';
import type { Project, ProjectId } from '@study/server/api';
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuPopup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSubmenu,
  ContextMenuSubmenuPopup,
  ContextMenuSubmenuTrigger
} from '@study/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useContext, useState } from 'react';

import { ImportNoteDialog } from '#client/features/note-workspace/index.ts';
import { ReplayContext } from '#client/features/onboarding/index.tsx';
import { deferContextMenu } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { projectSearch } from '#client/lib/navigation/search-project.ts';

import { SubjectSwitchSubmenu } from './subject-switch-submenu';
import {
  AppearanceSubmenu,
  HistoryMenuItems,
  LanguageSubmenu,
  ViewSubmenu
} from './workspace-menu-extras';

const destinations = [
  ['/notes', 'Notes', NoteIcon],
  ['/uploads', 'UploadedMaterials', SourcesIcon],
  ['/practice', 'Practice', QuizIcon],
  ['/assistant', 'Assistant', AssistantIcon],
  ['/flashcards', 'Flashcards', FlashcardsIcon],
  ['/practice/written-exam', 'WrittenExam', EditIcon],
  ['/practice/shorts', 'Shorts', VideoSourceIcon]
] as const;

const globalDestinations = [
  ['/projects', 'Projects', OpenProjectIcon],
  ['/settings', 'Settings', SettingsIcon]
] as const;

/** Provides workspace shortcuts wherever a descendant has not handled its own context menu. */
export function DefaultContextMenu({
  project,
  disabled = false,
  subjects = [],
  subjectDestination = '/notes',
  children
}: {
  project?: ProjectId;
  disabled?: boolean;
  /** Subjects offered by "Switch subject"; the submenu is left out without any. */
  subjects?: readonly Pick<Project, 'id' | 'name'>[];
  /** Where switching subject lands, as the sidebar's subject picker does. */
  subjectDestination?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const replay = useContext(ReplayContext);
  const search = projectSearch(project);
  const [importing, setImporting] = useState(false);

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger fill tabIndex={-1} onContextMenu={deferContextMenu}>
          {children}
        </ContextMenuTrigger>
        <ContextMenuPopup aria-label={t('WorkspaceShortcuts')}>
          <HistoryMenuItems />
          <ContextMenuSeparator />
          <ContextMenuItem
            disabled={disabled}
            onClick={() => void navigate({ to: '/notes', search })}
          >
            <CreateNoteIcon aria-hidden="true" />
            {t('NewNote')}
          </ContextMenuItem>
          <ContextMenuItem disabled={disabled} onClick={() => setImporting(true)}>
            <ImportNoteIcon aria-hidden="true" />
            {t('ImportNote')}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuSubmenu>
            <ContextMenuSubmenuTrigger>
              <CompassIcon aria-hidden="true" />
              {t('ContextMenuGoTo')}
            </ContextMenuSubmenuTrigger>
            <ContextMenuSubmenuPopup aria-label={t('ContextMenuGoTo')}>
              {destinations.map(([to, label, Icon]) => (
                <ContextMenuItem
                  key={to}
                  disabled={disabled}
                  render={<Link to={to} search={search} />}
                >
                  <Icon aria-hidden="true" />
                  {t(label)}
                </ContextMenuItem>
              ))}
              <ContextMenuSeparator />
              {globalDestinations.map(([to, label, Icon]) => (
                <ContextMenuItem key={to} render={<Link to={to} search={{}} />}>
                  <Icon aria-hidden="true" />
                  {t(label)}
                </ContextMenuItem>
              ))}
            </ContextMenuSubmenuPopup>
          </ContextMenuSubmenu>
          <SubjectSwitchSubmenu
            subjects={subjects}
            current={project}
            onSelect={(id) => void navigate({ to: subjectDestination, search: projectSearch(id) })}
          />
          <ContextMenuSeparator />
          <ViewSubmenu />
          <AppearanceSubmenu />
          <LanguageSubmenu />
          <ContextMenuSeparator />
          <ContextMenuItem disabled={!replay} onClick={() => replay?.()}>
            <HelpIcon aria-hidden="true" />
            {t('Help')}
          </ContextMenuItem>
        </ContextMenuPopup>
      </ContextMenu>
      <ImportNoteDialog open={importing} onOpenChange={setImporting} project={project} />
    </>
  );
}
