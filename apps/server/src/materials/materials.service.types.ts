import type { WrittenExamInput } from '@study/contracts';

import type { WrittenExamAgentInput } from './agents/written-exam.agent.ts';

export type ExamStep = WrittenExamInput['step'];

export type ExamEvidence = WrittenExamAgentInput['evidence'];
