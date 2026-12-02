import type { AssistantToolName, agentProgressSchema } from '@study/contracts';
import type { StaticMessageKey } from '@study/localization';

type Trace = NonNullable<(typeof agentProgressSchema.Type)['trace']>;

export const runPurposeLabels = {
  procedure: 'AgentRunProcedure',
  material: 'AgentRunMaterial',
  draft: 'AgentRunDraft',
  agent: 'AgentRunAgent',
  operation: 'AgentRunOperation',
  history: 'AgentRunHistory',
  plan: 'AgentRunPlan',
  quiz: 'AgentRunQuiz',
  flashcards: 'AgentRunFlashcards',
  novelty: 'AgentRunNovelty',
  repair: 'AgentRunRepair',
  publish: 'AgentRunPublish',
  prepare: 'AgentRunPrepare',
  response: 'AgentRunResponse',
  title: 'AgentRunTitle',
  grade: 'AgentRunGrade'
} satisfies Record<Trace['purpose'], StaticMessageKey>;

export const toolLabels = {
  read_note_context: 'AssistantCallReadNoteContext',
  edit_note_message: 'AssistantCallEditNoteMessage',
  list_note_sources: 'AssistantCallListNoteSources',
  read_note_source: 'AssistantCallReadNoteSource',
  read_settings: 'AssistantCallReadSettings',
  update_general_settings: 'AssistantCallUpdateGeneralSettings',
  update_appearance_settings: 'AssistantCallUpdateAppearanceSettings',
  update_model_settings: 'AssistantCallUpdateModelSettings',
  update_workspace_settings: 'AssistantCallUpdateWorkspaceSettings',
  update_quiz_settings: 'AssistantCallUpdateQuizSettings',
  update_review_settings: 'AssistantCallUpdateReviewSettings',
  update_material_settings: 'AssistantCallUpdateMaterialSettings',
  update_concurrency_settings: 'AssistantCallUpdateConcurrencySettings',
  update_custom_instructions: 'AssistantCallUpdateCustomInstructions',
  list_themes: 'AssistantCallListThemes',
  read_theme: 'AssistantCallReadTheme',
  selected_theme: 'AssistantCallSelectedTheme',
  select_theme: 'AssistantCallSelectTheme',
  save_theme: 'AssistantCallSaveTheme',
  delete_theme: 'AssistantCallDeleteTheme',
  list_subjects: 'AssistantCallListSubjects',
  read_subject: 'AssistantCallReadSubject',
  create_subject: 'AssistantCallCreateSubject',
  rename_subject: 'AssistantCallRenameSubject',
  set_subject_exam: 'AssistantCallSetSubjectExam',
  set_subject_icon: 'AssistantCallSetSubjectIcon',
  list_pages: 'AssistantCallListPages',
  read_page: 'AssistantCallReadPage',
  create_page: 'AssistantCallCreatePage',
  save_page: 'AssistantCallSavePage',
  update_page_metadata: 'AssistantCallUpdatePageMetadata',
  archive_page: 'AssistantCallArchivePage',
  list_page_versions: 'AssistantCallListPageVersions',
  read_page_version: 'AssistantCallReadPageVersion',
  restore_page_version: 'AssistantCallRestorePageVersion',
  link_page_subject: 'AssistantCallLinkPageSubject',
  unlink_page_subject: 'AssistantCallUnlinkPageSubject',
  link_page_note: 'AssistantCallLinkPageNote',
  unlink_page_note: 'AssistantCallUnlinkPageNote',
  list_notes: 'AssistantCallListNotes',
  read_note: 'AssistantCallReadNote',
  create_note: 'AssistantCallCreateNote',
  rename_note: 'AssistantCallRenameNote',
  read_note_history: 'AssistantCallReadNoteHistory',
  link_note_subject: 'AssistantCallLinkNoteSubject',
  unlink_note_subject: 'AssistantCallUnlinkNoteSubject'
} satisfies Record<AssistantToolName, StaticMessageKey>;

const workflowLabels: Readonly<Partial<Record<string, StaticMessageKey>>> = {
  'source-ingestion': 'workspace.task.source-ingestion',
  'source-correction': 'workspace.task.source-correction',
  'source-material-projection': 'workspace.task.source-material-projection',
  'document-transform': 'workspace.task.document-transform',
  'material-generation': 'workspace.task.material-generation',
  'conversation-reply': 'workspace.task.conversation-reply',
  'transform-suggestion': 'workspace.task.transform-suggestion',
  'conversation-question': 'workspace.task.conversation-question',
  'conversation-title': 'workspace.task.conversation-title',
  'conversation-attachment-wake': 'workspace.task.conversation-attachment-wake',
  'recording-post': 'workspace.task.recording-post',
  'quiz-grading': 'workspace.task.quiz-grading',
  'written-exam': 'WrittenExam',
  'practice-slot': 'workspace.task.practice-slot',
  'practice-failure': 'workspace.task.practice-failure',
  'practice-publication': 'workspace.task.practice-publication',
  'material-history-prune': 'workspace.task.material-history-prune',
  'session-deletion': 'workspace.task.session-deletion',
  'material-deletion': 'workspace.task.material-deletion'
};

export function workflowLabel(workflow: string): StaticMessageKey {
  return workflowLabels[workflow.replace(/\/v[1-9]\d*$/, '')] ?? 'workspace.task.other';
}
