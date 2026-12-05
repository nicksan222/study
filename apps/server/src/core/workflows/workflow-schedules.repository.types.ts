import type { workflow_schedules } from '../database/index.ts';

export type ScheduleRow = typeof workflow_schedules.$inferSelect;
