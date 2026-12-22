import { defaultAppearancePreferences } from '@study/server/api';
import type { NoteId, PageId } from '@study/server/api';
import { useQuery } from '@tanstack/react-query';

import { orpc, queryClient } from '#client/lib/api/index.ts';
import { localFamily, useLocalCell } from '#client/lib/local-state.ts';
import { useWorkspacePreferences } from '#client/lib/workspace-preferences.queries.ts';

import { useThreadPage } from './note-reads';
import { pageIdentity } from './page-identity';
import type { PageTarget } from './page-identity';

export type WorkbenchTarget =
  | { kind: 'assistant' }
  | { kind: 'sources' }
  | PageTarget
  | { kind: 'page'; pageId: PageId; title: string };

export function workbenchIdentity(target: WorkbenchTarget) {
  if (target.kind === 'assistant' || target.kind === 'sources') return target.kind;

  return target.kind === 'page' ? `page:${target.pageId}` : pageIdentity(target);
}

type Workbench = {
  tabs: WorkbenchTarget[];
  active?: string;
  visible: boolean;
  expanded?: boolean;
  dock?: 'side' | 'bottom';
  cardHidden: boolean;
};

const workbenchState = localFamily((_id: NoteId): Workbench => ({
  tabs: [],
  visible: false,
  cardHidden: true
}));

const hasTab = (value: Workbench, identity: string | undefined) =>
  value.tabs.some((tab) => workbenchIdentity(tab) === identity);

function open(value: Workbench, target: WorkbenchTarget): Workbench {
  const active = workbenchIdentity(target);
  const tabs = hasTab(value, active) ? value.tabs : [...value.tabs, target];

  return { ...value, tabs, active, visible: true };
}

/** Opens a tab in a note that is not on screen yet, such as one a draft is becoming. */
export function openWorkbench(id: NoteId, target: WorkbenchTarget) {
  workbenchState(id).update((value) => open(value, target));
}

/** Closing the active tab selects its neighbour; the workbench hides once no tab remains. */
function close(value: Workbench, identity: string): Workbench {
  const index = value.tabs.findIndex((tab) => workbenchIdentity(tab) === identity);
  const tabs = value.tabs.filter((tab) => workbenchIdentity(tab) !== identity);
  const next = tabs[Math.min(index, tabs.length - 1)];
  const active = value.active === identity ? next && workbenchIdentity(next) : value.active;

  return { ...value, tabs, active, visible: tabs.length > 0 && value.visible };
}

function showEditor(value: Workbench, dock: 'side' | 'bottom'): Workbench {
  if (!value.tabs.length) return value;

  const active = hasTab(value, value.active) ? value.active : workbenchIdentity(value.tabs[0]!);

  return { ...value, dock, visible: true, expanded: false, active };
}

const noteAppearanceOptions = () => orpc.settings.appearancePreferences.queryOptions({ input: {} });

/** Notes render with the stored layout from their first frame instead of the defaults. */
export async function loadNoteAppearance() {
  await queryClient.ensureQueryData(noteAppearanceOptions()).catch(() => {});
}

/** Note layout preferences shared by the new-note starter and an open note. */
export function useNoteAppearance() {
  return useQuery(noteAppearanceOptions()).data ?? defaultAppearancePreferences;
}

/** Retains page tabs and unsent pages across note navigation without mixing them with chat drafts. */
export function useWorkbench(id: NoteId) {
  const preferences = useWorkspacePreferences();
  const appearance = useNoteAppearance();
  const cell = workbenchState(id);
  const model = useLocalCell(cell);
  const messages = useThreadPage(id).data?.items ?? [];
  const update = (change: (value: Workbench) => Workbench) => cell.update(change);
  const expanded = model.expanded ?? preferences.expandPages;

  const tabs = model.tabs.map((tab) => {
    if (tab.kind === 'assistant' || tab.kind === 'sources' || tab.kind === 'page') return tab;

    const identity = workbenchIdentity(tab);
    const message = messages.find(
      (item) => pageIdentity({ kind: 'message', message: item }) === identity
    );

    return message ? { kind: 'message' as const, message } : tab;
  });

  return {
    ...model,
    appearance,
    expanded,
    tabs,
    dock: model.dock ?? appearance.noteEditorDock,
    cardVisible: !model.visible && !model.cardHidden,
    toggleCard: () =>
      update((value) => ({
        ...value,
        visible: false,
        cardHidden: value.visible ? false : !value.cardHidden
      })),
    hideCard: () => update((value) => ({ ...value, cardHidden: true })),
    showEditor: (dock: 'side' | 'bottom') => update((value) => showEditor(value, dock)),
    open: (target: WorkbenchTarget) => update((value) => open(value, target)),
    close: (identity: string) => update((value) => close(value, identity)),
    select: (active: string) => update((value) => ({ ...value, active, visible: true })),
    hide: () => update((value) => ({ ...value, visible: false })),
    expand: () =>
      update((value) => ({ ...value, expanded: !(value.expanded ?? preferences.expandPages) }))
  };
}
