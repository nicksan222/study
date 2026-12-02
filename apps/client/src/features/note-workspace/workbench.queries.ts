import { RegistryContext, useAtomValue } from '@effect/atom-react';
import { defaultAppearancePreferences } from '@study/contracts';
import type { NoteId, PageId } from '@study/contracts';
import { rpc } from '@study/contracts/react';
import { Atom } from 'effect/reactivity';
import { useContext } from 'react';

import { useWorkspacePreferences } from '#client/lib/study-client/workspace-preferences.queries.ts';

import { useThreadPage } from './note-reads';
import { pageIdentity } from './page-autosave.queries';
import type { PageTarget } from './page-autosave.queries';

export type WorkbenchTarget =
  | { kind: 'assistant' }
  | PageTarget
  | { kind: 'page'; pageId: PageId; title: string };

export function workbenchIdentity(target: WorkbenchTarget) {
  if (target.kind === 'assistant') return 'assistant';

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

const workbenchState = Atom.family((_id: NoteId) =>
  Atom.make<Workbench>({ tabs: [], visible: false, cardHidden: true }).pipe(Atom.keepAlive)
);

const hasTab = (value: Workbench, identity: string | undefined) =>
  value.tabs.some((tab) => workbenchIdentity(tab) === identity);

function open(value: Workbench, target: WorkbenchTarget): Workbench {
  const active = workbenchIdentity(target);
  const tabs = hasTab(value, active) ? value.tabs : [...value.tabs, target];

  return { ...value, tabs, active, visible: true };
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

/** Retains page tabs and unsent pages across note navigation without mixing them with chat drafts. */
export function useWorkbench(id: NoteId) {
  const cache = useContext(RegistryContext);
  const preferences = useWorkspacePreferences();
  const appearance =
    rpc.settings.appearancePreferences.useQuery({}).data ?? defaultAppearancePreferences;
  const atom = workbenchState(id);
  const model = useAtomValue(atom);
  const messages = useThreadPage(id).data?.items ?? [];
  const update = (change: (value: Workbench) => Workbench) => cache.update(atom, change);
  const expanded = model.expanded ?? preferences.expandPages;

  const tabs = model.tabs.map((tab) => {
    if (tab.kind === 'assistant' || tab.kind === 'page') return tab;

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
