import { createRef } from 'react';

import type { SidebarModel, SidebarProps } from '../app/shell/use-sidebar';

const noop = () => {};

const pages = { next: false, previous: false, onNext: noop, onPrevious: noop };

export function sidebarModel(): SidebarModel & SidebarProps {
  return {
    projectPages: pages,
    notePages: pages,
    settingsProject: undefined,
    setSettingsProject: noop,
    metadata: { title: 'Notes', section: 'notes', scope: 'project' },
    collapsed: false,
    onToggle: noop,
    requestedProject: null,
    global: false,
    subjects: [],
    subject: undefined,
    subjectState: 'ready',
    project: undefined,
    invalidSubject: false,
    notes: [],
    noteState: 'ready',
    pickerOpen: false,
    setPickerOpen: noop,
    query: '',
    setQuery: noop,
    newSubjectOpen: false,
    setNewSubjectOpen: noop,
    name: '',
    setName: noop,
    actionError: false,
    openNewSubject: noop,
    creating: false,
    searchRef: createRef<HTMLInputElement>(),
    canSearch: true,
    result: undefined,
    hits: [],
    activeHit: 0,
    moveActiveHit: noop,
    openActiveHit: noop,
    openSearch: noop,
    clearSearch: noop,
    selectSubject: noop,
    createNote: async () => {},
    createSubject: async () => {},
    reloadSubjects: noop,
    reloadNotes: noop
  };
}
