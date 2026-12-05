import { z } from 'zod';

export const AgentRule = {
  Pages: { key: 'pages' },
  Titles: { key: 'titles' },
  Replies: { key: 'replies' },
  Quizzes: { key: 'quizzes' },
  Flashcards: { key: 'flashcards' },
  Grading: { key: 'grading' },
  Transcription: { key: 'transcription' },
  QuestionDetection: { key: 'questionDetection' }
} as const;

export type AgentRule = (typeof AgentRule)[keyof typeof AgentRule];

export type AgentRuleKey = AgentRule['key'];

export const maxAgentRuleLength = 8000;

/** User preferences augment task instructions without replacing schemas or evidence requirements. */
const agentRuleTextSchema = z.string().max(maxAgentRuleLength);

export const agentRulesSchema = z.object({
  [AgentRule.Pages.key]: agentRuleTextSchema,
  [AgentRule.Titles.key]: agentRuleTextSchema,
  [AgentRule.Replies.key]: agentRuleTextSchema,
  [AgentRule.Quizzes.key]: agentRuleTextSchema,
  [AgentRule.Flashcards.key]: agentRuleTextSchema,
  [AgentRule.Grading.key]: agentRuleTextSchema,
  [AgentRule.Transcription.key]: agentRuleTextSchema,
  [AgentRule.QuestionDetection.key]: agentRuleTextSchema
});

export type AgentRules = z.infer<typeof agentRulesSchema>;

export const defaultAgentRules: AgentRules = {
  pages: '',
  titles: '',
  replies: '',
  quizzes: '',
  flashcards: '',
  grading: '',
  transcription: '',
  questionDetection: ''
};
