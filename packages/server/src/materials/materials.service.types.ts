import type { WrittenExamAgentInput } from './agents/written-exam.agent.ts';
import type { WrittenExamInput } from './dto/take-written-exam.dto.ts';

export type ExamStep = WrittenExamInput['step'];

export type ExamEvidence = WrittenExamAgentInput['evidence'];
