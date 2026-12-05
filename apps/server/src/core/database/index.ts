export { Db } from './db.ts';
export type { DbTransaction } from './db.ts';

export {
  and,
  asc,
  count,
  desc,
  DrizzleQueryError,
  eq,
  exists,
  getTableColumns,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  notInArray,
  or,
  sql
} from 'drizzle-orm';
export type { SQL } from 'drizzle-orm';
export { alias } from 'drizzle-orm/sqlite-core';

export { aiUsage } from './schema.ts';
export { assistant_chat_starts } from './schema.ts';
export { assistant_memory } from './schema.ts';
export { assistant_tool_receipts } from './schema.ts';
export { blocks } from './schema.ts';
export { chunks } from './schema.ts';
export { citations } from './schema.ts';
export { content_snapshots } from './schema.ts';
export { document_assets } from './schema.ts';
export { integration_import_files } from './schema.ts';
export { integration_import_notes } from './schema.ts';
export { integration_imports } from './schema.ts';
export { integration_receipts } from './schema.ts';
export { learning_practice_controls } from './schema.ts';
export { learning_practice_inputs } from './schema.ts';
export { learning_practice_slots } from './schema.ts';
export { material_card_identities } from './schema.ts';
export { material_card_reviews } from './schema.ts';
export { material_card_schedules } from './schema.ts';
export { material_deletion_members } from './schema.ts';
export { material_deletion_requests } from './schema.ts';
export { material_deletions } from './schema.ts';
export { material_evidence_citations } from './schema.ts';
export { material_evidence_inputs } from './schema.ts';
export { material_flashcard_entries } from './schema.ts';
export { material_flashcard_versions } from './schema.ts';
export { material_generation_requests } from './schema.ts';
export { material_generation_scopes } from './schema.ts';
export { material_history_members } from './schema.ts';
export { material_history_prunes } from './schema.ts';
export { material_history_requests } from './schema.ts';
export { material_quiz_attempt_choices } from './schema.ts';
export { material_quiz_attempt_ordering_items } from './schema.ts';
export { material_quiz_attempt_questions } from './schema.ts';
export { material_quiz_attempts } from './schema.ts';
export { material_quiz_choices } from './schema.ts';
export { material_quiz_open_answers } from './schema.ts';
export { material_quiz_ordering_items } from './schema.ts';
export { material_quiz_questions } from './schema.ts';
export { material_quiz_responses } from './schema.ts';
export { material_quiz_selections } from './schema.ts';
export { material_quiz_versions } from './schema.ts';
export { material_version_parents } from './schema.ts';
export { material_versions } from './schema.ts';
export { materials } from './schema.ts';
export { message_parts } from './schema.ts';
export { message_section_titles } from './schema.ts';
export { message_versions } from './schema.ts';
export { messages } from './schema.ts';
export { note_context_pages } from './schema.ts';
export { note_context_sources } from './schema.ts';
export { note_deletion_correlations } from './schema.ts';
export { note_deletions } from './schema.ts';
export { note_materials } from './schema.ts';
export { note_merges } from './schema.ts';
export { note_pages } from './schema.ts';
export { note_question_answers } from './schema.ts';
export { note_recording_posts } from './schema.ts';
export { note_reply_requests } from './schema.ts';
export { note_reply_sources } from './schema.ts';
export { note_retired_intents } from './schema.ts';
export { note_run_contexts } from './schema.ts';
export { note_sources } from './schema.ts';
export { notes } from './schema.ts';
export { page_annotation_revisions } from './schema.ts';
export { page_citation_assessments } from './schema.ts';
export { page_citations } from './schema.ts';
export { page_deletions } from './schema.ts';
export { page_edit_receipts } from './schema.ts';
export { page_generation_requests } from './schema.ts';
export { page_inputs } from './schema.ts';
export { page_proposal_receipts } from './schema.ts';
export { page_proposals } from './schema.ts';
export { page_retirements } from './schema.ts';
export { page_transform_requests } from './schema.ts';
export { page_version_parents } from './schema.ts';
export { page_versions } from './schema.ts';
export { pages } from './schema.ts';
export { preferences } from './schema.ts';
export { project_materials } from './schema.ts';
export { project_notes } from './schema.ts';
export { project_pages } from './schema.ts';
export { project_sources } from './schema.ts';
export { projects } from './schema.ts';
export { recording_chunks } from './schema.ts';
export { recording_posts } from './schema.ts';
export { recordings } from './schema.ts';
export { source_blobs } from './schema.ts';
export { source_extraction_revisions } from './schema.ts';
export { source_processing } from './schema.ts';
export { source_recording_imports } from './schema.ts';
export { source_snapshots } from './schema.ts';
export { sources } from './schema.ts';
export { themes } from './schema.ts';
export { workflow_agent_runs } from './schema.ts';
export { workflow_instances } from './schema.ts';
export { workflow_journal } from './schema.ts';
export { workflow_rate_windows } from './schema.ts';
export { workflow_retired_correlations } from './schema.ts';
export { workflow_retired_executions } from './schema.ts';
export { workflow_schedules } from './schema.ts';
export { workflow_signals } from './schema.ts';
export { workflowEvents } from './schema.ts';
export { workflowReceipts } from './schema.ts';

/** The extra ordered row determines whether the last returned ID can advance the cursor. */
export function pageById<T extends { readonly id: unknown }>(
  rows: T[],
  limit: number
): {
  items: T[];
  next: T['id'] | null;
} {
  const items = rows.slice(0, limit);

  return { items, next: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
}
