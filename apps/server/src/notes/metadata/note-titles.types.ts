import type { WorkflowEvent } from '../../api/events.ts';

export type TitleEvent = Extract<WorkflowEvent, { type: 'NoteTitleRequested' }>;
