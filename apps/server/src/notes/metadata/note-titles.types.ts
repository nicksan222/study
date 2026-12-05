import type { WorkflowEvent } from '@study/contracts';

export type TitleEvent = Extract<WorkflowEvent, { type: 'NoteTitleRequested' }>;
