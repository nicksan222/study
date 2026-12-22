import { localCell } from '#client/lib/local-state.ts';

export type StartSources = { open: boolean; expanded: boolean };

export const closedSources: StartSources = { open: false, expanded: false };

/** Whether materials are beside the draft. Creation reads it when the note is ready to open. */
export const startSources = localCell(closedSources);
