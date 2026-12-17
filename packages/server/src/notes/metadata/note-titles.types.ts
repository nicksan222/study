import type { WorkflowEvent } from '#api/events';

export type TitleEvent = Extract<WorkflowEvent, { type: 'NoteTitleRequested' }>;
