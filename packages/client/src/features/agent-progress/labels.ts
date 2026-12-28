import type { StaticMessageKey } from '@study/localization';
import { sourceCorrectionWorkflow, sourceIngestionWorkflow } from '@study/server/api';
import type { AssistantToolName, AgentProgress } from '@study/server/api';

type Trace = NonNullable<AgentProgress['trace']>;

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
  find_study_functions: 'AssistantCallFindStudyFunctions',
  run_code: 'AssistantCallRunCode',
  list_notes: 'AssistantCallListNotes',
  read_note: 'AssistantCallReadNote',
  create_note: 'AssistantCallCreateNote',
  rename_note: 'AssistantCallRenameNote',
  read_note_history: 'AssistantCallReadNoteHistory',
  link_note_subject: 'AssistantCallLinkNoteSubject',
  unlink_note_subject: 'AssistantCallUnlinkNoteSubject'
} satisfies Record<AssistantToolName, StaticMessageKey>;

const workflowLabels: Readonly<Partial<Record<string, StaticMessageKey>>> = {
  [sourceIngestionWorkflow]: 'workspace.task.source-ingestion',
  [sourceCorrectionWorkflow]: 'workspace.task.source-correction',
  'pages.transform': 'workspace.task.document-transform',
  'materials.generation': 'workspace.task.material-generation',
  'notes.reply': 'workspace.task.conversation-reply',
  'notes.transform-suggestion': 'workspace.task.transform-suggestion',
  'notes.question': 'workspace.task.conversation-question',
  'notes.title': 'workspace.task.conversation-title',
  'notes.section-title': 'AgentRunTitle',
  'recordings.post': 'workspace.task.recording-post',
  'learning.quiz-grading': 'workspace.task.quiz-grading',
  'learning.practice-slot': 'workspace.task.practice-slot',
  'learning.practice-failure': 'workspace.task.practice-failure',
  'learning.practice-publication': 'workspace.task.practice-publication',
  'materials.history': 'workspace.task.material-history-prune',
  'notes.deletion': 'workspace.task.session-deletion',
  'materials.deletion': 'workspace.task.material-deletion'
};

export function workflowLabel(workflow: string): StaticMessageKey {
  return workflowLabels[workflow] ?? 'workspace.task.other';
}
