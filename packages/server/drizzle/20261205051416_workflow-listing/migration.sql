-- Keep this directory name: fully migrated installations already recorded it.
CREATE TABLE `ai_usage` (
	`id` text PRIMARY KEY,
	`runId` text NOT NULL,
	`agent` text NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`timestamp` integer NOT NULL,
	`input` integer NOT NULL,
	`cacheRead` integer NOT NULL,
	`cacheWrite` integer NOT NULL,
	`output` integer NOT NULL,
	`reasoning` integer NOT NULL,
	`incomplete` integer NOT NULL,
	CONSTRAINT "ai_usage_counts" CHECK("input" >= 0 AND "cacheRead" >= 0 AND "cacheWrite" >= 0 AND "output" >= 0 AND "reasoning" >= 0 AND "cacheRead" + "cacheWrite" <= "input" AND "reasoning" <= "output")
);
--> statement-breakpoint
CREATE TABLE `assistant_chat_starts` (
	`key` text PRIMARY KEY,
	"note_id" integer NOT NULL UNIQUE,
	CONSTRAINT `fk_assistant_chat_starts_session_id_sessions_id_fk` FOREIGN KEY ("note_id") REFERENCES "notes"(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `assistant_memory` (
	"note_id" integer PRIMARY KEY,
	`through_message_id` integer NOT NULL,
	`summary` text NOT NULL,
	`updated_at_ms` integer NOT NULL,
	CONSTRAINT `fk_assistant_memory_session_id_sessions_id_fk` FOREIGN KEY ("note_id") REFERENCES "notes"(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_assistant_memory_through_message_id_messages_id_fk` FOREIGN KEY (`through_message_id`) REFERENCES `messages`(`id`) ON DELETE CASCADE,
	CONSTRAINT "assistant_memory_summary_check" CHECK(length("summary") BETWEEN 1 AND 16000)
);
--> statement-breakpoint
CREATE TABLE `assistant_tool_receipts` (
	`version_id` integer NOT NULL,
	`name` text NOT NULL,
	`ordinal` integer NOT NULL,
	`input` text NOT NULL,
	`result` text,
	CONSTRAINT `assistant_tool_receipts_pk` PRIMARY KEY(`version_id`, `name`, `ordinal`),
	CONSTRAINT `fk_assistant_tool_receipts_version_id_message_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES `message_versions`(`id`) ON DELETE CASCADE,
	CONSTRAINT "assistant_tool_input_json" CHECK(json_valid("input")),
	CONSTRAINT "assistant_tool_result_json" CHECK("result" IS NULL OR json_valid("result"))
);
--> statement-breakpoint
CREATE TABLE `blocks` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`document_id` integer NOT NULL,
	`ordinal` integer NOT NULL,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`anchor` text NOT NULL, `editing_id` text NOT NULL, `content` text NOT NULL CONSTRAINT blocks_content_json CHECK(json_valid(content)),
	CONSTRAINT `fk_blocks_document_id_documents_id_fk` FOREIGN KEY (`document_id`) REFERENCES "content_snapshots"(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_blocks_kind_codes_block_kind_code_fk` FOREIGN KEY (`kind`) REFERENCES `codes_block_kind`(`code`),
	CONSTRAINT "blocks_check_1" CHECK(ordinal >= 0),
	CONSTRAINT "blocks_check_2" CHECK(json_valid(anchor))
);
--> statement-breakpoint
CREATE VIRTUAL TABLE catalog_fts USING fts5(text, kind UNINDEXED, target_id UNINDEXED, project_id UNINDEXED, tokenize = 'unicode61 remove_diacritics 2');
--> statement-breakpoint
CREATE TABLE `chunks` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`document_id` integer NOT NULL,
	`ordinal` integer NOT NULL,
	`first_block` integer NOT NULL,
	`last_block` integer NOT NULL,
	`anchor` text NOT NULL,
	`text` text NOT NULL,
	`content_hash` blob NOT NULL,
	CONSTRAINT `fk_chunks_document_id_documents_id_fk` FOREIGN KEY (`document_id`) REFERENCES "content_snapshots"(`id`) ON DELETE CASCADE,
	CONSTRAINT "chunks_check_1" CHECK(ordinal >= 0),
	CONSTRAINT "chunks_check_2" CHECK(last_block >= first_block),
	CONSTRAINT "chunks_check_3" CHECK(json_valid(anchor)),
	CONSTRAINT "chunks_check_4" CHECK(length(content_hash) = 32)
);
--> statement-breakpoint
CREATE VIRTUAL TABLE chunks_fts USING fts5 (
    text,
    content = 'chunks',
    content_rowid = 'id',
    tokenize = 'unicode61 remove_diacritics 2'
);
--> statement-breakpoint
CREATE TABLE "citations" (
	`version_id` integer NOT NULL,
	`marker` integer NOT NULL,
	`source_id` integer,
	`authored_version_id` integer,
	`source_revision` integer,
	`document_id` integer,
	`block_id` text,
	`range_start` integer,
	`range_end` integer,
	`source_name` text NOT NULL,
	`anchor` text NOT NULL,
	`quote` text NOT NULL,
	CONSTRAINT `citations_pk` PRIMARY KEY(`version_id`, `marker`),
	CONSTRAINT `fk_citations_version_id_message_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES `message_versions`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_citations_source_id_sources_id_fk` FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_citations_authored_version_id_study_document_versions_id_fk` FOREIGN KEY (`authored_version_id`) REFERENCES "page_versions"(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_citations_document_id_documents_id_fk` FOREIGN KEY (`document_id`) REFERENCES `content_snapshots`(`id`) ON DELETE SET NULL,
	CONSTRAINT "citations_check_1" CHECK(marker BETWEEN 1 AND 4294967295),
	CONSTRAINT "citations_check_2" CHECK(json_valid(anchor))
);
--> statement-breakpoint
CREATE TABLE `codes_block_kind` (
	`code` text PRIMARY KEY
);
--> statement-breakpoint
CREATE TABLE `codes_extractor_kind` (
	`code` text PRIMARY KEY
);
--> statement-breakpoint
CREATE TABLE `codes_message_role` (
	`code` text PRIMARY KEY
);
--> statement-breakpoint
CREATE TABLE `codes_message_status` (
	`code` text PRIMARY KEY
);
--> statement-breakpoint
CREATE TABLE `codes_source_kind` (
	`code` text PRIMARY KEY
);
--> statement-breakpoint
CREATE TABLE `codes_source_origin` (
	`code` text PRIMARY KEY
);
--> statement-breakpoint
CREATE TABLE `codes_title_source` (
	`code` text PRIMARY KEY
);
--> statement-breakpoint
CREATE TABLE `codes_version_origin` (
	`code` text PRIMARY KEY
);
--> statement-breakpoint
CREATE TABLE "content_snapshots" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`source_id` integer,
	`extractor` text,
	`extractor_version` integer NOT NULL,
	`meta` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_documents_source_id_sources_id_fk` FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_documents_extractor_codes_extractor_kind_code_fk` FOREIGN KEY (`extractor`) REFERENCES `codes_extractor_kind`(`code`),
	CONSTRAINT "documents_check_1" CHECK(extractor_version >= 0),
	CONSTRAINT "documents_check_2" CHECK(json_valid(meta))
);
--> statement-breakpoint
CREATE TABLE `document_assets` (
	`document_id` integer NOT NULL,
	`block_id` text NOT NULL,
	`source_id` integer NOT NULL,
	`revision` integer NOT NULL,
	CONSTRAINT `document_assets_pk` PRIMARY KEY(`document_id`, `block_id`),
	CONSTRAINT `fk_document_assets_document_id_block_id_blocks_document_id_editing_id_fk` FOREIGN KEY (`document_id`,`block_id`) REFERENCES `blocks`(`document_id`,`editing_id`) ON DELETE CASCADE,
	CONSTRAINT `fk_document_assets_source_id_revision_source_snapshots_source_id_revision_fk` FOREIGN KEY (`source_id`,`revision`) REFERENCES `source_snapshots`(`source_id`,`revision`)
);
--> statement-breakpoint
CREATE TABLE `integration_import_files` (
	`import_id` text NOT NULL,
	`path` text NOT NULL,
	`content` text NOT NULL,
	`source_id` integer,
	CONSTRAINT `integration_import_files_pk` PRIMARY KEY(`import_id`, `path`),
	CONSTRAINT `fk_integration_import_files_import_id_integration_imports_id_fk` FOREIGN KEY (`import_id`) REFERENCES `integration_imports`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_integration_import_files_source_id_sources_id_fk` FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `integration_import_notes` (
	`import_id` text NOT NULL,
	`key` text NOT NULL,
	`payload` text NOT NULL,
	`fingerprint` text NOT NULL,
	CONSTRAINT `integration_import_notes_pk` PRIMARY KEY(`import_id`, `key`),
	CONSTRAINT `fk_integration_import_notes_import_id_integration_imports_id_fk` FOREIGN KEY (`import_id`) REFERENCES `integration_imports`(`id`) ON DELETE CASCADE,
	CONSTRAINT "integration_import_notes_payload_json" CHECK(json_valid("payload"))
);
--> statement-breakpoint
CREATE TABLE `integration_imports` (
	`id` text PRIMARY KEY,
	`provider_id` text NOT NULL,
	`source_key` text NOT NULL,
	`project_id` integer,
	`state` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_integration_imports_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE SET NULL,
	CONSTRAINT "integration_imports_state_json" CHECK(json_valid("state"))
);
--> statement-breakpoint
CREATE TABLE `integration_receipts` (
	`identity` text PRIMARY KEY,
	`fingerprint` text NOT NULL,
	`import_id` text NOT NULL,
	"note_id" integer,
	"page_id" integer,
	CONSTRAINT `fk_integration_receipts_import_id_integration_imports_id_fk` FOREIGN KEY (`import_id`) REFERENCES `integration_imports`(`id`),
	CONSTRAINT `fk_integration_receipts_session_id_sessions_id_fk` FOREIGN KEY ("note_id") REFERENCES "notes"(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_integration_receipts_document_id_study_documents_id_fk` FOREIGN KEY ("page_id") REFERENCES "pages"(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `learning_practice_controls` (
	`project_id` integer PRIMARY KEY,
	`epoch` text NOT NULL,
	`enabled` integer NOT NULL,
	CONSTRAINT `fk_learning_practice_controls_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,
	CONSTRAINT "learning_practice_control_values" CHECK(length("epoch") > 0 AND "enabled" IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE "learning_practice_inputs" (
	`slot_id` text NOT NULL,
	`position` integer NOT NULL,
	`page_version_id` integer,
	`note_context_id` text,
	`source_id` integer,
	`source_revision` integer,
	`source_snapshot_id` integer,
	CONSTRAINT `learning_practice_inputs_pk` PRIMARY KEY(`slot_id`, `position`),
	CONSTRAINT `fk_learning_practice_inputs_slot_id_learning_practice_slots_id_fk` FOREIGN KEY (`slot_id`) REFERENCES `learning_practice_slots`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_learning_practice_inputs_document_version_id_study_document_versions_id_fk` FOREIGN KEY (`page_version_id`) REFERENCES `page_versions`(`id`),
	CONSTRAINT `fk_learning_practice_inputs_source_id_source_revision_source_snapshot_id_source_extraction_revisions_source_id_revision_snapshot_id_fk` FOREIGN KEY (`source_id`,`source_revision`,`source_snapshot_id`) REFERENCES `source_extraction_revisions`(`source_id`,`revision`,`snapshot_id`),
	CONSTRAINT "exact_content_input_reference" CHECK((
        ("page_version_id" IS NOT NULL AND "note_context_id" IS NULL AND "source_id" IS NULL AND "source_revision" IS NULL AND "source_snapshot_id" IS NULL)
        OR ("page_version_id" IS NULL AND "note_context_id" IS NULL AND "source_id" IS NOT NULL AND "source_revision">0 AND "source_snapshot_id" IS NOT NULL)
        OR ("page_version_id" IS NULL AND "note_context_id" IS NOT NULL AND "source_id" IS NULL AND "source_revision" IS NULL AND "source_snapshot_id" IS NULL)
      )),
	CONSTRAINT "learning_practice_inputs_position" CHECK("position">=0)
);
--> statement-breakpoint
CREATE TABLE "learning_practice_slots" (
	`id` text PRIMARY KEY,
	`project_id` integer NOT NULL,
	`epoch` text NOT NULL,
	`ordinal` integer NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`generation_attempt` integer DEFAULT '0' NOT NULL,
	`failure_kind` text,
	`inputs` text NOT NULL,
	`version_id` integer,
	`attempt_id` integer,
	CONSTRAINT `fk_learning_practice_slots_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_learning_practice_slots_version_id_material_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES `material_versions`(`id`),
	CONSTRAINT `fk_learning_practice_slots_attempt_id_material_quiz_attempts_id_fk` FOREIGN KEY (`attempt_id`) REFERENCES `material_quiz_attempts`(`id`),
	CONSTRAINT "learning_practice_slot_values" CHECK(length("id") > 0 AND length("epoch") > 0 AND "ordinal" >= 0 AND "kind" IN ('choice', 'open') AND "status" IN ('pending', 'ready', 'answered', 'cancelled') AND json_valid("inputs") AND (("version_id" IS NULL) = ("attempt_id" IS NULL)) AND ("status" NOT IN ('ready', 'answered') OR "version_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE `material_card_identities` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`material_id` integer NOT NULL,
	`kind` text DEFAULT 'flashcards' NOT NULL,
	CONSTRAINT `fk_material_card_identities_material_id_kind_materials_id_kind_fk` FOREIGN KEY (`material_id`,`kind`) REFERENCES `materials`(`id`,`kind`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_card_identities_kind" CHECK(kind = 'flashcards')
);
--> statement-breakpoint
CREATE TABLE `material_card_reviews` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`card_id` integer NOT NULL,
	`version_id` integer NOT NULL,
	`reviewed_at` integer NOT NULL,
	`rating` text NOT NULL,
	`elapsed_days` real NOT NULL,
	CONSTRAINT `fk_material_card_reviews_version_id_card_id_material_flashcard_entries_version_id_card_id_fk` FOREIGN KEY (`version_id`,`card_id`) REFERENCES `material_flashcard_entries`(`version_id`,`card_id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_card_reviews_values" CHECK(typeof(reviewed_at) = 'integer' AND reviewed_at >= 0 AND rating IN ('again','hard','good','easy') AND elapsed_days >= 0)
);
--> statement-breakpoint
CREATE TABLE `material_card_schedules` (
	`card_id` integer PRIMARY KEY,
	`due` integer NOT NULL,
	`last_review` integer,
	`elapsed_days` integer DEFAULT 0 NOT NULL,
	`scheduled_days` integer DEFAULT 0 NOT NULL,
	`learning_steps` integer DEFAULT 0 NOT NULL,
	`state` text NOT NULL,
	`stability` real NOT NULL,
	`difficulty` real NOT NULL,
	`reps` integer NOT NULL,
	`lapses` integer NOT NULL,
	CONSTRAINT `fk_material_card_schedules_card_id_material_card_identities_id_fk` FOREIGN KEY (`card_id`) REFERENCES `material_card_identities`(`id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_card_schedules_values" CHECK(typeof(due) = 'integer' AND due >= 0 AND state IN ('new','learning','review','relearning') AND stability >= 0 AND stability <= 36500 AND difficulty BETWEEN 1 AND 10 AND typeof(reps) = 'integer' AND typeof(lapses) = 'integer' AND reps >= 0 AND lapses BETWEEN 0 AND reps AND (last_review IS NULL OR (typeof(last_review) = 'integer' AND last_review >= 0)) AND typeof(elapsed_days) = 'integer' AND elapsed_days >= 0 AND typeof(scheduled_days) = 'integer' AND scheduled_days >= 0 AND typeof(learning_steps) = 'integer' AND learning_steps >= 0)
);
--> statement-breakpoint
CREATE TABLE `material_deletion_members` (
	`material_id` integer PRIMARY KEY,
	`deletion_id` integer NOT NULL,
	CONSTRAINT `fk_material_deletion_members_deletion_id_material_deletions_material_id_fk` FOREIGN KEY (`deletion_id`) REFERENCES `material_deletions`(`material_id`)
);
--> statement-breakpoint
CREATE TABLE `material_deletion_requests` (
	`request_id` text PRIMARY KEY,
	`deletion_id` integer NOT NULL,
	`kind` text NOT NULL,
	CONSTRAINT `fk_material_deletion_requests_deletion_id_material_deletions_material_id_fk` FOREIGN KEY (`deletion_id`) REFERENCES `material_deletions`(`material_id`)
);
--> statement-breakpoint
CREATE TABLE `material_deletions` (
	`material_id` integer PRIMARY KEY,
	`operation_id` text NOT NULL UNIQUE,
	`selection` text NOT NULL,
	`status` text NOT NULL,
	`phase` text DEFAULT 'accepted' NOT NULL,
	`attempt` integer DEFAULT 1 NOT NULL,
	`error_kind` text,
	`created_at` integer NOT NULL,
	`completed_at` integer,
	CONSTRAINT "material_deletion_state" CHECK("attempt" >= 1 AND json_valid("selection") AND "status" IN ('pending','failed','completed') AND "phase" IN ('accepted','retired','completed') AND (("status"='completed')=("completed_at" IS NOT NULL)) AND (("status"='failed')=("error_kind" IS NOT NULL)))
);
--> statement-breakpoint
CREATE TABLE `material_evidence_citations` (
	`version_id` integer NOT NULL,
	`marker` integer NOT NULL,
	`input_id` integer NOT NULL,
	`anchor` text NOT NULL,
	`target` text,
	`quote` text NOT NULL,
	CONSTRAINT `material_evidence_citations_pk` PRIMARY KEY(`version_id`, `marker`),
	CONSTRAINT `fk_material_evidence_citations_input_id_version_id_material_evidence_inputs_id_version_id_fk` FOREIGN KEY (`input_id`,`version_id`) REFERENCES `material_evidence_inputs`(`id`,`version_id`) ON DELETE CASCADE,
	CONSTRAINT "material_evidence_citation_value" CHECK("marker" BETWEEN 1 AND 4294967295 AND json_valid("anchor") AND ("target" IS NULL OR json_valid("target")) AND length("quote")>0)
);
--> statement-breakpoint
CREATE TABLE "material_evidence_inputs" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`version_id` integer,
	`request_id` text,
	`position` integer NOT NULL,
	`page_version_id` integer,
	`note_context_id` text,
	`source_id` integer,
	`source_revision` integer,
	`source_snapshot_id` integer,
	CONSTRAINT `fk_material_evidence_inputs_version_id_material_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES `material_versions`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_material_evidence_inputs_request_id_material_generation_requests_id_fk` FOREIGN KEY (`request_id`) REFERENCES `material_generation_requests`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_material_evidence_inputs_document_version_id_study_document_versions_id_fk` FOREIGN KEY (`page_version_id`) REFERENCES `page_versions`(`id`),
	CONSTRAINT `fk_material_evidence_inputs_source_id_source_revision_source_snapshot_id_source_extraction_revisions_source_id_revision_snapshot_id_fk` FOREIGN KEY (`source_id`,`source_revision`,`source_snapshot_id`) REFERENCES `source_extraction_revisions`(`source_id`,`revision`,`snapshot_id`),
	CONSTRAINT "exact_content_input_reference" CHECK((
        ("page_version_id" IS NOT NULL AND "note_context_id" IS NULL AND "source_id" IS NULL AND "source_revision" IS NULL AND "source_snapshot_id" IS NULL)
        OR ("page_version_id" IS NULL AND "note_context_id" IS NULL AND "source_id" IS NOT NULL AND "source_revision">0 AND "source_snapshot_id" IS NOT NULL)
        OR ("page_version_id" IS NULL AND "note_context_id" IS NOT NULL AND "source_id" IS NULL AND "source_revision" IS NULL AND "source_snapshot_id" IS NULL)
      )),
	CONSTRAINT "material_evidence_input_owner" CHECK(("version_id" IS NULL)!=("request_id" IS NULL) AND "position">=0)
);
--> statement-breakpoint
CREATE TABLE `material_flashcard_entries` (
	`version_id` integer NOT NULL,
	`material_id` integer NOT NULL,
	`card_id` integer NOT NULL,
	`position` integer NOT NULL,
	`front` text NOT NULL,
	`back` text NOT NULL,
	CONSTRAINT `material_flashcard_entries_pk` PRIMARY KEY(`version_id`, `card_id`),
	CONSTRAINT `fk_material_flashcard_entries_version_id_material_id_material_flashcard_versions_version_id_material_id_fk` FOREIGN KEY (`version_id`,`material_id`) REFERENCES `material_flashcard_versions`(`version_id`,`material_id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT `fk_material_flashcard_entries_card_id_material_id_material_card_identities_id_material_id_fk` FOREIGN KEY (`card_id`,`material_id`) REFERENCES `material_card_identities`(`id`,`material_id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_flashcard_entries_values" CHECK(typeof(position) = 'integer' AND typeof(position) = 'integer' AND position >= 0 AND length(trim(front)) > 0 AND length(trim(back)) > 0)
);
--> statement-breakpoint
CREATE TABLE `material_flashcard_versions` (
	`version_id` integer PRIMARY KEY,
	`material_id` integer NOT NULL,
	`kind` text DEFAULT 'flashcards' NOT NULL,
	CONSTRAINT `fk_material_flashcard_versions_version_id_material_id_kind_material_versions_id_material_id_kind_fk` FOREIGN KEY (`version_id`,`material_id`,`kind`) REFERENCES `material_versions`(`id`,`material_id`,`kind`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_flashcard_versions_kind" CHECK(kind = 'flashcards')
);
--> statement-breakpoint
CREATE TABLE "material_generation_requests" (
	`id` text PRIMARY KEY,
	`project_id` integer,
	`cancelled` integer DEFAULT false NOT NULL,
	`payload` text NOT NULL,
	`result_version_id` integer,
	`result_hash` text,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_material_generation_requests_result_version_id_material_versions_id_fk` FOREIGN KEY (`result_version_id`) REFERENCES `material_versions`(`id`),
	CONSTRAINT "material_generation_payload_check" CHECK(json_valid("payload")),
	CONSTRAINT "material_generation_result_pair_check" CHECK(("result_version_id" IS NULL) = ("result_hash" IS NULL))
);
--> statement-breakpoint
CREATE TABLE `material_generation_scopes` (
	`id` text PRIMARY KEY,
	`project_id` integer NOT NULL,
	`enabled` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_material_generation_scopes_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,
	CONSTRAINT "material_generation_scope_values" CHECK(length("id") > 0 AND "enabled" IN (0, 1) AND "created_at" >= 0 AND "updated_at" >= "created_at")
);
--> statement-breakpoint
CREATE TABLE `material_history_members` (
	`version_id` integer PRIMARY KEY,
	`operation_id` text NOT NULL,
	CONSTRAINT `fk_material_history_members_version_id_material_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES `material_versions`(`id`),
	CONSTRAINT `fk_material_history_members_operation_id_material_history_prunes_operation_id_fk` FOREIGN KEY (`operation_id`) REFERENCES `material_history_prunes`(`operation_id`)
);
--> statement-breakpoint
CREATE TABLE `material_history_prunes` (
	`operation_id` text PRIMARY KEY,
	`material_id` integer NOT NULL,
	`keep_latest` integer NOT NULL,
	`token` text NOT NULL,
	`selection` text NOT NULL,
	`status` text NOT NULL,
	`attempt` integer DEFAULT 1 NOT NULL,
	`error_kind` text,
	`created_at` integer NOT NULL,
	`completed_at` integer,
	CONSTRAINT `fk_material_history_prunes_material_id_materials_id_fk` FOREIGN KEY (`material_id`) REFERENCES `materials`(`id`),
	CONSTRAINT "material_history_prune_state" CHECK(
  "keep_latest" BETWEEN 1 AND 1000 AND "attempt" >= 1 AND
  length("operation_id") BETWEEN 1 AND 200 AND length("token")=64 AND
  json_valid("selection") AND json_array_length("selection") <= 100 AND
  "status" IN ('pending','failed','completed') AND
  (("status"='completed')=("completed_at" IS NOT NULL)) AND
  (("status"='failed')=("error_kind" IS NOT NULL))
)
);
--> statement-breakpoint
CREATE TABLE `material_history_requests` (
	`request_id` text PRIMARY KEY,
	`operation_id` text NOT NULL,
	`kind` text NOT NULL,
	CONSTRAINT `fk_material_history_requests_operation_id_material_history_prunes_operation_id_fk` FOREIGN KEY (`operation_id`) REFERENCES `material_history_prunes`(`operation_id`)
);
--> statement-breakpoint
CREATE TABLE `material_quiz_attempt_choices` (
	`attempt_id` integer NOT NULL,
	`question_id` integer NOT NULL,
	`choice_id` integer NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `material_quiz_attempt_choices_pk` PRIMARY KEY(`attempt_id`, `choice_id`),
	CONSTRAINT `fk_material_quiz_attempt_choices_attempt_id_question_id_material_quiz_attempt_questions_attempt_id_question_id_fk` FOREIGN KEY (`attempt_id`,`question_id`) REFERENCES `material_quiz_attempt_questions`(`attempt_id`,`question_id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT `fk_material_quiz_attempt_choices_choice_id_question_id_material_quiz_choices_id_question_id_fk` FOREIGN KEY (`choice_id`,`question_id`) REFERENCES `material_quiz_choices`(`id`,`question_id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_quiz_attempt_choices_position_check" CHECK(typeof(position) = 'integer' AND position >= 0)
);
--> statement-breakpoint
CREATE TABLE `material_quiz_attempt_ordering_items` (
	`attempt_id` integer NOT NULL,
	`question_id` integer NOT NULL,
	`item_id` integer NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `material_quiz_attempt_ordering_items_pk` PRIMARY KEY(`attempt_id`, `item_id`),
	CONSTRAINT `fk_material_quiz_attempt_ordering_items_attempt_id_question_id_material_quiz_attempt_questions_attempt_id_question_id_fk` FOREIGN KEY (`attempt_id`,`question_id`) REFERENCES `material_quiz_attempt_questions`(`attempt_id`,`question_id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT `fk_material_quiz_attempt_ordering_items_item_id_question_id_material_quiz_ordering_items_id_question_id_fk` FOREIGN KEY (`item_id`,`question_id`) REFERENCES `material_quiz_ordering_items`(`id`,`question_id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_quiz_attempt_ordering_items_values" CHECK(typeof(position)='integer' AND position >= 0 AND position < 10)
);
--> statement-breakpoint
CREATE TABLE `material_quiz_attempt_questions` (
	`attempt_id` integer NOT NULL,
	`version_id` integer NOT NULL,
	`question_id` integer NOT NULL,
	`position` integer NOT NULL, `matching_order` text,
	CONSTRAINT `material_quiz_attempt_questions_pk` PRIMARY KEY(`attempt_id`, `question_id`),
	CONSTRAINT `fk_material_quiz_attempt_questions_attempt_id_version_id_material_quiz_attempts_id_version_id_fk` FOREIGN KEY (`attempt_id`,`version_id`) REFERENCES `material_quiz_attempts`(`id`,`version_id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT `fk_material_quiz_attempt_questions_question_id_version_id_material_quiz_questions_id_version_id_fk` FOREIGN KEY (`question_id`,`version_id`) REFERENCES `material_quiz_questions`(`id`,`version_id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_quiz_attempt_questions_position_check" CHECK(typeof(position) = 'integer' AND position >= 0)
);
--> statement-breakpoint
CREATE TABLE `material_quiz_attempts` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`version_id` integer NOT NULL,
	`status` text NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer, `feedback_timing` text DEFAULT 'end' NOT NULL,
	CONSTRAINT `fk_material_quiz_attempts_version_id_material_quiz_versions_version_id_fk` FOREIGN KEY (`version_id`) REFERENCES `material_quiz_versions`(`version_id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_quiz_attempts_values" CHECK(status IN ('in_progress','completed') AND typeof(started_at) = 'integer' AND started_at >= 0 AND (finished_at IS NULL OR (typeof(finished_at) = 'integer' AND finished_at >= started_at)) AND ((status = 'completed' AND finished_at IS NOT NULL) OR (status = 'in_progress' AND finished_at IS NULL)))
);
--> statement-breakpoint
CREATE TABLE "material_quiz_choices" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`question_id` integer NOT NULL,
	`question_kind` text NOT NULL,
	`position` integer NOT NULL,
	`text` text NOT NULL,
	`is_correct` integer DEFAULT false NOT NULL,
	CONSTRAINT `fk_material_quiz_choices_question_id_question_kind_material_quiz_questions_id_kind_fk` FOREIGN KEY (`question_id`,`question_kind`) REFERENCES `material_quiz_questions`(`id`,`kind`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_quiz_choices_values" CHECK(question_kind IN ('single_choice','multiple_choice','true_false') AND typeof(position) = 'integer' AND position >= 0 AND length(trim(text)) > 0 AND is_correct IN (0,1))
);
--> statement-breakpoint
CREATE TABLE "material_quiz_open_answers" (
	`question_id` integer PRIMARY KEY,
	`kind` text DEFAULT 'open' NOT NULL,
	`reference_answer` text NOT NULL,
	CONSTRAINT `fk_material_quiz_open_answers_question_id_kind_material_quiz_questions_id_kind_fk` FOREIGN KEY (`question_id`,`kind`) REFERENCES `material_quiz_questions`(`id`,`kind`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_quiz_open_answers_values" CHECK(kind IN ('open','fill_blank') AND length(trim(reference_answer)) > 0)
);
--> statement-breakpoint
CREATE TABLE `material_quiz_ordering_items` (
	`id` integer PRIMARY KEY,
	`question_id` integer NOT NULL,
	`question_kind` text DEFAULT 'ordering' NOT NULL,
	`position` integer NOT NULL,
	`text` text NOT NULL,
	CONSTRAINT `fk_material_quiz_ordering_items_question_id_question_kind_material_quiz_questions_id_kind_fk` FOREIGN KEY (`question_id`,`question_kind`) REFERENCES `material_quiz_questions`(`id`,`kind`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_quiz_ordering_items_values" CHECK(id > 0 AND question_kind='ordering' AND typeof(position)='integer' AND position >= 0 AND position < 10 AND length(trim(text))>0)
);
--> statement-breakpoint
CREATE TABLE "material_quiz_questions" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`version_id` integer NOT NULL,
	`position` integer NOT NULL,
	`kind` text NOT NULL,
	`prompt` text NOT NULL,
	`explanation` text NOT NULL,
	`matching_pairs` text,
	CONSTRAINT `fk_material_quiz_questions_version_id_material_quiz_versions_version_id_fk` FOREIGN KEY (`version_id`) REFERENCES `material_quiz_versions`(`version_id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_quiz_questions_values" CHECK(typeof(position) = 'integer' AND typeof(position) = 'integer' AND position >= 0 AND kind IN ('single_choice','multiple_choice','true_false','open','fill_blank','matching','ordering') AND length(trim(prompt)) > 0 AND length(trim(explanation)) > 0 AND ((kind = 'matching' AND matching_pairs IS NOT NULL AND json_valid(matching_pairs) AND json_array_length(matching_pairs) BETWEEN 2 AND 8) OR (kind != 'matching' AND matching_pairs IS NULL)) AND (kind != 'fill_blank' OR (instr(prompt, '_____') = 0 AND length(prompt) - length(replace(prompt, '____', '')) = 4)))
);
--> statement-breakpoint
CREATE TABLE "material_quiz_responses" (
	`attempt_id` integer NOT NULL,
	`version_id` integer NOT NULL,
	`question_id` integer NOT NULL,
	`question_kind` text NOT NULL,
	`answer` text,
	`score` real,
	`feedback` text,
	CONSTRAINT `material_quiz_responses_pk` PRIMARY KEY(`attempt_id`, `question_id`),
	CONSTRAINT `fk_material_quiz_responses_attempt_id_version_id_material_quiz_attempts_id_version_id_fk` FOREIGN KEY (`attempt_id`,`version_id`) REFERENCES `material_quiz_attempts`(`id`,`version_id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT `fk_material_quiz_responses_question_id_version_id_material_quiz_questions_id_version_id_fk` FOREIGN KEY (`question_id`,`version_id`) REFERENCES `material_quiz_questions`(`id`,`version_id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT `fk_material_quiz_responses_question_id_question_kind_material_quiz_questions_id_kind_fk` FOREIGN KEY (`question_id`,`question_kind`) REFERENCES `material_quiz_questions`(`id`,`kind`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_quiz_responses_values" CHECK(question_kind IN ('single_choice','multiple_choice','true_false','open','fill_blank','matching','ordering') AND (score IS NULL OR score BETWEEN 0 AND 1) AND ((question_kind IN ('open','fill_blank','ordering') AND answer IS NOT NULL AND length(trim(answer)) > 0) OR (question_kind = 'matching' AND answer IS NOT NULL AND json_valid(answer) AND json_array_length(answer) BETWEEN 2 AND 8) OR (question_kind IN ('single_choice','multiple_choice','true_false') AND answer IS NULL)))
);
--> statement-breakpoint
CREATE TABLE `material_quiz_selections` (
	`attempt_id` integer NOT NULL,
	`question_id` integer NOT NULL,
	`choice_id` integer NOT NULL,
	CONSTRAINT `material_quiz_selections_pk` PRIMARY KEY(`attempt_id`, `question_id`, `choice_id`),
	CONSTRAINT `fk_material_quiz_selections_attempt_id_question_id_material_quiz_responses_attempt_id_question_id_fk` FOREIGN KEY (`attempt_id`,`question_id`) REFERENCES `material_quiz_responses`(`attempt_id`,`question_id`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT `fk_material_quiz_selections_choice_id_question_id_material_quiz_choices_id_question_id_fk` FOREIGN KEY (`choice_id`,`question_id`) REFERENCES `material_quiz_choices`(`id`,`question_id`) ON UPDATE RESTRICT ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `material_quiz_versions` (
	`version_id` integer PRIMARY KEY,
	`kind` text DEFAULT 'quiz' NOT NULL,
	CONSTRAINT `fk_material_quiz_versions_version_id_kind_material_versions_id_kind_fk` FOREIGN KEY (`version_id`,`kind`) REFERENCES `material_versions`(`id`,`kind`) ON UPDATE RESTRICT ON DELETE CASCADE,
	CONSTRAINT "material_quiz_versions_kind" CHECK(kind = 'quiz')
);
--> statement-breakpoint
CREATE TABLE `material_version_parents` (
	`version_id` integer NOT NULL,
	`parent_version_id` integer NOT NULL,
	`material_id` integer NOT NULL,
	CONSTRAINT `material_version_parents_pk` PRIMARY KEY(`version_id`, `parent_version_id`),
	CONSTRAINT `fk_material_version_parents_version_id_material_id_material_versions_id_material_id_fk` FOREIGN KEY (`version_id`,`material_id`) REFERENCES `material_versions`(`id`,`material_id`) ON DELETE CASCADE,
	CONSTRAINT `fk_material_version_parents_parent_version_id_material_id_material_versions_id_material_id_fk` FOREIGN KEY (`parent_version_id`,`material_id`) REFERENCES `material_versions`(`id`,`material_id`) ON DELETE CASCADE,
	CONSTRAINT "material_version_parents_distinct_check" CHECK(version_id != parent_version_id)
);
--> statement-breakpoint
CREATE TABLE "material_versions" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`material_id` integer NOT NULL,
	`kind` text NOT NULL,
	`number` integer NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`operation` text DEFAULT 'original' NOT NULL,
	`creator` text DEFAULT 'user' NOT NULL,
	`instruction` text,
	`generation_request_id` text,
	`language` text,
	`created_at` integer NOT NULL,
	`published_at` integer,
	CONSTRAINT `fk_material_versions_generation_request_id_material_generation_requests_id_fk` FOREIGN KEY (`generation_request_id`) REFERENCES `material_generation_requests`(`id`),
	CONSTRAINT `fk_material_versions_material_id_kind_materials_id_kind_fk` FOREIGN KEY (`material_id`,`kind`) REFERENCES `materials`(`id`,`kind`) ON DELETE CASCADE,
	CONSTRAINT "material_versions_identity_check" CHECK(id > 0 AND typeof(number) = 'integer' AND number > 0),
	CONSTRAINT "material_versions_status_check" CHECK(status IN ('draft','published') AND ((status = 'published') = (published_at IS NOT NULL))),
	CONSTRAINT "material_versions_operation_check" CHECK(operation IN ('original','edit','generate')),
	CONSTRAINT "material_versions_creator_check" CHECK(creator IN ('user','agent')),
	CONSTRAINT "material_versions_language_check" CHECK(language IS NULL OR length(trim(language)) BETWEEN 1 AND 64),
	CONSTRAINT "material_versions_instruction_check" CHECK(instruction IS NULL OR length(trim(instruction)) BETWEEN 1 AND 100000),
	CONSTRAINT "material_versions_times_check" CHECK(typeof(created_at) = 'integer' AND created_at >= 0 AND (published_at IS NULL OR (typeof(published_at) = 'integer' AND published_at >= created_at)))
);
--> statement-breakpoint
CREATE TABLE "materials" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`create_key` text,
	`creation_intent` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`archived_at` integer,
	CONSTRAINT "materials_description_check" CHECK("description" IS NULL OR length("description") <= 240),
	CONSTRAINT "materials_creation_intent_check" CHECK(("create_key" IS NULL AND "creation_intent" IS NULL) OR (length("create_key") BETWEEN 1 AND 200 AND json_valid("creation_intent"))),
	CONSTRAINT "materials_kind_check" CHECK(kind IN ('quiz','flashcards')),
	CONSTRAINT "materials_title_check" CHECK(length(trim(title)) BETWEEN 1 AND 200),
	CONSTRAINT "materials_times_check" CHECK(id > 0 AND typeof(created_at) = 'integer' AND typeof(updated_at) = 'integer' AND created_at >= 0 AND updated_at >= created_at AND (archived_at IS NULL OR (typeof(archived_at) = 'integer' AND archived_at >= created_at)))
);
--> statement-breakpoint
CREATE VIRTUAL TABLE message_fts USING fts5 (
    text,
    content = 'message_versions',
    content_rowid = 'id',
    tokenize = 'unicode61 remove_diacritics 2'
);
--> statement-breakpoint
CREATE TABLE `message_parts` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`message_id` integer NOT NULL,
	`ordinal` integer NOT NULL,
	`source_id` integer,
	`source_name` text NOT NULL,
	`source_kind` text NOT NULL,
	CONSTRAINT `fk_message_parts_message_id_messages_id_fk` FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_message_parts_source_id_sources_id_fk` FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_message_parts_source_kind_codes_source_kind_code_fk` FOREIGN KEY (`source_kind`) REFERENCES `codes_source_kind`(`code`),
	CONSTRAINT "message_parts_check_1" CHECK(ordinal >= 0)
);
--> statement-breakpoint
CREATE TABLE `message_section_titles` (
	`version_id` integer PRIMARY KEY,
	`title` text NOT NULL,
	CONSTRAINT `fk_message_section_titles_version_id_message_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES `message_versions`(`id`) ON DELETE CASCADE,
	CONSTRAINT "message_section_titles_title_check" CHECK(length(trim("title")) > 0 AND length("title") <= 80)
);
--> statement-breakpoint
CREATE TABLE "message_versions" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`message_id` integer NOT NULL,
	`number` integer NOT NULL,
	`origin` text NOT NULL,
	`instruction` text,
	`generation_request_id` text UNIQUE,
	`status` text NOT NULL,
	`text` text DEFAULT '' NOT NULL,
	`based_on` integer,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_message_versions_message_id_messages_id_fk` FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_message_versions_origin_codes_version_origin_code_fk` FOREIGN KEY (`origin`) REFERENCES `codes_version_origin`(`code`),
	CONSTRAINT `fk_message_versions_status_codes_message_status_code_fk` FOREIGN KEY (`status`) REFERENCES `codes_message_status`(`code`),
	CONSTRAINT `fk_message_versions_based_on_message_versions_id_fk` FOREIGN KEY (`based_on`) REFERENCES `message_versions`(`id`) ON DELETE SET NULL,
	CONSTRAINT "message_versions_check_1" CHECK(number >= 1),
	CONSTRAINT "message_versions_check_2" CHECK((origin = 'instruction') = (instruction IS NOT NULL)),
	CONSTRAINT "message_versions_check_3" CHECK(status = 'complete' OR text = ''),
	CONSTRAINT "message_versions_instruction_check" CHECK(instruction IS NULL OR (
        length(trim(instruction, char(9, 10, 11, 12, 13, 32, 160, 5760,
          8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202,
          8232, 8233, 8239, 8287, 12288, 65279))) > 0
        AND length(instruction) <= 100000
      ))
);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	"note_id" integer NOT NULL,
	`role` text NOT NULL,
	`reply_to` integer,
	`thread_root` integer,
	`recording_ms` integer,
	`recording_id` integer,
	`recorded_in` integer,
	`active_version_id` integer,
	`created_at` integer NOT NULL, `capture_key` text, `description` text, `format` text DEFAULT 'text' NOT NULL, `archived_at` integer, `question_kind` text, `question_origin` text, `question_version_id` integer,
	CONSTRAINT `fk_messages_session_id_sessions_id_fk` FOREIGN KEY ("note_id") REFERENCES "notes"(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_messages_role_codes_message_role_code_fk` FOREIGN KEY (`role`) REFERENCES `codes_message_role`(`code`),
	CONSTRAINT `fk_messages_reply_to_messages_id_fk` FOREIGN KEY (`reply_to`) REFERENCES `messages`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_messages_thread_root_message_parts_id_fk` FOREIGN KEY (`thread_root`) REFERENCES `message_parts`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_messages_recording_id_recordings_id_fk` FOREIGN KEY (`recording_id`) REFERENCES `recordings`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_messages_recorded_in_sources_id_fk` FOREIGN KEY (`recorded_in`) REFERENCES `sources`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_messages_active_version_id_message_versions_id_fk` FOREIGN KEY (`active_version_id`) REFERENCES `message_versions`(`id`) ON DELETE SET NULL,
	CONSTRAINT "messages_check_1" CHECK(recording_ms IS NULL OR recording_ms >= 0),
	CONSTRAINT "messages_check_2" CHECK((reply_to IS NULL) OR (role = 'assistant')),
	CONSTRAINT "messages_check_3" CHECK(recording_id IS NULL OR recording_ms IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "note_context_pages" (
	`request_id` text NOT NULL,
	`version_id` integer NOT NULL,
	CONSTRAINT `session_context_documents_pk` PRIMARY KEY(`request_id`, `version_id`),
	CONSTRAINT `fk_session_context_documents_request_id_session_run_contexts_request_id_fk` FOREIGN KEY (`request_id`) REFERENCES "note_run_contexts"(`request_id`) ON DELETE CASCADE,
	CONSTRAINT `fk_session_context_documents_version_id_study_document_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES "page_versions"(`id`)
);
--> statement-breakpoint
CREATE TABLE "note_context_sources" (
	`request_id` text NOT NULL,
	`source_id` integer NOT NULL,
	`revision` integer NOT NULL,
	`snapshot_id` integer NOT NULL,
	CONSTRAINT `session_context_sources_pk` PRIMARY KEY(`request_id`, `source_id`, `revision`, `snapshot_id`),
	CONSTRAINT `fk_session_context_sources_request_id_session_run_contexts_request_id_fk` FOREIGN KEY (`request_id`) REFERENCES "note_run_contexts"(`request_id`) ON DELETE CASCADE,
	CONSTRAINT `fk_session_context_sources_source_id_revision_snapshot_id_source_extraction_revisions_source_id_revision_snapshot_id_fk` FOREIGN KEY (`source_id`,`revision`,`snapshot_id`) REFERENCES `source_extraction_revisions`(`source_id`,`revision`,`snapshot_id`)
);
--> statement-breakpoint
CREATE TABLE "note_deletion_correlations" (
	`correlation_id` text PRIMARY KEY,
	"note_id" integer NOT NULL,
	CONSTRAINT `fk_session_deletion_correlations_session_id_session_deletions_session_id_fk` FOREIGN KEY ("note_id") REFERENCES "note_deletions"("note_id")
);
--> statement-breakpoint
CREATE TABLE "note_deletions" (
	`note_id` integer PRIMARY KEY,
	`operation_id` text NOT NULL UNIQUE,
	`status` text NOT NULL,
	`error_kind` text,
	`attempt` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`completed_at` integer,
	CONSTRAINT "note_deletion_state_check" CHECK("attempt" >= 1 AND "status" IN ('pending','failed','completed') AND (("status" = 'completed') = ("completed_at" IS NOT NULL)) AND (("status" = 'failed') = ("error_kind" IS NOT NULL)))
);
--> statement-breakpoint
CREATE TABLE "note_materials" (
	`note_id` integer NOT NULL,
	`material_id` integer NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `session_materials_pk` PRIMARY KEY(`note_id`, `material_id`),
	CONSTRAINT `fk_session_materials_session_id_sessions_id_fk` FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_session_materials_material_id_materials_id_fk` FOREIGN KEY (`material_id`) REFERENCES `materials`(`id`) ON DELETE CASCADE,
	CONSTRAINT "note_materials_position_check" CHECK(typeof(position) = 'integer' AND position >= 0)
);
--> statement-breakpoint
CREATE TABLE "note_merges" (
	`intent_key` text PRIMARY KEY,
	`note_ids` text NOT NULL,
	`note_id` integer NOT NULL,
	CONSTRAINT `fk_session_merges_session_id_sessions_id_fk` FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON DELETE CASCADE,
	CONSTRAINT "note_merges_ids_json" CHECK(json_valid("note_ids"))
);
--> statement-breakpoint
CREATE TABLE "note_pages" (
	`note_id` integer NOT NULL,
	`page_id` integer NOT NULL,
	`archived_at` integer,
	`position` integer NOT NULL,
	CONSTRAINT `session_documents_pk` PRIMARY KEY(`note_id`, `page_id`),
	CONSTRAINT `fk_session_documents_session_id_sessions_id_fk` FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_session_documents_document_id_study_documents_id_fk` FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON DELETE CASCADE,
	CONSTRAINT "note_pages_position_check" CHECK(typeof("position") = 'integer' AND "position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "note_question_answers" (
	`version_id` integer PRIMARY KEY,
	`request_id` text NOT NULL UNIQUE,
	`question_guard` integer DEFAULT true NOT NULL,
	`answer_version_id` integer NOT NULL,
	`answer_message_id` integer NOT NULL,
	CONSTRAINT `fk_conversation_question_answers_version_id_message_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES `message_versions`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_conversation_question_answers_answer_version_id_message_versions_id_fk` FOREIGN KEY (`answer_version_id`) REFERENCES `message_versions`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_conversation_question_answers_answer_message_id_messages_id_fk` FOREIGN KEY (`answer_message_id`) REFERENCES `messages`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE "note_recording_posts" (
	`request_id` text PRIMARY KEY,
	`note_id` integer NOT NULL,
	`input_hash` text NOT NULL,
	`message_id` integer NOT NULL,
	CONSTRAINT `fk_conversation_recording_posts_session_id_sessions_id_fk` FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON DELETE CASCADE,
	CONSTRAINT "note_recording_posts_request_check" CHECK(length(trim("request_id")) > 0),
	CONSTRAINT "note_recording_posts_hash_check" CHECK(length("input_hash") = 64 AND "input_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "note_recording_posts_message_check" CHECK("message_id" > 0)
);
--> statement-breakpoint
CREATE TABLE "note_reply_requests" (
	`request_id` text PRIMARY KEY,
	`note_id` integer NOT NULL,
	`version_id` integer NOT NULL,
	`snapshot` text NOT NULL,
	CONSTRAINT `fk_conversation_reply_requests_session_id_sessions_id_fk` FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_conversation_reply_requests_version_id_message_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES `message_versions`(`id`) ON DELETE CASCADE,
	CONSTRAINT "note_reply_requests_snapshot_json" CHECK(json_valid("snapshot"))
);
--> statement-breakpoint
CREATE TABLE "note_reply_sources" (
	`request_id` text NOT NULL,
	`part_id` integer NOT NULL,
	`source_id` integer NOT NULL,
	`revision` integer NOT NULL,
	`snapshot_id` integer,
	CONSTRAINT `conversation_reply_sources_pk` PRIMARY KEY(`request_id`, `part_id`),
	CONSTRAINT `fk_conversation_reply_sources_request_id_conversation_reply_requests_request_id_fk` FOREIGN KEY (`request_id`) REFERENCES `note_reply_requests`(`request_id`) ON DELETE CASCADE,
	CONSTRAINT `fk_conversation_reply_sources_source_id_revision_source_snapshots_source_id_revision_fk` FOREIGN KEY (`source_id`,`revision`) REFERENCES `source_snapshots`(`source_id`,`revision`),
	CONSTRAINT `fk_conversation_reply_sources_source_id_revision_snapshot_id_source_extraction_revisions_source_id_revision_snapshot_id_fk` FOREIGN KEY (`source_id`,`revision`,`snapshot_id`) REFERENCES `source_extraction_revisions`(`source_id`,`revision`,`snapshot_id`),
	CONSTRAINT "note_reply_source_identity" CHECK("part_id">0 AND "revision">0)
);
--> statement-breakpoint
CREATE TABLE "note_retired_intents" (
	"note_id" integer NOT NULL,
	`intent_key` text NOT NULL,
	`request_id` text NOT NULL UNIQUE,
	`reason` text NOT NULL,
	CONSTRAINT `session_retired_intents_pk` PRIMARY KEY("note_id", `intent_key`)
);
--> statement-breakpoint
CREATE TABLE "note_run_contexts" (
	`request_id` text PRIMARY KEY,
	`note_id` integer NOT NULL,
	`intent_key` text NOT NULL,
	`intent` text NOT NULL,
	`snapshot` text NOT NULL,
	CONSTRAINT `fk_session_run_contexts_session_id_sessions_id_fk` FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON DELETE CASCADE,
	CONSTRAINT "note_run_contexts_json" CHECK(json_valid("snapshot") AND json_valid("intent"))
);
--> statement-breakpoint
CREATE TABLE "note_sources" (
	`note_id` integer NOT NULL,
	`source_id` integer NOT NULL,
	`archived_at` integer,
	`position` integer NOT NULL,
	CONSTRAINT `session_sources_pk` PRIMARY KEY(`note_id`, `source_id`),
	CONSTRAINT `fk_session_sources_session_id_sessions_id_fk` FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_session_sources_source_id_sources_id_fk` FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON DELETE CASCADE,
	CONSTRAINT "note_sources_position_check" CHECK("position">=0)
);
--> statement-breakpoint
CREATE TABLE "notes" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`title` text NOT NULL,
	`mode` text DEFAULT 'notebook' NOT NULL,
	`assistant_for_note_id` integer,
	`archived_at` integer,
	`selection_revision` integer DEFAULT '0' NOT NULL,
	`selection` text DEFAULT '[]' NOT NULL,
	`context_revision` integer DEFAULT '0' NOT NULL,
	`title_source` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_sessions_assistant_for_session_id_sessions_id_fk` FOREIGN KEY (`assistant_for_note_id`) REFERENCES `notes`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_sessions_title_source_codes_title_source_code_fk` FOREIGN KEY (`title_source`) REFERENCES `codes_title_source`(`code`),
	CONSTRAINT "notes_check_1" CHECK(length(trim(title)) > 0 AND length(title) <= 200)
);
--> statement-breakpoint
CREATE TABLE "page_annotation_revisions" (
	`annotation_id` integer NOT NULL,
	`revision` integer NOT NULL,
	`page_id` integer NOT NULL,
	`version_id` integer NOT NULL,
	`snapshot_id` integer NOT NULL,
	`payload` text NOT NULL,
	CONSTRAINT `study_document_annotation_revisions_pk` PRIMARY KEY(`annotation_id`, `revision`),
	CONSTRAINT `fk_study_document_annotation_revisions_snapshot_id_content_snapshots_id_fk` FOREIGN KEY (`snapshot_id`) REFERENCES `content_snapshots`(`id`),
	CONSTRAINT `fk_study_document_annotation_revisions_annotation_id_document_id_study_document_annotations_id_document_id_fk` FOREIGN KEY (`annotation_id`,`page_id`) REFERENCES `page_annotations`(`id`,`page_id`),
	CONSTRAINT `fk_study_document_annotation_revisions_version_id_document_id_study_document_versions_id_document_id_fk` FOREIGN KEY (`version_id`,`page_id`) REFERENCES `page_versions`(`id`,`page_id`),
	CONSTRAINT "page_annotation_payload" CHECK(json_valid("payload") AND "revision">0)
);
--> statement-breakpoint
CREATE TABLE "page_annotations" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`page_id` integer NOT NULL,
	`revision` integer NOT NULL,
	CONSTRAINT `fk_study_document_annotations_document_id_study_documents_id_fk` FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`),
	CONSTRAINT "page_annotations_revision" CHECK("revision">0)
);
--> statement-breakpoint
CREATE TABLE "page_citation_assessments" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`version_id` integer NOT NULL,
	`marker` integer NOT NULL,
	`payload` text NOT NULL,
	CONSTRAINT `fk_study_document_citation_assessments_version_id_marker_study_document_citations_version_id_marker_fk` FOREIGN KEY (`version_id`,`marker`) REFERENCES `page_citations`(`version_id`,`marker`),
	CONSTRAINT "page_assessment_payload" CHECK(json_valid("payload"))
);
--> statement-breakpoint
CREATE TABLE "page_citations" (
	`version_id` integer NOT NULL,
	`marker` integer NOT NULL,
	`input_id` integer NOT NULL,
	`anchor` text NOT NULL,
	`target` text,
	`quote` text NOT NULL,
	CONSTRAINT `study_document_citations_pk` PRIMARY KEY(`version_id`, `marker`),
	CONSTRAINT `fk_study_document_citations_input_id_version_id_study_document_inputs_id_version_id_fk` FOREIGN KEY (`input_id`,`version_id`) REFERENCES `page_inputs`(`id`,`version_id`),
	CONSTRAINT "page_citations_anchor" CHECK(CASE WHEN json_valid("anchor") THEN coalesce(
    json_type("anchor") = 'object' AND CASE json_extract("anchor", '$.type')
    WHEN 'authored' THEN 1
    WHEN 'time' THEN json_type("anchor", '$.startMs') = 'integer' AND json_extract("anchor", '$.startMs') >= 0
      AND json_type("anchor", '$.endMs') = 'integer' AND json_extract("anchor", '$.endMs') >= json_extract("anchor", '$.startMs')
    WHEN 'page' THEN json_type("anchor", '$.page') = 'integer' AND json_extract("anchor", '$.page') >= 1
    WHEN 'paragraph' THEN json_type("anchor", '$.index') = 'integer' AND json_extract("anchor", '$.index') >= 0
    WHEN 'slide' THEN json_type("anchor", '$.index') = 'integer' AND json_extract("anchor", '$.index') >= 0
    WHEN 'url' THEN json_type("anchor", '$.url') = 'text' AND length(trim(json_extract("anchor", '$.url'))) > 0
      AND json_type("anchor", '$.fragment') IN ('null', 'text')
    WHEN 'text' THEN json_type("anchor", '$.lineStart') = 'integer' AND json_extract("anchor", '$.lineStart') >= 0
      AND json_type("anchor", '$.lineEnd') = 'integer' AND json_extract("anchor", '$.lineEnd') >= json_extract("anchor", '$.lineStart')
      AND json_type("anchor", '$.start') = 'integer' AND json_extract("anchor", '$.start') >= 0
      AND json_type("anchor", '$.end') = 'integer' AND json_extract("anchor", '$.end') >= json_extract("anchor", '$.start')
    ELSE 0 END, 0) ELSE 0 END),
	CONSTRAINT "page_citations_value" CHECK("marker" BETWEEN 1 AND 4294967295 AND length(trim("quote"))>0 AND ("target" IS NULL OR json_valid("target")))
);
--> statement-breakpoint
CREATE TABLE "page_deletions" (
	"page_id" integer PRIMARY KEY,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_study_document_deletions_document_id_study_documents_id_fk` FOREIGN KEY ("page_id") REFERENCES "pages"(`id`)
);
--> statement-breakpoint
CREATE TABLE "page_edit_receipts" (
	`page_id` integer NOT NULL,
	`key` text NOT NULL,
	`operation` text NOT NULL,
	`intent` text NOT NULL,
	`expected_version_id` integer NOT NULL,
	`current_version_id` integer NOT NULL,
	`submitted_version_id` integer NOT NULL,
	`outcome` text NOT NULL,
	CONSTRAINT `study_document_edit_receipts_pk` PRIMARY KEY(`page_id`, `key`),
	CONSTRAINT `fk_study_document_edit_receipts_document_id_study_documents_id_fk` FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`),
	CONSTRAINT `fk_study_document_edit_receipts_expected_version_id_document_id_study_document_versions_id_document_id_fk` FOREIGN KEY (`expected_version_id`,`page_id`) REFERENCES `page_versions`(`id`,`page_id`),
	CONSTRAINT `fk_study_document_edit_receipts_current_version_id_document_id_study_document_versions_id_document_id_fk` FOREIGN KEY (`current_version_id`,`page_id`) REFERENCES `page_versions`(`id`,`page_id`),
	CONSTRAINT `fk_study_document_edit_receipts_submitted_version_id_document_id_study_document_versions_id_document_id_fk` FOREIGN KEY (`submitted_version_id`,`page_id`) REFERENCES `page_versions`(`id`,`page_id`),
	CONSTRAINT "page_edit_receipts_intent_check" CHECK(json_valid("intent") AND length("key") BETWEEN 1 AND 200),
	CONSTRAINT "page_edit_receipts_outcome_check" CHECK("operation" IN ('save','restore') AND "outcome" IN ('saved','conflict') AND ("outcome" != 'saved' OR "expected_version_id" = "current_version_id"))
);
--> statement-breakpoint
CREATE TABLE "page_generation_requests" (
	`id` text PRIMARY KEY,
	`page_id` integer NOT NULL,
	`expected_version_id` integer,
	`note_id` integer,
	`intent_hash` text NOT NULL,
	`result_version_id` integer,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_study_document_generation_requests_document_id_study_documents_id_fk` FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`),
	CONSTRAINT `fk_study_document_generation_requests_session_id_sessions_id_fk` FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_study_document_generation_requests_result_version_id_study_document_versions_id_fk` FOREIGN KEY (`result_version_id`) REFERENCES `page_versions`(`id`),
	CONSTRAINT `fk_study_document_generation_requests_expected_version_id_document_id_study_document_versions_id_document_id_fk` FOREIGN KEY (`expected_version_id`,`page_id`) REFERENCES `page_versions`(`id`,`page_id`),
	CONSTRAINT "page_generation_hash" CHECK(length("intent_hash")=64),
	CONSTRAINT "page_creation_result" CHECK("expected_version_id" IS NOT NULL OR "result_version_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "page_inputs" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`version_id` integer,
	`request_id` text,
	`position` integer NOT NULL,
	`page_version_id` integer,
	`source_id` integer,
	`source_revision` integer,
	`source_snapshot_id` integer,
	`message_version_id` integer,
	`exact_message_version_id` integer,
	CONSTRAINT `fk_study_document_inputs_version_id_study_document_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES `page_versions`(`id`),
	CONSTRAINT `fk_study_document_inputs_request_id_study_document_generation_requests_id_fk` FOREIGN KEY (`request_id`) REFERENCES `page_generation_requests`(`id`),
	CONSTRAINT `fk_study_document_inputs_document_version_id_study_document_versions_id_fk` FOREIGN KEY (`page_version_id`) REFERENCES `page_versions`(`id`),
	CONSTRAINT `fk_study_document_inputs_source_snapshot_id_content_snapshots_id_fk` FOREIGN KEY (`source_snapshot_id`) REFERENCES `content_snapshots`(`id`),
	CONSTRAINT `fk_study_document_inputs_message_version_id_message_versions_id_fk` FOREIGN KEY (`message_version_id`) REFERENCES `message_versions`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_study_document_inputs_source_id_source_revision_source_snapshots_source_id_revision_fk` FOREIGN KEY (`source_id`,`source_revision`) REFERENCES `source_snapshots`(`source_id`,`revision`),
	CONSTRAINT `fk_study_document_inputs_source_id_source_revision_source_snapshot_id_source_extraction_revisions_source_id_revision_snapshot_id_fk` FOREIGN KEY (`source_id`,`source_revision`,`source_snapshot_id`) REFERENCES `source_extraction_revisions`(`source_id`,`revision`,`snapshot_id`),
	CONSTRAINT "page_inputs_exact_target" CHECK(("version_id" IS NOT NULL) != ("request_id" IS NOT NULL) AND "position">=0 AND
 (("page_version_id" IS NOT NULL)+("source_id" IS NOT NULL)+("exact_message_version_id" IS NOT NULL))=1 AND
 (("source_id" IS NULL)=("source_revision" IS NULL)) AND ("source_snapshot_id" IS NULL OR "source_id" IS NOT NULL) AND ("source_revision" IS NULL OR "source_revision">0) AND ("message_version_id" IS NULL OR "message_version_id"="exact_message_version_id"))
);
--> statement-breakpoint
CREATE TABLE "page_proposal_receipts" (
	`key` text PRIMARY KEY,
	`request_id` text NOT NULL,
	`operation` text NOT NULL,
	`intent` text NOT NULL,
	`outcome` text NOT NULL,
	`current_version_id` integer NOT NULL,
	`result_version_id` integer,
	CONSTRAINT `fk_study_document_proposal_receipts_request_id_study_document_proposals_request_id_fk` FOREIGN KEY (`request_id`) REFERENCES `page_proposals`(`request_id`),
	CONSTRAINT `fk_study_document_proposal_receipts_current_version_id_study_document_versions_id_fk` FOREIGN KEY (`current_version_id`) REFERENCES `page_versions`(`id`),
	CONSTRAINT `fk_study_document_proposal_receipts_result_version_id_study_document_versions_id_fk` FOREIGN KEY (`result_version_id`) REFERENCES `page_versions`(`id`),
	CONSTRAINT "page_proposal_receipt" CHECK(json_valid("intent") AND (("outcome"='conflict' AND "operation"='apply' AND "result_version_id" IS NULL) OR ("outcome"='applied' AND "operation"='apply' AND "result_version_id" IS NOT NULL) OR ("outcome"='kept' AND "operation"='keep' AND "result_version_id" IS NOT NULL)))
);
--> statement-breakpoint
CREATE TABLE "page_proposals" (
	`request_id` text PRIMARY KEY,
	`base_version_id` integer NOT NULL,
	`proposed_version_id` integer NOT NULL UNIQUE,
	CONSTRAINT `fk_study_document_proposals_request_id_study_document_generation_requests_id_fk` FOREIGN KEY (`request_id`) REFERENCES "page_generation_requests"(`id`),
	CONSTRAINT `fk_study_document_proposals_base_version_id_study_document_versions_id_fk` FOREIGN KEY (`base_version_id`) REFERENCES "page_versions"(`id`),
	CONSTRAINT `fk_study_document_proposals_proposed_version_id_study_document_versions_id_fk` FOREIGN KEY (`proposed_version_id`) REFERENCES "page_versions"(`id`)
);
--> statement-breakpoint
CREATE TABLE "page_retirements" (
	`version_id` integer PRIMARY KEY,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_study_document_retirements_version_id_study_document_versions_id_fk` FOREIGN KEY (`version_id`) REFERENCES "page_versions"(`id`)
);
--> statement-breakpoint
CREATE TABLE "page_transform_requests" (
	`id` text PRIMARY KEY,
	`context_request_id` text NOT NULL,
	`note_id` integer,
	`request` text NOT NULL,
	`intent_hash` text NOT NULL,
	`instruction` text NOT NULL,
	`event_id` text NOT NULL,
	`cancelled` integer DEFAULT false NOT NULL,
	`error_kind` text,
	`result_version_id` integer,
	`report` text,
	`result_hash` text,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_study_document_transform_requests_session_id_sessions_id_fk` FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_study_document_transform_requests_result_version_id_study_document_versions_id_fk` FOREIGN KEY (`result_version_id`) REFERENCES `page_versions`(`id`),
	CONSTRAINT "page_transform_request_check" CHECK(json_valid("request")),
	CONSTRAINT "page_transform_report_check" CHECK("report" IS NULL OR json_valid("report"))
);
--> statement-breakpoint
CREATE TABLE "page_version_parents" (
	`version_id` integer NOT NULL,
	`parent_version_id` integer NOT NULL,
	`page_id` integer NOT NULL,
	CONSTRAINT `study_document_version_parents_pk` PRIMARY KEY(`version_id`, `parent_version_id`),
	CONSTRAINT `fk_study_document_version_parents_version_id_document_id_study_document_versions_id_document_id_fk` FOREIGN KEY (`version_id`,`page_id`) REFERENCES `page_versions`(`id`,`page_id`) ON DELETE CASCADE,
	CONSTRAINT `fk_study_document_version_parents_parent_version_id_document_id_study_document_versions_id_document_id_fk` FOREIGN KEY (`parent_version_id`,`page_id`) REFERENCES `page_versions`(`id`,`page_id`),
	CONSTRAINT "page_version_parents_distinct_check" CHECK("version_id" != "parent_version_id")
);
--> statement-breakpoint
CREATE TABLE "page_versions" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`page_id` integer NOT NULL,
	`number` integer NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`operation` text DEFAULT 'original' NOT NULL,
	`creator` text DEFAULT 'user' NOT NULL,
	`content_snapshot_id` integer NOT NULL,
	`instruction` text,
	`language` text,
	`created_at` integer NOT NULL,
	`published_at` integer,
	CONSTRAINT `fk_study_document_versions_document_id_study_documents_id_fk` FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`),
	CONSTRAINT `fk_study_document_versions_content_snapshot_id_content_snapshots_id_fk` FOREIGN KEY (`content_snapshot_id`) REFERENCES `content_snapshots`(`id`),
	CONSTRAINT "page_versions_identity_check" CHECK("id" > 0 AND typeof("number") = 'integer' AND "number" > 0),
	CONSTRAINT "page_versions_status_check" CHECK("status" IN ('draft','published') AND (("status" = 'published') = ("published_at" IS NOT NULL))),
	CONSTRAINT "page_versions_operation_check" CHECK("operation" IN ('original','edit','summarize','translate','generate','restore')),
	CONSTRAINT "page_versions_creator_check" CHECK("creator" IN ('user','agent')),
	CONSTRAINT "page_versions_language_check" CHECK("language" IS NULL OR length(trim("language")) BETWEEN 1 AND 64),
	CONSTRAINT "page_versions_instruction_check" CHECK("instruction" IS NULL OR length(trim("instruction")) BETWEEN 1 AND 100000),
	CONSTRAINT "page_versions_times_check" CHECK(typeof("created_at") = 'integer' AND "created_at" >= 0 AND ("published_at" IS NULL OR (typeof("published_at") = 'integer' AND "published_at" >= "created_at")))
);
--> statement-breakpoint
CREATE TABLE "pages" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`title` text NOT NULL,
	`description` text,
	`create_key` text,
	`creation_intent` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`archived_at` integer,
	CONSTRAINT "pages_title_check" CHECK(length(trim("title")) BETWEEN 1 AND 200),
	CONSTRAINT "pages_description_check" CHECK("description" IS NULL OR length("description") <= 240),
	CONSTRAINT "pages_creation_check" CHECK(("create_key" IS NULL AND "creation_intent" IS NULL) OR (length("create_key") BETWEEN 1 AND 200 AND json_valid("creation_intent"))),
	CONSTRAINT "pages_times_check" CHECK("id" > 0 AND typeof("created_at") = 'integer' AND "created_at" >= 0 AND typeof("updated_at") = 'integer' AND "updated_at" >= "created_at" AND ("archived_at" IS NULL OR (typeof("archived_at") = 'integer' AND "archived_at" >= "created_at")))
);
--> statement-breakpoint
CREATE TABLE `preferences` (
	`scope` text NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	CONSTRAINT `preferences_pk` PRIMARY KEY(`scope`, `key`),
	CONSTRAINT "preferences_check_1" CHECK(json_valid(value))
);
--> statement-breakpoint
CREATE TABLE `project_materials` (
	`project_id` integer NOT NULL,
	`material_id` integer NOT NULL,
	CONSTRAINT `project_materials_pk` PRIMARY KEY(`project_id`, `material_id`),
	CONSTRAINT `fk_project_materials_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_project_materials_material_id_materials_id_fk` FOREIGN KEY (`material_id`) REFERENCES `materials`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE "project_notes" (
	`project_id` integer NOT NULL,
	"note_id" integer NOT NULL,
	CONSTRAINT `project_sessions_pk` PRIMARY KEY(`project_id`, "note_id"),
	CONSTRAINT `fk_project_sessions_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_project_sessions_session_id_sessions_id_fk` FOREIGN KEY ("note_id") REFERENCES "notes"(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE "project_pages" (
	`project_id` integer NOT NULL,
	"page_id" integer NOT NULL,
	CONSTRAINT `project_documents_pk` PRIMARY KEY(`project_id`, "page_id"),
	CONSTRAINT `fk_project_documents_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_project_documents_document_id_study_documents_id_fk` FOREIGN KEY ("page_id") REFERENCES "pages"(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `project_sources` (
	`project_id` integer NOT NULL,
	`source_id` integer NOT NULL,
	CONSTRAINT `project_sources_pk` PRIMARY KEY(`project_id`, `source_id`),
	CONSTRAINT `fk_project_sources_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_project_sources_source_id_sources_id_fk` FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`name` text NOT NULL,
	`exam_on` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL, "icon" text DEFAULT '{"kind":"automatic","color":"neutral"}' NOT NULL,
	CONSTRAINT "projects_check_1" CHECK(length(trim(name)) > 0 AND length(name) <= 100),
	CONSTRAINT "projects_check_2" CHECK(exam_on IS NULL OR date(exam_on) IS exam_on)
);
--> statement-breakpoint
CREATE TABLE `reactive_generation` (
	`singleton` integer PRIMARY KEY,
	`generation` text NOT NULL,
	CONSTRAINT "reactive_generation_singleton" CHECK("singleton" = 1)
);
--> statement-breakpoint
CREATE TABLE `reactive_revisions` (
	`scope` text PRIMARY KEY,
	`revision` integer NOT NULL,
	CONSTRAINT "reactive_revision_positive" CHECK("revision" > 0)
);
--> statement-breakpoint
CREATE TABLE `recording_chunks` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`recording_id` integer NOT NULL,
	`ordinal` integer NOT NULL,
	`pcm` blob NOT NULL,
	CONSTRAINT `fk_recording_chunks_recording_id_recordings_id_fk` FOREIGN KEY (`recording_id`) REFERENCES `recordings`(`id`) ON DELETE CASCADE,
	CONSTRAINT "recording_chunks_check_1" CHECK(ordinal >= 0),
	CONSTRAINT "recording_chunks_check_2" CHECK(length(pcm) > 0 AND length(pcm) % 2 = 0)
);
--> statement-breakpoint
CREATE TABLE "recording_posts" (
	`request_id` text PRIMARY KEY,
	`recording_id` integer NOT NULL,
	"note_id" integer NOT NULL,
	`project_id` integer,
	`name` text NOT NULL,
	`wav` blob NOT NULL,
	`duration_ms` integer NOT NULL,
	`source_id` integer,
	`message_id` integer,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_recording_posts_recording_id_recordings_id_fk` FOREIGN KEY (`recording_id`) REFERENCES `recordings`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_recording_posts_session_id_sessions_id_fk` FOREIGN KEY ("note_id") REFERENCES "notes"(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_recording_posts_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE SET NULL,
	CONSTRAINT "recording_posts_request_check" CHECK(length(trim("request_id")) > 0),
	CONSTRAINT "recording_posts_name_check" CHECK(length(trim("name")) BETWEEN 1 AND 255),
	CONSTRAINT "recording_posts_wav_check" CHECK(length("wav") BETWEEN 46 AND 115200044),
	CONSTRAINT "recording_posts_duration_check" CHECK("duration_ms" BETWEEN 0 AND 3600000),
	CONSTRAINT "recording_posts_result_pair_check" CHECK(("source_id" IS NULL) = ("message_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE `recordings` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	"note_id" integer NOT NULL,
	`started_at` integer NOT NULL,
	`updated_at` integer NOT NULL, `sealed_at` integer,
	CONSTRAINT `fk_recordings_session_id_sessions_id_fk` FOREIGN KEY ("note_id") REFERENCES "notes"(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `source_blobs` (
	`source_id` integer PRIMARY KEY,
	`bytes` blob NOT NULL,
	CONSTRAINT `fk_source_blobs_source_id_sources_id_fk` FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `source_extraction_revisions` (
	`source_id` integer NOT NULL,
	`revision` integer NOT NULL,
	`snapshot_id` integer NOT NULL,
	CONSTRAINT `source_extraction_revisions_pk` PRIMARY KEY(`source_id`, `revision`, `snapshot_id`),
	CONSTRAINT `fk_source_extraction_revisions_snapshot_id_content_snapshots_id_fk` FOREIGN KEY (`snapshot_id`) REFERENCES `content_snapshots`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_source_extraction_revisions_source_id_revision_source_snapshots_source_id_revision_fk` FOREIGN KEY (`source_id`,`revision`) REFERENCES `source_snapshots`(`source_id`,`revision`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `source_processing` (
	`source_id` integer PRIMARY KEY,
	`revision` integer NOT NULL,
	`request_id` text NOT NULL,
	`document_id` integer, `published_request_id` text,
	CONSTRAINT `fk_source_processing_source_id_sources_id_fk` FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_source_processing_document_id_documents_id_fk` FOREIGN KEY (`document_id`) REFERENCES "content_snapshots"(`id`) ON DELETE SET NULL,
	CONSTRAINT "source_processing_revision_check" CHECK("revision" > 0),
	CONSTRAINT "source_processing_request_check" CHECK(length("request_id") > 0)
);
--> statement-breakpoint
CREATE TABLE "source_recording_imports" (
	`request_id` text PRIMARY KEY,
	`project_id` integer,
	"note_id" integer NOT NULL,
	`source_id` integer NOT NULL,
	`input_hash` blob NOT NULL,
	`duration_ms` integer NOT NULL,
	CONSTRAINT `fk_source_recording_imports_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE SET NULL,
	CONSTRAINT "source_recording_imports_request_check" CHECK(length(request_id) > 0),
	CONSTRAINT "source_recording_imports_hash_check" CHECK(length(input_hash) = 32),
	CONSTRAINT "source_recording_imports_duration_check" CHECK(duration_ms >= 0)
);
--> statement-breakpoint
CREATE TABLE `source_snapshots` (
	`source_id` integer NOT NULL,
	`revision` integer NOT NULL,
	`bytes` blob NOT NULL, `kind` text DEFAULT 'other' NOT NULL, `mime` text DEFAULT 'application/octet-stream' NOT NULL, `uri` text,
	CONSTRAINT `source_snapshots_pk` PRIMARY KEY(`source_id`, `revision`),
	CONSTRAINT `fk_source_snapshots_source_id_sources_id_fk` FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON DELETE CASCADE,
	CONSTRAINT "source_snapshots_revision_check" CHECK("revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "sources" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`project_id` integer,
	`origin` text NOT NULL,
	`kind` text NOT NULL,
	`mime` text NOT NULL,
	`name` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`sha256` blob NOT NULL,
	`uri` text,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_sources_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_sources_origin_codes_source_origin_code_fk` FOREIGN KEY (`origin`) REFERENCES `codes_source_origin`(`code`),
	CONSTRAINT `fk_sources_kind_codes_source_kind_code_fk` FOREIGN KEY (`kind`) REFERENCES `codes_source_kind`(`code`),
	CONSTRAINT "sources_check_1" CHECK(length(mime) > 0),
	CONSTRAINT "sources_check_2" CHECK(length(trim(name)) > 0),
	CONSTRAINT "sources_check_3" CHECK(size_bytes BETWEEN 1 AND 536870912),
	CONSTRAINT "sources_check_4" CHECK(length(sha256) = 32),
	CONSTRAINT "sources_check_5" CHECK(uri IS NULL OR length(uri) > 0)
);
--> statement-breakpoint
CREATE TABLE `themes` (
	`id` text PRIMARY KEY,
	`definition` text NOT NULL
, `builtin` integer DEFAULT false NOT NULL);
--> statement-breakpoint
CREATE TABLE `workflow_agent_runs` (
	`run_id` text PRIMARY KEY,
	`instance_id` text NOT NULL,
	`step` text NOT NULL,
	`attempt` integer NOT NULL,
	`agent_id` text NOT NULL,
	`phase` text DEFAULT 'generating' NOT NULL,
	`mode` text NOT NULL,
	`status` text NOT NULL,
	`failure_kind` text,
	`text` text DEFAULT '' NOT NULL,
	`tools` text DEFAULT '[]' NOT NULL,
	`trace` text,
	`revision` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_workflow_agent_runs_instance_id_workflow_instances_id_fk` FOREIGN KEY (`instance_id`) REFERENCES `workflow_instances`(`id`) ON DELETE CASCADE,
	CONSTRAINT "workflow_agent_runs_phase_check" CHECK("phase" IN ('generating', 'preparing', 'compacting')),
	CONSTRAINT "workflow_agent_runs_mode_check" CHECK("mode" IN ('text', 'object')),
	CONSTRAINT "workflow_agent_runs_status_check" CHECK("status" IN ('running', 'completed', 'failed', 'cancelled')),
	CONSTRAINT "workflow_agent_runs_tools_check" CHECK(json_valid("tools")),
	CONSTRAINT "workflow_agent_runs_trace_check" CHECK("trace" IS NULL OR json_valid("trace"))
);
--> statement-breakpoint
CREATE TABLE `workflow_events` (
	`event_id` text PRIMARY KEY,
	`type` text NOT NULL,
	`causation_id` text,
	`correlation_id` text NOT NULL,
	`input_version` integer NOT NULL,
	`depth` integer NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "workflow_events_payload_json" CHECK(json_valid("payload")),
	CONSTRAINT "workflow_events_version_positive" CHECK("input_version" > 0),
	CONSTRAINT "workflow_events_depth_nonnegative" CHECK("depth" >= 0)
);
--> statement-breakpoint
CREATE TABLE `workflow_instances` (
	`id` text PRIMARY KEY,
	`workflow` text NOT NULL,
	`version` integer NOT NULL,
	`parent_id` text,
	`parent_close` text,
	`concurrency_key` text,
	`rate_limit_key` text,
	`priority` integer DEFAULT 0 NOT NULL,
	`schedule_id` text,
	`scheduled_at` integer,
	`status` text NOT NULL,
	`input` text,
	`output` text,
	`error` text,
	`custom_status` text,
	`wake_at` integer,
	`lease_owner` text,
	`lease_token` text,
	`lease_until` integer,
	`cancel_requested` integer DEFAULT 0 NOT NULL,
	`terminate_requested` integer DEFAULT 0 NOT NULL,
	`cancel_reason` text,
	`deadline` integer,
	`waits` text DEFAULT '[]' NOT NULL,
	`signal_cursor` integer NOT NULL,
	`runs` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "workflow_instances_version_check" CHECK("version" > 0),
	CONSTRAINT "workflow_instances_input_check" CHECK("input" IS NULL OR json_valid("input")),
	CONSTRAINT "workflow_instances_output_check" CHECK("output" IS NULL OR json_valid("output")),
	CONSTRAINT "workflow_instances_error_check" CHECK("error" IS NULL OR json_valid("error")),
	CONSTRAINT "workflow_instances_custom_status_check" CHECK("custom_status" IS NULL OR json_valid("custom_status")),
	CONSTRAINT "workflow_instances_waits_check" CHECK(json_valid("waits"))
);
--> statement-breakpoint
CREATE TABLE `workflow_journal` (
	`instance_id` text NOT NULL,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	`entry` text NOT NULL,
	CONSTRAINT `workflow_journal_pk` PRIMARY KEY(`instance_id`, `name`),
	CONSTRAINT `fk_workflow_journal_instance_id_workflow_instances_id_fk` FOREIGN KEY (`instance_id`) REFERENCES `workflow_instances`(`id`) ON DELETE CASCADE,
	CONSTRAINT "workflow_journal_entry_check" CHECK(json_valid("entry"))
);
--> statement-breakpoint
CREATE TABLE `workflow_rate_windows` (
	`key` text PRIMARY KEY,
	`window_end` integer NOT NULL,
	`count` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `workflow_receipts` (
	`event_id` text NOT NULL,
	`subscription` text NOT NULL,
	`workflow_version` integer NOT NULL,
	`input_version` integer NOT NULL,
	`execution_id` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_workflow_receipts_event_id_workflow_events_event_id_fk` FOREIGN KEY (`event_id`) REFERENCES `workflow_events`(`event_id`),
	CONSTRAINT "workflow_receipts_versions_positive" CHECK("workflow_version" > 0 AND "input_version" > 0)
);
--> statement-breakpoint
CREATE TABLE `workflow_retired_correlations` (
	`correlation_id` text NOT NULL,
	`event_type` text NOT NULL,
	CONSTRAINT `workflow_retired_correlations_pk` PRIMARY KEY(`correlation_id`, `event_type`)
);
--> statement-breakpoint
CREATE TABLE `workflow_retired_executions` (
	`execution_id` text PRIMARY KEY,
	`correlation_id` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `workflow_schedules` (
	`id` text PRIMARY KEY,
	`workflow` text NOT NULL,
	`declared` integer NOT NULL,
	`spec` text,
	`input` text,
	`paused` integer NOT NULL,
	`wake_at` integer,
	`state` text,
	`revision` integer NOT NULL,
	`lease_owner` text,
	`lease_token` text,
	`lease_until` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "workflow_schedules_spec_check" CHECK("spec" IS NULL OR json_valid("spec")),
	CONSTRAINT "workflow_schedules_input_check" CHECK("input" IS NULL OR json_valid("input")),
	CONSTRAINT "workflow_schedules_state_check" CHECK("state" IS NULL OR json_valid("state"))
);
--> statement-breakpoint
CREATE TABLE `workflow_signals` (
	`id` integer PRIMARY KEY,
	`name` text NOT NULL,
	`key` text,
	`dedupe_id` text,
	`payload` text,
	`created_at` integer NOT NULL,
	CONSTRAINT "workflow_signals_payload_check" CHECK("payload" IS NULL OR json_valid("payload"))
);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('sources', 0);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('message_versions', 0);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('content_snapshots', 0);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('blocks', 0);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('material_versions', 0);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('material_quiz_choices', 0);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('material_quiz_questions', 0);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('notes', 0);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('page_versions', 0);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('pages', 0);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('page_annotations', 0);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('page_citation_assessments', 0);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('page_inputs', 0);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('materials', 0);
--> statement-breakpoint
INSERT INTO "sqlite_sequence" ("name", "seq") VALUES ('material_evidence_inputs', 0);
--> statement-breakpoint
INSERT INTO "codes_block_kind" ("code") VALUES ('code');
--> statement-breakpoint
INSERT INTO "codes_block_kind" ("code") VALUES ('heading');
--> statement-breakpoint
INSERT INTO "codes_block_kind" ("code") VALUES ('list_item');
--> statement-breakpoint
INSERT INTO "codes_block_kind" ("code") VALUES ('paragraph');
--> statement-breakpoint
INSERT INTO "codes_block_kind" ("code") VALUES ('segment');
--> statement-breakpoint
INSERT INTO "codes_block_kind" ("code") VALUES ('table');
--> statement-breakpoint
INSERT INTO "codes_block_kind" ("code") VALUES ('math');
--> statement-breakpoint
INSERT INTO "codes_block_kind" ("code") VALUES ('image');
--> statement-breakpoint
INSERT INTO "codes_block_kind" ("code") VALUES ('reference');
--> statement-breakpoint
INSERT INTO "codes_extractor_kind" ("code") VALUES ('office');
--> statement-breakpoint
INSERT INTO "codes_extractor_kind" ("code") VALUES ('text');
--> statement-breakpoint
INSERT INTO "codes_extractor_kind" ("code") VALUES ('transcription');
--> statement-breakpoint
INSERT INTO "codes_extractor_kind" ("code") VALUES ('vision');
--> statement-breakpoint
INSERT INTO "codes_extractor_kind" ("code") VALUES ('web');
--> statement-breakpoint
INSERT INTO "codes_message_role" ("code") VALUES ('assistant');
--> statement-breakpoint
INSERT INTO "codes_message_role" ("code") VALUES ('user');
--> statement-breakpoint
INSERT INTO "codes_message_status" ("code") VALUES ('complete');
--> statement-breakpoint
INSERT INTO "codes_message_status" ("code") VALUES ('pending');
--> statement-breakpoint
INSERT INTO "codes_message_status" ("code") VALUES ('writing');
--> statement-breakpoint
INSERT INTO "codes_message_status" ("code") VALUES ('failed');
--> statement-breakpoint
INSERT INTO "codes_source_kind" ("code") VALUES ('archive');
--> statement-breakpoint
INSERT INTO "codes_source_kind" ("code") VALUES ('audio');
--> statement-breakpoint
INSERT INTO "codes_source_kind" ("code") VALUES ('code');
--> statement-breakpoint
INSERT INTO "codes_source_kind" ("code") VALUES ('document');
--> statement-breakpoint
INSERT INTO "codes_source_kind" ("code") VALUES ('image');
--> statement-breakpoint
INSERT INTO "codes_source_kind" ("code") VALUES ('link');
--> statement-breakpoint
INSERT INTO "codes_source_kind" ("code") VALUES ('note');
--> statement-breakpoint
INSERT INTO "codes_source_kind" ("code") VALUES ('other');
--> statement-breakpoint
INSERT INTO "codes_source_kind" ("code") VALUES ('pdf');
--> statement-breakpoint
INSERT INTO "codes_source_kind" ("code") VALUES ('slides');
--> statement-breakpoint
INSERT INTO "codes_source_kind" ("code") VALUES ('spreadsheet');
--> statement-breakpoint
INSERT INTO "codes_source_kind" ("code") VALUES ('text');
--> statement-breakpoint
INSERT INTO "codes_source_kind" ("code") VALUES ('video');
--> statement-breakpoint
INSERT INTO "codes_source_kind" ("code") VALUES ('web');
--> statement-breakpoint
INSERT INTO "codes_source_origin" ("code") VALUES ('attachment');
--> statement-breakpoint
INSERT INTO "codes_source_origin" ("code") VALUES ('import');
--> statement-breakpoint
INSERT INTO "codes_source_origin" ("code") VALUES ('note');
--> statement-breakpoint
INSERT INTO "codes_source_origin" ("code") VALUES ('recording');
--> statement-breakpoint
INSERT INTO "codes_source_origin" ("code") VALUES ('web');
--> statement-breakpoint
INSERT INTO "codes_title_source" ("code") VALUES ('generated');
--> statement-breakpoint
INSERT INTO "codes_title_source" ("code") VALUES ('provisional');
--> statement-breakpoint
INSERT INTO "codes_title_source" ("code") VALUES ('user');
--> statement-breakpoint
INSERT INTO "codes_version_origin" ("code") VALUES ('answer');
--> statement-breakpoint
INSERT INTO "codes_version_origin" ("code") VALUES ('edited');
--> statement-breakpoint
INSERT INTO "codes_version_origin" ("code") VALUES ('improve');
--> statement-breakpoint
INSERT INTO "codes_version_origin" ("code") VALUES ('instruction');
--> statement-breakpoint
INSERT INTO "codes_version_origin" ("code") VALUES ('summarize');
--> statement-breakpoint
INSERT INTO "codes_version_origin" ("code") VALUES ('typed');
--> statement-breakpoint
INSERT INTO "codes_version_origin" ("code") VALUES ('convert');
--> statement-breakpoint
INSERT INTO "themes" ("id", "definition", "builtin") VALUES ('t3-code', '{"version":1,"id":"t3-code","name":"T3 Code","light":{"search-match-background":"#ffde8b","search-match-foreground":"#21180a","search-match-active-background":"#eea52b","search-match-active-foreground":"#21180a","canvas":"#f0eee6","app-chrome-background":"#ffffff","toolbar-background":"#ffffff","toolbar-foreground":"#3d3d3a","toolbar-border":"#e8e6dc","toolbar-control":"#f0eee6","toolbar-control-foreground":"#3d3d3a","toolbar-control-hover":"#e8e6dc","background":"#ffffff","card":"#faf9f5","surface-raised":"#faf9f5","popover":"#ffffff","foreground":"#141413","card-foreground":"#141413","popover-foreground":"#141413","text-muted":"#73726c","border":"#e8e6dc","input":"#dad9d4","ring":"#8a6f52","primary":"#1f1e1d","primary-foreground":"#faf9f5","secondary":"#f0eee6","secondary-foreground":"#141413","muted":"#f0eee6","muted-foreground":"#73726c","placeholder":"#87867f","secondary-label":"#73726c","icon-muted":"#73726c","error":"#b53333","destructive":"#b53333","error-foreground":"#b53333","destructive-foreground":"#b53333","error-surface":"#f9ebe8","warning":"#b7791f","warning-foreground":"#8a5a12","warning-surface":"#f8f0dc","info":"#3f76a8","info-foreground":"#3f76a8","update-surface":"#eaf1f8","accent":"#f0eee6","accent-foreground":"#141413","message-surface":"#f0eee6","message-foreground":"#141413","message-action":"#1f1e1d","message-action-foreground":"#faf9f5","message-action-hover":"#3d3d3a","code-background":"#f5f4ed","code-foreground":"#141413","sidebar":"#f5f4ed","sidebar-foreground":"#141413","sidebar-muted-foreground":"#73726c","sidebar-control-surface":"#ffffff","sidebar-row-hover":"#efede4","sidebar-row-active":"#e8e6dc","sidebar-row-selected":"#ebe9df","sidebar-border":"#e8e6dc","terminal-background":"#fcfcfc","terminal-foreground":"#27272a","terminal-cursor":"#26384e","terminal-selection":"#d0d6dd","terminal-scrollbar":"#d6d6d6","terminal-scrollbar-hover":"#bdbdbd","success":"#4f7a4a","success-foreground":"#4f7a4a","sidebar-stage-fade":"#faf9f5"},"dark":{"search-match-background":"#8c6c1f","search-match-foreground":"#f5f5f5","search-match-active-background":"#eea52b","search-match-active-foreground":"#21180a","canvas":"#191817","app-chrome-background":"#1f1e1d","toolbar-background":"#1f1e1d","toolbar-foreground":"#c2c0b6","toolbar-border":"#3a3936","toolbar-control":"#2b2a28","toolbar-control-foreground":"#c2c0b6","toolbar-control-hover":"#353431","background":"#1f1e1d","card":"#2b2a28","surface-raised":"#2b2a28","popover":"#2b2a28","foreground":"#ece9e1","card-foreground":"#ece9e1","popover-foreground":"#ece9e1","text-muted":"#a6a39a","border":"#3a3936","input":"#474641","ring":"#c4a584","primary":"#ece9e1","primary-foreground":"#1f1e1d","secondary":"#2b2a28","secondary-foreground":"#ece9e1","muted":"#2b2a28","muted-foreground":"#a6a39a","placeholder":"#8f8c84","secondary-label":"#a6a39a","icon-muted":"#a6a39a","error":"#e8736b","destructive":"#d9544d","error-foreground":"#f0918a","destructive-foreground":"#f0918a","error-surface":"#3a2422","warning":"#d9a441","warning-foreground":"#e3b55c","warning-surface":"#3a3019","info":"#6a9bcc","info-foreground":"#8fb8e0","update-surface":"#232c36","accent":"#353431","accent-foreground":"#ece9e1","message-surface":"#2b2a28","message-foreground":"#ece9e1","message-action":"#ece9e1","message-action-foreground":"#1f1e1d","message-action-hover":"#ffffff","code-background":"#191817","code-foreground":"#ece9e1","sidebar":"#262624","sidebar-foreground":"#ece9e1","sidebar-muted-foreground":"#a6a39a","sidebar-control-surface":"#1f1e1d","sidebar-row-hover":"#2e2d2b","sidebar-row-active":"#3a3936","sidebar-row-selected":"#333230","sidebar-border":"#3a3936","terminal-background":"#191817","terminal-foreground":"#ece9e1","terminal-cursor":"#ece9e1","terminal-selection":"#4a4945","terminal-scrollbar":"#3a3936","terminal-scrollbar-hover":"#4a4945","success":"#8fb88a","success-foreground":"#8fb88a","sidebar-stage-fade":"#2b2a28"}}', 1);
--> statement-breakpoint
INSERT INTO "themes" ("id", "definition", "builtin") VALUES ('grove', '{"version":1,"id":"grove","name":"Grove","light":{"canvas":"oklch(0.972369 0.005497 157.15)","app-chrome-background":"oklch(0.972369 0.005497 157.15)","toolbar-background":"oklch(0.972369 0.005497 157.15)","toolbar-foreground":"oklch(0.222003 0.03479 328.979)","toolbar-border":"oklch(0.909438 0.021521 164.612)","toolbar-control":"oklch(0.936464 0.014601 163.554)","toolbar-control-foreground":"oklch(0.222003 0.03479 328.979)","toolbar-control-hover":"oklch(0.909438 0.021521 164.612)","background":"oklch(0.972369 0.005497 157.15)","card":"oklch(0.972369 0.005497 157.15)","surface-raised":"oklch(0.949276 0.004496 159.002)","popover":"oklch(0.932695 0.003778 160.944)","foreground":"oklch(0.222003 0.03479 328.979)","card-foreground":"oklch(0.222003 0.03479 328.979)","popover-foreground":"oklch(0.222003 0.03479 328.979)","text-muted":"oklch(0.540472 0.014944 326.176)","border":"oklch(0.864831 0.01312 167.255)","input":"oklch(0.829746 0.016084 168.234)","ring":"oklch(0.523295 0.112292 158.089)","primary":"oklch(0.523295 0.112292 158.089)","primary-foreground":"oklch(0.990339 0.008411 325.64)","secondary":"oklch(0.936464 0.014601 163.554)","secondary-foreground":"oklch(0.222003 0.03479 328.979)","muted":"oklch(0.945455 0.012308 162.879)","muted-foreground":"oklch(0.527266 0.012309 320.683)","placeholder":"oklch(0.529681 0.01551 326.299)","secondary-label":"oklch(0.540472 0.014944 326.176)","icon-muted":"oklch(0.540472 0.014944 326.176)","error":"oklch(0.637823 0.237287 25.436)","destructive":"oklch(0.637823 0.237287 25.436)","error-foreground":"oklch(0.509494 0.208583 28.513)","destructive-foreground":"oklch(0.509494 0.208583 28.513)","error-surface":"oklch(0.936968 0.014243 26.295)","warning":"oklch(0.772406 0.172798 65.367)","warning-foreground":"oklch(0.545036 0.155019 45.359)","warning-surface":"oklch(0.953175 0.02009 93.379)","info":"oklch(0.523295 0.112292 158.089)","info-foreground":"oklch(0.388012 0.080082 158.768)","update-surface":"oklch(0.900411 0.02384 164.795)","accent":"oklch(0.909438 0.021521 164.612)","accent-foreground":"oklch(0.222003 0.03479 328.979)","message-surface":"oklch(0.891377 0.026164 164.929)","message-foreground":"oklch(0.222003 0.03479 328.979)","message-action":"oklch(0.535028 0.106403 77.549)","message-action-foreground":"oklch(0.990339 0.008411 325.64)","message-action-hover":"oklch(0.488753 0.096536 77.829)","code-background":"oklch(0.955888 0.004783 158.391)","code-foreground":"oklch(0.222003 0.03479 328.979)","search-match-background":"oklch(0.915 0.11 85)","search-match-foreground":"oklch(0.216164 0.028283 77.423)","search-match-active-background":"oklch(0.774202 0.151946 74.331)","search-match-active-foreground":"oklch(0.216164 0.028283 77.423)","sidebar":"oklch(0.936464 0.014601 163.554)","sidebar-foreground":"oklch(0.222003 0.03479 328.979)","sidebar-muted-foreground":"oklch(0.515606 0.011938 318.897)","sidebar-control-surface":"oklch(0.88585 0.011734 166.331)","sidebar-row-hover":"oklch(0.886676 0.027374 164.983)","sidebar-row-active":"oklch(0.85335 0.03597 165.158)","sidebar-row-selected":"oklch(0.836654 0.040284 165.149)","sidebar-border":"oklch(0.860274 0.010287 168.339)","terminal-background":"oklch(0.972369 0.005497 157.15)","terminal-foreground":"oklch(0.222003 0.03479 328.979)","terminal-cursor":"oklch(0.523295 0.112292 158.089)","terminal-selection":"oklch(0.891377 0.026164 164.929)","terminal-scrollbar":"oklch(0.824752 0.001392 294.641)","terminal-scrollbar-hover":"oklch(0.755495 0.004415 318.776)"},"dark":{"canvas":"oklch(0.260865 0.02152 162.75)","app-chrome-background":"oklch(0.260865 0.02152 162.75)","toolbar-background":"oklch(0.260865 0.02152 162.75)","toolbar-foreground":"oklch(0.990339 0.008411 325.64)","toolbar-border":"oklch(0.464636 0.066083 158.72)","toolbar-control":"oklch(0.380487 0.048313 159.608)","toolbar-control-foreground":"oklch(0.990339 0.008411 325.64)","toolbar-control-hover":"oklch(0.437021 0.060312 158.962)","background":"oklch(0.260865 0.02152 162.75)","card":"oklch(0.260865 0.02152 162.75)","surface-raised":"oklch(0.363192 0.016572 165.32)","popover":"oklch(0.411828 0.014378 166.627)","foreground":"oklch(0.990339 0.008411 325.64)","card-foreground":"oklch(0.990339 0.008411 325.64)","popover-foreground":"oklch(0.990339 0.008411 325.64)","text-muted":"oklch(0.666747 0.004239 187.292)","border":"oklch(0.457475 0.044046 160.971)","input":"oklch(0.519849 0.049896 160.863)","ring":"oklch(0.796228 0.133058 157.319)","primary":"oklch(0.796228 0.133058 157.319)","primary-foreground":"oklch(0.222003 0.03479 328.979)","secondary":"oklch(0.380487 0.048313 159.608)","secondary-foreground":"oklch(0.990339 0.008411 325.64)","muted":"oklch(0.339728 0.039456 160.274)","muted-foreground":"oklch(0.715427 0.010896 171.428)","placeholder":"oklch(0.739243 0.002222 223.225)","secondary-label":"oklch(0.666747 0.004239 187.292)","icon-muted":"oklch(0.666747 0.004239 187.292)","error":"oklch(0.655108 0.221148 23.473)","destructive":"oklch(0.655108 0.221148 23.473)","error-foreground":"oklch(0.704237 0.187511 22.228)","destructive-foreground":"oklch(0.704237 0.187511 22.228)","error-surface":"oklch(0.312773 0.02923 32.121)","warning":"oklch(0.772406 0.172798 65.367)","warning-foreground":"oklch(0.829017 0.171221 81.038)","warning-surface":"oklch(0.345524 0.046882 99.736)","info":"oklch(0.796228 0.133058 157.319)","info-foreground":"oklch(0.86276 0.089288 159.704)","update-surface":"oklch(0.448116 0.062637 158.86)","accent":"oklch(0.437021 0.060312 158.962)","accent-foreground":"oklch(0.990339 0.008411 325.64)","message-surface":"oklch(0.470111 0.067221 158.676)","message-foreground":"oklch(0.990339 0.008411 325.64)","message-action":"oklch(0.791603 0.129713 83.299)","message-action-foreground":"oklch(0.222003 0.03479 328.979)","message-action-hover":"oklch(0.815227 0.117902 84.21)","code-background":"oklch(0.312979 0.018942 164.082)","code-foreground":"oklch(0.990339 0.008411 325.64)","search-match-background":"oklch(0.55 0.1 85)","search-match-foreground":"oklch(0.970151 0 0)","search-match-active-background":"oklch(0.774202 0.151946 74.331)","search-match-active-foreground":"oklch(0.216164 0.028283 77.423)","sidebar":"oklch(0.309925 0.032827 160.944)","sidebar-foreground":"oklch(0.990339 0.008411 325.64)","sidebar-muted-foreground":"oklch(0.711387 0.007643 175.89)","sidebar-control-surface":"oklch(0.432727 0.024549 163.654)","sidebar-row-hover":"oklch(0.374959 0.047124 159.686)","sidebar-row-active":"oklch(0.41688 0.056069 159.165)","sidebar-row-selected":"oklch(0.437466 0.060406 158.958)","sidebar-border":"oklch(0.569253 0.015933 167.062)","terminal-background":"oklch(0.260865 0.02152 162.75)","terminal-foreground":"oklch(0.990339 0.008411 325.64)","terminal-cursor":"oklch(0.796228 0.133058 157.319)","terminal-selection":"oklch(0.464636 0.066083 158.72)","terminal-scrollbar":"oklch(0.594692 0.006862 176.022)","terminal-scrollbar-hover":"oklch(0.687968 0.00354 193.55)"}}', 1);
--> statement-breakpoint
INSERT INTO "themes" ("id", "definition", "builtin") VALUES ('ocean', '{"version":1,"id":"ocean","name":"Ocean","light":{"canvas":"oklch(0.974199 0.002856 241.597)","app-chrome-background":"oklch(0.974199 0.002856 241.597)","toolbar-background":"oklch(0.974199 0.002856 241.597)","toolbar-foreground":"oklch(0.222003 0.03479 328.979)","toolbar-border":"oklch(0.91295 0.018827 241.836)","toolbar-control":"oklch(0.939254 0.01193 241.729)","toolbar-control-foreground":"oklch(0.222003 0.03479 328.979)","toolbar-control-hover":"oklch(0.91295 0.018827 241.836)","background":"oklch(0.974199 0.002856 241.597)","card":"oklch(0.974199 0.002856 241.597)","surface-raised":"oklch(0.951058 0.002962 258.339)","popover":"oklch(0.934442 0.003181 269.1)","foreground":"oklch(0.222003 0.03479 328.979)","card-foreground":"oklch(0.222003 0.03479 328.979)","popover-foreground":"oklch(0.222003 0.03479 328.979)","text-muted":"oklch(0.541555 0.017468 323.531)","border":"oklch(0.867646 0.013482 252.362)","input":"oklch(0.832939 0.017389 252.598)","ring":"oklch(0.536684 0.120219 247.01)","primary":"oklch(0.536684 0.120219 247.01)","primary-foreground":"oklch(0.990339 0.008411 325.64)","secondary":"oklch(0.939254 0.01193 241.729)","secondary-foreground":"oklch(0.222003 0.03479 328.979)","muted":"oklch(0.948004 0.009649 241.695)","muted-foreground":"oklch(0.528741 0.01828 313.823)","placeholder":"oklch(0.530733 0.01795 323.79)","secondary-label":"oklch(0.541555 0.017468 323.531)","icon-muted":"oklch(0.541555 0.017468 323.531)","error":"oklch(0.637823 0.237287 25.436)","destructive":"oklch(0.637823 0.237287 25.436)","error-foreground":"oklch(0.509494 0.208583 28.513)","destructive-foreground":"oklch(0.509494 0.208583 28.513)","error-surface":"oklch(0.938747 0.016377 7.186)","warning":"oklch(0.772406 0.172798 65.367)","warning-foreground":"oklch(0.546927 0.155556 45.359)","warning-surface":"oklch(0.954846 0.016009 81.731)","info":"oklch(0.536684 0.120219 247.01)","info-foreground":"oklch(0.397497 0.084999 246.523)","update-surface":"oklch(0.904165 0.021144 241.874)","accent":"oklch(0.91295 0.018827 241.836)","accent-foreground":"oklch(0.222003 0.03479 328.979)","message-surface":"oklch(0.895373 0.023469 241.913)","message-foreground":"oklch(0.222003 0.03479 328.979)","message-action":"oklch(0.493961 0.08175 201.584)","message-action-foreground":"oklch(0.990339 0.008411 325.64)","message-action-hover":"oklch(0.45151 0.074407 201.516)","code-background":"oklch(0.957684 0.002906 253.68)","code-foreground":"oklch(0.222003 0.03479 328.979)","search-match-background":"oklch(0.915 0.11 85)","search-match-foreground":"oklch(0.216164 0.028283 77.423)","search-match-active-background":"oklch(0.774202 0.151946 74.331)","search-match-active-foreground":"oklch(0.216164 0.028283 77.423)","sidebar":"oklch(0.939254 0.01193 241.729)","sidebar-foreground":"oklch(0.222003 0.03479 328.979)","sidebar-muted-foreground":"oklch(0.517366 0.018944 311.433)","sidebar-control-surface":"oklch(0.888479 0.011475 251.638)","sidebar-row-hover":"oklch(0.890798 0.024681 241.933)","sidebar-row-active":"oklch(0.858363 0.033325 242.089)","sidebar-row-selected":"oklch(0.842113 0.037689 242.174)","sidebar-border":"oklch(0.862823 0.011384 256.926)","terminal-background":"oklch(0.974199 0.002856 241.597)","terminal-foreground":"oklch(0.222003 0.03479 328.979)","terminal-cursor":"oklch(0.536684 0.120219 247.01)","terminal-selection":"oklch(0.895373 0.023469 241.913)","terminal-scrollbar":"oklch(0.826271 0.006191 305.456)","terminal-scrollbar-hover":"oklch(0.756866 0.008685 313.721)"},"dark":{"canvas":"oklch(0.242641 0.024125 250.573)","app-chrome-background":"oklch(0.242641 0.024125 250.573)","toolbar-background":"oklch(0.242641 0.024125 250.573)","toolbar-foreground":"oklch(0.990339 0.008411 325.64)","toolbar-border":"oklch(0.439946 0.0561 243.479)","toolbar-control":"oklch(0.358725 0.043145 244.911)","toolbar-control-foreground":"oklch(0.990339 0.008411 325.64)","toolbar-control-hover":"oklch(0.413315 0.051874 243.855)","background":"oklch(0.242641 0.024125 250.573)","card":"oklch(0.242641 0.024125 250.573)","surface-raised":"oklch(0.348439 0.019942 253.696)","popover":"oklch(0.398517 0.018232 255.72)","foreground":"oklch(0.990339 0.008411 325.64)","card-foreground":"oklch(0.990339 0.008411 325.64)","popover-foreground":"oklch(0.990339 0.008411 325.64)","text-muted":"oklch(0.652227 0.01149 273.31)","border":"oklch(0.438653 0.039496 245.44)","input":"oklch(0.500905 0.043574 244.781)","ring":"oklch(0.758933 0.105833 241.548)","primary":"oklch(0.758933 0.105833 241.548)","primary-foreground":"oklch(0.222003 0.03479 328.979)","secondary":"oklch(0.358725 0.043145 244.911)","secondary-foreground":"oklch(0.990339 0.008411 325.64)","muted":"oklch(0.319287 0.036766 246.065)","muted-foreground":"oklch(0.691936 0.016294 261.588)","placeholder":"oklch(0.721641 0.010192 281.271)","secondary-label":"oklch(0.652227 0.01149 273.31)","icon-muted":"oklch(0.652227 0.01149 273.31)","error":"oklch(0.655108 0.221148 23.473)","destructive":"oklch(0.655108 0.221148 23.473)","error-foreground":"oklch(0.702184 0.189226 22.228)","destructive-foreground":"oklch(0.702184 0.189226 22.228)","error-surface":"oklch(0.298933 0.036443 350.094)","warning":"oklch(0.772406 0.172798 65.367)","warning-foreground":"oklch(0.829017 0.171221 81.038)","warning-surface":"oklch(0.329449 0.028712 84.495)","info":"oklch(0.758933 0.105833 241.548)","info-foreground":"oklch(0.840844 0.069217 240.151)","update-surface":"oklch(0.424017 0.053575 243.695)","accent":"oklch(0.413315 0.051874 243.855)","accent-foreground":"oklch(0.990339 0.008411 325.64)","message-surface":"oklch(0.445224 0.056936 243.413)","message-foreground":"oklch(0.990339 0.008411 325.64)","message-action":"oklch(0.793363 0.105022 199.893)","message-action-foreground":"oklch(0.222003 0.03479 328.979)","message-action-hover":"oklch(0.815308 0.096174 199.862)","code-background":"oklch(0.29661 0.021883 251.968)","code-foreground":"oklch(0.990339 0.008411 325.64)","search-match-background":"oklch(0.55 0.1 85)","search-match-foreground":"oklch(0.970151 0 0)","search-match-active-background":"oklch(0.774202 0.151946 74.331)","search-match-active-foreground":"oklch(0.216164 0.028283 77.423)","sidebar":"oklch(0.290387 0.032043 247.274)","sidebar-foreground":"oklch(0.990339 0.008411 325.64)","sidebar-muted-foreground":"oklch(0.69099 0.01395 266.424)","sidebar-control-surface":"oklch(0.417822 0.02535 250.162)","sidebar-row-hover":"oklch(0.353381 0.042285 245.043)","sidebar-row-active":"oklch(0.393878 0.048778 244.179)","sidebar-row-selected":"oklch(0.413744 0.051943 243.848)","sidebar-border":"oklch(0.55859 0.019001 256.223)","terminal-background":"oklch(0.242641 0.024125 250.573)","terminal-foreground":"oklch(0.990339 0.008411 325.64)","terminal-cursor":"oklch(0.758933 0.105833 241.548)","terminal-selection":"oklch(0.439946 0.0561 243.479)","terminal-scrollbar":"oklch(0.58613 0.012959 267.22)","terminal-scrollbar-hover":"oklch(0.681569 0.010909 276.465)"}}', 1);
--> statement-breakpoint
INSERT INTO "themes" ("id", "definition", "builtin") VALUES ('ember', '{"version":1,"id":"ember","name":"Ember","light":{"canvas":"oklch(0.976527 0.002685 60.725)","app-chrome-background":"oklch(0.976527 0.002685 60.725)","toolbar-background":"oklch(0.976527 0.002685 60.725)","toolbar-foreground":"oklch(0.222003 0.03479 328.979)","toolbar-border":"oklch(0.916502 0.01832 49.597)","toolbar-control":"oklch(0.942267 0.01151 50.785)","toolbar-control-foreground":"oklch(0.222003 0.03479 328.979)","toolbar-control-hover":"oklch(0.916502 0.01832 49.597)","background":"oklch(0.976527 0.002685 60.725)","card":"oklch(0.976527 0.002685 60.725)","surface-raised":"oklch(0.953321 0.002701 42.266)","popover":"oklch(0.936659 0.002879 29.96)","foreground":"oklch(0.222003 0.03479 328.979)","card-foreground":"oklch(0.222003 0.03479 328.979)","popover-foreground":"oklch(0.222003 0.03479 328.979)","text-muted":"oklch(0.543023 0.017316 331.964)","border":"oklch(0.870631 0.013204 39.431)","input":"oklch(0.836213 0.017153 38.661)","ring":"oklch(0.552831 0.129438 44.656)","primary":"oklch(0.552831 0.129438 44.656)","primary-foreground":"oklch(0.990339 0.008411 325.64)","secondary":"oklch(0.942267 0.01151 50.785)","secondary-foreground":"oklch(0.222003 0.03479 328.979)","muted":"oklch(0.950842 0.009273 51.528)","muted-foreground":"oklch(0.530413 0.018453 341.181)","placeholder":"oklch(0.532339 0.017796 331.748)","secondary-label":"oklch(0.543023 0.017316 331.964)","icon-muted":"oklch(0.543023 0.017316 331.964)","error":"oklch(0.637823 0.237287 25.436)","destructive":"oklch(0.637823 0.237287 25.436)","error-foreground":"oklch(0.509494 0.208583 28.513)","destructive-foreground":"oklch(0.509494 0.208583 28.513)","error-surface":"oklch(0.941094 0.019938 19.375)","warning":"oklch(0.772406 0.172798 65.367)","warning-foreground":"oklch(0.549154 0.156188 45.359)","warning-surface":"oklch(0.957148 0.020843 76.702)","info":"oklch(0.552831 0.129438 44.656)","info-foreground":"oklch(0.408647 0.091207 45.037)","update-surface":"oklch(0.907902 0.020621 49.36)","accent":"oklch(0.916502 0.01832 49.597)","accent-foreground":"oklch(0.222003 0.03479 328.979)","message-surface":"oklch(0.899296 0.022939 49.163)","message-foreground":"oklch(0.222003 0.03479 328.979)","message-action":"oklch(0.516323 0.161628 24.82)","message-action-foreground":"oklch(0.990339 0.008411 325.64)","message-action-hover":"oklch(0.471223 0.145843 24.688)","code-background":"oklch(0.959965 0.002668 47.512)","code-foreground":"oklch(0.222003 0.03479 328.979)","search-match-background":"oklch(0.915 0.11 85)","search-match-foreground":"oklch(0.216164 0.028283 77.423)","search-match-active-background":"oklch(0.774202 0.151946 74.331)","search-match-active-foreground":"oklch(0.216164 0.028283 77.423)","sidebar":"oklch(0.942267 0.01151 50.785)","sidebar-foreground":"oklch(0.222003 0.03479 328.979)","sidebar-muted-foreground":"oklch(0.519146 0.019214 343.427)","sidebar-control-surface":"oklch(0.891332 0.011179 40.596)","sidebar-row-hover":"oklch(0.894819 0.024151 49.073)","sidebar-row-active":"oklch(0.863104 0.032855 48.586)","sidebar-row-selected":"oklch(0.84723 0.037292 48.403)","sidebar-border":"oklch(0.865593 0.011154 35.246)","terminal-background":"oklch(0.976527 0.002685 60.725)","terminal-foreground":"oklch(0.222003 0.03479 328.979)","terminal-cursor":"oklch(0.552831 0.129438 44.656)","terminal-selection":"oklch(0.899296 0.022939 49.163)","terminal-scrollbar":"oklch(0.828185 0.005884 349.533)","terminal-scrollbar-hover":"oklch(0.758584 0.008423 341.16)"},"dark":{"canvas":"oklch(0.245899 0.019144 42.044)","app-chrome-background":"oklch(0.245899 0.019144 42.044)","toolbar-background":"oklch(0.245899 0.019144 42.044)","toolbar-foreground":"oklch(0.990339 0.008411 325.64)","toolbar-border":"oklch(0.442681 0.0608 50.795)","toolbar-control":"oklch(0.361499 0.044052 49.515)","toolbar-control-foreground":"oklch(0.990339 0.008411 325.64)","toolbar-control-hover":"oklch(0.416048 0.055354 50.484)","background":"oklch(0.245899 0.019144 42.044)","card":"oklch(0.245899 0.019144 42.044)","surface-raised":"oklch(0.351262 0.01565 37.592)","popover":"oklch(0.401111 0.014308 34.896)","foreground":"oklch(0.990339 0.008411 325.64)","card-foreground":"oklch(0.990339 0.008411 325.64)","popover-foreground":"oklch(0.990339 0.008411 325.64)","text-muted":"oklch(0.654017 0.009505 13.287)","border":"oklch(0.44099 0.040202 48.807)","input":"oklch(0.503003 0.045721 49.44)","ring":"oklch(0.762174 0.124117 52.082)","primary":"oklch(0.762174 0.124117 52.082)","primary-foreground":"oklch(0.222003 0.03479 328.979)","secondary":"oklch(0.361499 0.044052 49.515)","secondary-foreground":"oklch(0.990339 0.008411 325.64)","muted":"oklch(0.322144 0.03574 48.309)","muted-foreground":"oklch(0.692479 0.015227 30.963)","placeholder":"oklch(0.723533 0.008741 4.515)","secondary-label":"oklch(0.654017 0.009505 13.287)","icon-muted":"oklch(0.654017 0.009505 13.287)","error":"oklch(0.655108 0.221148 23.473)","destructive":"oklch(0.655108 0.221148 23.473)","error-foreground":"oklch(0.702184 0.189226 22.228)","destructive-foreground":"oklch(0.702184 0.189226 22.228)","error-surface":"oklch(0.310955 0.059624 24.334)","warning":"oklch(0.772406 0.172798 65.367)","warning-foreground":"oklch(0.829017 0.171221 81.038)","warning-surface":"oklch(0.339137 0.055638 66.911)","info":"oklch(0.762174 0.124117 52.082)","info-foreground":"oklch(0.841456 0.079585 53.521)","update-surface":"oklch(0.426749 0.057547 50.618)","accent":"oklch(0.416048 0.055354 50.484)","accent-foreground":"oklch(0.990339 0.008411 325.64)","message-surface":"oklch(0.447961 0.061874 50.849)","message-foreground":"oklch(0.990339 0.008411 325.64)","message-action":"oklch(0.747955 0.135578 29.432)","message-action-foreground":"oklch(0.222003 0.03479 328.979)","message-action-hover":"oklch(0.775116 0.117953 29.014)","code-background":"oklch(0.299662 0.017229 39.973)","code-foreground":"oklch(0.990339 0.008411 325.64)","search-match-background":"oklch(0.55 0.1 85)","search-match-foreground":"oklch(0.970151 0 0)","search-match-active-background":"oklch(0.774202 0.151946 74.331)","search-match-active-foreground":"oklch(0.216164 0.028283 77.423)","sidebar":"oklch(0.293349 0.029554 46.882)","sidebar-foreground":"oklch(0.990339 0.008411 325.64)","sidebar-muted-foreground":"oklch(0.691874 0.012538 24.638)","sidebar-control-surface":"oklch(0.420227 0.022893 43.226)","sidebar-row-hover":"oklch(0.356163 0.042933 49.385)","sidebar-row-active":"oklch(0.396617 0.051353 50.201)","sidebar-row-selected":"oklch(0.416477 0.055442 50.489)","sidebar-border":"oklch(0.560372 0.016998 36.179)","terminal-background":"oklch(0.245899 0.019144 42.044)","terminal-foreground":"oklch(0.990339 0.008411 325.64)","terminal-cursor":"oklch(0.762174 0.124117 52.082)","terminal-selection":"oklch(0.442681 0.0608 50.795)","terminal-scrollbar":"oklch(0.587861 0.010463 20.444)","terminal-scrollbar-hover":"oklch(0.682876 0.009156 9.796)"}}', 1);
--> statement-breakpoint
INSERT INTO "themes" ("id", "definition", "builtin") VALUES ('iris', '{"version":1,"id":"iris","name":"Iris","light":{"canvas":"oklch(0.976531 0.003855 303.226)","app-chrome-background":"oklch(0.976531 0.003855 303.226)","toolbar-background":"oklch(0.976531 0.003855 303.226)","toolbar-foreground":"oklch(0.222003 0.03479 328.979)","toolbar-border":"oklch(0.914882 0.022965 299.986)","toolbar-control":"oklch(0.941387 0.014687 300.474)","toolbar-control-foreground":"oklch(0.222003 0.03479 328.979)","toolbar-control-hover":"oklch(0.914882 0.022965 299.986)","background":"oklch(0.976531 0.003855 303.226)","card":"oklch(0.976531 0.003855 303.226)","surface-raised":"oklch(0.953326 0.004536 307.676)","popover":"oklch(0.936665 0.005041 310.132)","foreground":"oklch(0.222003 0.03479 328.979)","card-foreground":"oklch(0.222003 0.03479 328.979)","popover-foreground":"oklch(0.222003 0.03479 328.979)","text-muted":"oklch(0.543042 0.018894 325.652)","border":"oklch(0.869608 0.018226 303.859)","input":"oklch(0.834773 0.023405 303.676)","ring":"oklch(0.525348 0.15373 294.176)","primary":"oklch(0.525348 0.15373 294.176)","primary-foreground":"oklch(0.990339 0.008411 325.64)","secondary":"oklch(0.941387 0.014687 300.474)","secondary-foreground":"oklch(0.222003 0.03479 328.979)","muted":"oklch(0.950194 0.011956 300.733)","muted-foreground":"oklch(0.529955 0.022319 321.556)","placeholder":"oklch(0.532177 0.019333 325.784)","secondary-label":"oklch(0.543042 0.018894 325.652)","icon-muted":"oklch(0.543042 0.018894 325.652)","error":"oklch(0.637823 0.237287 25.436)","destructive":"oklch(0.637823 0.237287 25.436)","error-foreground":"oklch(0.509494 0.208583 28.513)","destructive-foreground":"oklch(0.509494 0.208583 28.513)","error-surface":"oklch(0.941043 0.019582 4.235)","warning":"oklch(0.772406 0.172798 65.367)","warning-foreground":"oklch(0.549154 0.156188 45.359)","warning-surface":"oklch(0.957054 0.016197 69.932)","info":"oklch(0.525348 0.15373 294.176)","info-foreground":"oklch(0.389926 0.10825 294.547)","update-surface":"oklch(0.90602 0.025754 299.867)","accent":"oklch(0.914882 0.022965 299.986)","accent-foreground":"oklch(0.222003 0.03479 328.979)","message-surface":"oklch(0.897143 0.028558 299.758)","message-foreground":"oklch(0.222003 0.03479 328.979)","message-action":"oklch(0.516084 0.185229 340.776)","message-action-foreground":"oklch(0.990339 0.008411 325.64)","message-action-hover":"oklch(0.471003 0.16748 340.687)","code-background":"oklch(0.95997 0.004338 306.542)","code-foreground":"oklch(0.222003 0.03479 328.979)","search-match-background":"oklch(0.915 0.11 85)","search-match-foreground":"oklch(0.216164 0.028283 77.423)","search-match-active-background":"oklch(0.774202 0.151946 74.331)","search-match-active-foreground":"oklch(0.216164 0.028283 77.423)","sidebar":"oklch(0.941387 0.014687 300.474)","sidebar-foreground":"oklch(0.222003 0.03479 328.979)","sidebar-muted-foreground":"oklch(0.518417 0.023683 320.681)","sidebar-control-surface":"oklch(0.890512 0.0155 303.803)","sidebar-row-hover":"oklch(0.892522 0.030022 299.704)","sidebar-row-active":"oklch(0.85971 0.040501 299.36)","sidebar-row-selected":"oklch(0.843236 0.045818 299.198)","sidebar-border":"oklch(0.864805 0.015938 305.371)","terminal-background":"oklch(0.976531 0.003855 303.226)","terminal-foreground":"oklch(0.222003 0.03479 328.979)","terminal-cursor":"oklch(0.525348 0.15373 294.176)","terminal-selection":"oklch(0.897143 0.028558 299.758)","terminal-scrollbar":"oklch(0.828195 0.008526 318.858)","terminal-scrollbar-hover":"oklch(0.758596 0.010892 321.538)"},"dark":{"canvas":"oklch(0.225975 0.031062 293.741)","app-chrome-background":"oklch(0.225975 0.031062 293.741)","toolbar-background":"oklch(0.225975 0.031062 293.741)","toolbar-foreground":"oklch(0.990339 0.008411 325.64)","toolbar-border":"oklch(0.395417 0.085554 294.182)","toolbar-control":"oklch(0.325405 0.063614 294.23)","toolbar-control-foreground":"oklch(0.990339 0.008411 325.64)","toolbar-control-hover":"oklch(0.372436 0.07841 294.204)","background":"oklch(0.225975 0.031062 293.741)","card":"oklch(0.225975 0.031062 293.741)","surface-raised":"oklch(0.335291 0.026008 296.394)","popover":"oklch(0.386739 0.024023 297.509)","foreground":"oklch(0.990339 0.008411 325.64)","card-foreground":"oklch(0.990339 0.008411 325.64)","popover-foreground":"oklch(0.990339 0.008411 325.64)","text-muted":"oklch(0.640465 0.016197 304.171)","border":"oklch(0.40874 0.058536 295.893)","input":"oklch(0.46756 0.065775 296.265)","ring":"oklch(0.671712 0.169136 293.929)","primary":"oklch(0.671712 0.169136 293.929)","primary-foreground":"oklch(0.222003 0.03479 328.979)","secondary":"oklch(0.325405 0.063614 294.23)","secondary-foreground":"oklch(0.990339 0.008411 325.64)","muted":"oklch(0.291515 0.05276 294.209)","muted-foreground":"oklch(0.663321 0.025932 301.862)","placeholder":"oklch(0.706249 0.014508 306.607)","secondary-label":"oklch(0.640465 0.016197 304.171)","icon-muted":"oklch(0.640465 0.016197 304.171)","error":"oklch(0.655108 0.221148 23.473)","destructive":"oklch(0.655108 0.221148 23.473)","error-foreground":"oklch(0.702184 0.189226 22.228)","destructive-foreground":"oklch(0.702184 0.189226 22.228)","error-surface":"oklch(0.291658 0.054707 352.238)","warning":"oklch(0.772406 0.172798 65.367)","warning-foreground":"oklch(0.829017 0.171221 81.038)","warning-surface":"oklch(0.318952 0.033845 51.646)","info":"oklch(0.671712 0.169136 293.929)","info-foreground":"oklch(0.785032 0.108439 296.344)","update-surface":"oklch(0.381668 0.081286 294.195)","accent":"oklch(0.372436 0.07841 294.204)","accent-foreground":"oklch(0.990339 0.008411 325.64)","message-surface":"oklch(0.399975 0.086965 294.177)","message-foreground":"oklch(0.990339 0.008411 325.64)","message-action":"oklch(0.789904 0.130063 337.621)","message-action-foreground":"oklch(0.222003 0.03479 328.979)","message-action-hover":"oklch(0.813537 0.114101 337.23)","code-background":"oklch(0.281873 0.028308 295.193)","code-foreground":"oklch(0.990339 0.008411 325.64)","search-match-background":"oklch(0.55 0.1 85)","search-match-foreground":"oklch(0.970151 0 0)","search-match-active-background":"oklch(0.774202 0.151946 74.331)","search-match-active-foreground":"oklch(0.216164 0.028283 77.423)","sidebar":"oklch(0.266743 0.044689 294.138)","sidebar-foreground":"oklch(0.990339 0.008411 325.64)","sidebar-muted-foreground":"oklch(0.668773 0.021522 302.949)","sidebar-control-surface":"oklch(0.399977 0.035678 297.031)","sidebar-row-hover":"oklch(0.320808 0.062152 294.23)","sidebar-row-active":"oklch(0.355677 0.073167 294.217)","sidebar-row-selected":"oklch(0.372806 0.078525 294.203)","sidebar-border":"oklch(0.545895 0.027522 299.871)","terminal-background":"oklch(0.225975 0.031062 293.741)","terminal-foreground":"oklch(0.990339 0.008411 325.64)","terminal-cursor":"oklch(0.671712 0.169136 293.929)","terminal-selection":"oklch(0.395417 0.085554 294.182)","terminal-scrollbar":"oklch(0.578663 0.017888 302.229)","terminal-scrollbar-hover":"oklch(0.676012 0.015271 305.433)"}}', 1);
--> statement-breakpoint
INSERT INTO "themes" ("id", "definition", "builtin") VALUES ('tokyo-night', '{"version":1,"id":"tokyo-night","name":"Tokyo Night","light":{"canvas":"#d0d5e3","background":"#e1e2e7","foreground":"#365fbd","card":"#e1e2e7","card-foreground":"#365fbd","popover":"#e9eaf0","popover-foreground":"#365fbd","primary":"#2462b6","primary-foreground":"#ffffff","secondary":"#c4c8da","secondary-foreground":"#2d4f9d","muted":"#e9eaf0","muted-foreground":"#526196","accent":"#c4c8da","accent-foreground":"#2d4f9d","border":"#b7bfd4","input":"#b7bfd4","ring":"#2462b6","sidebar":"#d0d5e3","sidebar-foreground":"#3257ae","sidebar-muted-foreground":"#4c5989","sidebar-control-surface":"#d0d5e3","sidebar-row-hover":"#c4c8da","sidebar-row-active":"#c7d0e0","sidebar-row-selected":"#c7d0e0","sidebar-border":"#b7bfd4","error":"#ae3b3b","error-foreground":"#a03636","error-surface":"#ded2d7","destructive":"#c64343","destructive-foreground":"#ae3b3b","success":"#506a34","success-foreground":"#506a34","warning":"#7a5e36","warning-foreground":"#715732","warning-surface":"#d9d6d6","info":"#2462b6","info-foreground":"#2462b6","surface-raised":"#e9eaf0","app-chrome-background":"#d0d5e3","toolbar-background":"#d0d5e3","toolbar-foreground":"#3257ae","toolbar-border":"#b7bfd4","toolbar-control":"#c4c8da","toolbar-control-foreground":"#2d4f9d","toolbar-control-hover":"#c7d0e0","placeholder":"#526196","secondary-label":"#526196","icon-muted":"#526196","sidebar-stage-fade":"#d0d5e3","code-background":"#d0d5e3","code-foreground":"#3257ae","media-overlay":"#000000","media-foreground":"#ffffff","control-on-destructive":"#ffffff","text-muted":"#526196","update-surface":"#c7d0e0","message-surface":"#e9eaf0","message-foreground":"#365fbd","message-action":"#2462b6","message-action-foreground":"#ffffff","message-action-hover":"#215aa7","search-match-background":"#d9d6d6","search-match-foreground":"#3258b0","search-match-active-background":"#8c6c3e","search-match-active-foreground":"#f8f9fb","terminal-background":"#d0d5e3","terminal-foreground":"#3257ae","terminal-cursor":"#2462b6","terminal-selection":"#c7d0e0","terminal-scrollbar":"#b7bfd4","terminal-scrollbar-hover":"#6172b0"},"dark":{"canvas":"#16161e","background":"#1a1b26","foreground":"#c0caf5","card":"#1a1b26","card-foreground":"#c0caf5","popover":"#24283b","popover-foreground":"#c0caf5","primary":"#7aa2f7","primary-foreground":"#16161e","secondary":"#292e42","secondary-foreground":"#c0caf5","muted":"#24283b","muted-foreground":"#a9b1d6","accent":"#292e42","accent-foreground":"#c0caf5","border":"#343b58","input":"#343b58","ring":"#7aa2f7","sidebar":"#16161e","sidebar-foreground":"#c0caf5","sidebar-muted-foreground":"#a9b1d6","sidebar-control-surface":"#16161e","sidebar-row-hover":"#292e42","sidebar-row-active":"#2d3650","sidebar-row-selected":"#2d3650","sidebar-border":"#343b58","error":"#f7768e","error-foreground":"#f7768e","error-surface":"#302430","destructive":"#f7768e","destructive-foreground":"#f7768e","success":"#9ece6a","success-foreground":"#9ece6a","warning":"#e0af68","warning-foreground":"#e0af68","warning-surface":"#2e2a2d","info":"#7aa2f7","info-foreground":"#7aa2f7","surface-raised":"#24283b","app-chrome-background":"#16161e","toolbar-background":"#16161e","toolbar-foreground":"#c0caf5","toolbar-border":"#343b58","toolbar-control":"#292e42","toolbar-control-foreground":"#c0caf5","toolbar-control-hover":"#2d3650","placeholder":"#a9b1d6","secondary-label":"#a9b1d6","icon-muted":"#a9b1d6","sidebar-stage-fade":"#16161e","code-background":"#16161e","code-foreground":"#c0caf5","media-overlay":"#000000","media-foreground":"#ffffff","control-on-destructive":"#16161e","text-muted":"#a9b1d6","update-surface":"#2d3650","message-surface":"#24283b","message-foreground":"#c0caf5","message-action":"#7aa2f7","message-action-foreground":"#16161e","message-action-hover":"#85a9f8","search-match-background":"#2e2a2d","search-match-foreground":"#c0caf5","search-match-active-background":"#e0af68","search-match-active-foreground":"#16161e","terminal-background":"#16161e","terminal-foreground":"#c0caf5","terminal-cursor":"#7aa2f7","terminal-selection":"#2d3650","terminal-scrollbar":"#343b58","terminal-scrollbar-hover":"#a9b1d6"}}', 1);
--> statement-breakpoint
INSERT INTO "themes" ("id", "definition", "builtin") VALUES ('catppuccin', '{"version":1,"id":"catppuccin","name":"Catppuccin","light":{"canvas":"#e6e9ef","background":"#eff1f5","foreground":"#4c4f69","card":"#eff1f5","card-foreground":"#4c4f69","popover":"#eff1f5","popover-foreground":"#4c4f69","primary":"#8839ef","primary-foreground":"#ffffff","secondary":"#dce0e8","secondary-foreground":"#4c4f69","muted":"#eff1f5","muted-foreground":"#686b80","accent":"#dce0e8","accent-foreground":"#4c4f69","border":"#bcc0cc","input":"#bcc0cc","ring":"#8839ef","sidebar":"#e6e9ef","sidebar-foreground":"#4c4f69","sidebar-muted-foreground":"#63667a","sidebar-control-surface":"#e6e9ef","sidebar-row-hover":"#dce0e8","sidebar-row-active":"#e1d7f4","sidebar-row-selected":"#e1d7f4","sidebar-border":"#bcc0cc","error":"#d20f39","error-foreground":"#c10e34","error-surface":"#ecdae2","destructive":"#d20f39","destructive-foreground":"#d20f39","success":"#317b21","success-foreground":"#317b21","warning":"#955f13","warning-foreground":"#8f5b13","warning-surface":"#ede7df","info":"#8839ef","info-foreground":"#8839ef","surface-raised":"#eff1f5","app-chrome-background":"#e6e9ef","toolbar-background":"#e6e9ef","toolbar-foreground":"#4c4f69","toolbar-border":"#bcc0cc","toolbar-control":"#dce0e8","toolbar-control-foreground":"#4c4f69","toolbar-control-hover":"#e1d7f4","placeholder":"#686b80","secondary-label":"#686b80","icon-muted":"#686b80","sidebar-stage-fade":"#e6e9ef","code-background":"#e6e9ef","code-foreground":"#4c4f69","media-overlay":"#000000","media-foreground":"#ffffff","control-on-destructive":"#ffffff","text-muted":"#686b80","update-surface":"#e1d7f4","message-surface":"#eff1f5","message-foreground":"#4c4f69","message-action":"#8839ef","message-action-foreground":"#ffffff","message-action-hover":"#7d34dc","search-match-background":"#ede7df","search-match-foreground":"#4c4f69","search-match-active-background":"#df8e1d","search-match-active-foreground":"#353637","terminal-background":"#e6e9ef","terminal-foreground":"#4c4f69","terminal-cursor":"#8839ef","terminal-selection":"#e1d7f4","terminal-scrollbar":"#bcc0cc","terminal-scrollbar-hover":"#6c6f85"},"dark":{"canvas":"#181825","background":"#1e1e2e","foreground":"#cdd6f4","card":"#1e1e2e","card-foreground":"#cdd6f4","popover":"#313244","popover-foreground":"#cdd6f4","primary":"#cba6f7","primary-foreground":"#181825","secondary":"#313244","secondary-foreground":"#cdd6f4","muted":"#313244","muted-foreground":"#a6adc8","accent":"#313244","accent-foreground":"#cdd6f4","border":"#45475a","input":"#45475a","ring":"#cba6f7","sidebar":"#181825","sidebar-foreground":"#cdd6f4","sidebar-muted-foreground":"#a6adc8","sidebar-control-surface":"#181825","sidebar-row-hover":"#313244","sidebar-row-active":"#413956","sidebar-row-selected":"#413956","sidebar-border":"#45475a","error":"#f38ba8","error-foreground":"#f38ba8","error-surface":"#33293a","destructive":"#f38ba8","destructive-foreground":"#f38ba8","success":"#a6e3a1","success-foreground":"#a6e3a1","warning":"#f9e2af","warning-foreground":"#f9e2af","warning-surface":"#34323b","info":"#cba6f7","info-foreground":"#cba6f7","surface-raised":"#313244","app-chrome-background":"#181825","toolbar-background":"#181825","toolbar-foreground":"#cdd6f4","toolbar-border":"#45475a","toolbar-control":"#313244","toolbar-control-foreground":"#cdd6f4","toolbar-control-hover":"#413956","placeholder":"#a6adc8","secondary-label":"#a6adc8","icon-muted":"#a6adc8","sidebar-stage-fade":"#181825","code-background":"#181825","code-foreground":"#cdd6f4","media-overlay":"#000000","media-foreground":"#ffffff","control-on-destructive":"#181825","text-muted":"#a6adc8","update-surface":"#413956","message-surface":"#313244","message-foreground":"#cdd6f4","message-action":"#cba6f7","message-action-foreground":"#181825","message-action-hover":"#cfadf8","search-match-background":"#34323b","search-match-foreground":"#cdd6f4","search-match-active-background":"#f9e2af","search-match-active-foreground":"#181825","terminal-background":"#181825","terminal-foreground":"#cdd6f4","terminal-cursor":"#cba6f7","terminal-selection":"#413956","terminal-scrollbar":"#45475a","terminal-scrollbar-hover":"#a6adc8"}}', 1);
--> statement-breakpoint
INSERT INTO "themes" ("id", "definition", "builtin") VALUES ('rose-pine', '{"version":1,"id":"rose-pine","name":"Rosé Pine","light":{"canvas":"#f8f0e7","background":"#faf4ed","foreground":"#464261","card":"#faf4ed","card-foreground":"#464261","popover":"#fffaf3","popover-foreground":"#464261","primary":"#79668e","primary-foreground":"#ffffff","secondary":"#f2e9e1","secondary-foreground":"#464261","muted":"#fffaf3","muted-foreground":"#6f6c87","accent":"#f2e9e1","accent-foreground":"#464261","border":"#dfdad9","input":"#dfdad9","ring":"#79668e","sidebar":"#f2e9e1","sidebar-foreground":"#464261","sidebar-muted-foreground":"#68657e","sidebar-control-surface":"#f8f0e7","sidebar-row-hover":"#f2e9e1","sidebar-row-active":"#e8e0e0","sidebar-row-selected":"#e8e0e0","sidebar-border":"#dfdad9","error":"#a0586d","error-foreground":"#975366","error-surface":"#f3e6e2","destructive":"#b4637a","destructive-foreground":"#a0586d","success":"#286983","success-foreground":"#286983","warning":"#966421","warning-foreground":"#8f6020","warning-surface":"#f8ebdb","info":"#79668e","info-foreground":"#79668e","surface-raised":"#fffaf3","app-chrome-background":"#f8f0e7","toolbar-background":"#f8f0e7","toolbar-foreground":"#464261","toolbar-border":"#dfdad9","toolbar-control":"#f2e9e1","toolbar-control-foreground":"#464261","toolbar-control-hover":"#e8e0e0","placeholder":"#6f6c87","secondary-label":"#6f6c87","icon-muted":"#6f6c87","sidebar-stage-fade":"#f2e9e1","code-background":"#f8f0e7","code-foreground":"#464261","media-overlay":"#000000","media-foreground":"#ffffff","control-on-destructive":"#0d0d0d","text-muted":"#6f6c87","update-surface":"#e8e0e0","message-surface":"#fffaf3","message-foreground":"#464261","message-action":"#79668e","message-action-foreground":"#ffffff","message-action-hover":"#6f5e83","search-match-background":"#f8ebdb","search-match-foreground":"#464261","search-match-active-background":"#ea9d34","search-match-active-foreground":"#403e3c","terminal-background":"#f8f0e7","terminal-foreground":"#464261","terminal-cursor":"#79668e","terminal-selection":"#e8e0e0","terminal-scrollbar":"#dfdad9","terminal-scrollbar-hover":"#797593"},"dark":{"canvas":"#16141f","background":"#191724","foreground":"#e0def4","card":"#191724","card-foreground":"#e0def4","popover":"#1f1d2e","popover-foreground":"#e0def4","primary":"#c4a7e7","primary-foreground":"#16141f","secondary":"#26233a","secondary-foreground":"#e0def4","muted":"#1f1d2e","muted-foreground":"#908caa","accent":"#26233a","accent-foreground":"#e0def4","border":"#403d52","input":"#403d52","ring":"#c4a7e7","sidebar":"#16141f","sidebar-foreground":"#e0def4","sidebar-muted-foreground":"#908caa","sidebar-control-surface":"#16141f","sidebar-row-hover":"#26233a","sidebar-row-active":"#3b344b","sidebar-row-selected":"#3b344b","sidebar-border":"#403d52","error":"#eb6f92","error-foreground":"#eb6f92","error-surface":"#2e202f","destructive":"#eb6f92","destructive-foreground":"#eb6f92","success":"#9ccfd8","success-foreground":"#9ccfd8","warning":"#f6c177","warning-foreground":"#f6c177","warning-surface":"#2f282c","info":"#c4a7e7","info-foreground":"#c4a7e7","surface-raised":"#1f1d2e","app-chrome-background":"#16141f","toolbar-background":"#16141f","toolbar-foreground":"#e0def4","toolbar-border":"#403d52","toolbar-control":"#26233a","toolbar-control-foreground":"#e0def4","toolbar-control-hover":"#3b344b","placeholder":"#908caa","secondary-label":"#908caa","icon-muted":"#908caa","sidebar-stage-fade":"#16141f","code-background":"#16141f","code-foreground":"#e0def4","media-overlay":"#000000","media-foreground":"#ffffff","control-on-destructive":"#16141f","text-muted":"#908caa","update-surface":"#3b344b","message-surface":"#1f1d2e","message-foreground":"#e0def4","message-action":"#c4a7e7","message-action-foreground":"#16141f","message-action-hover":"#c9aee9","search-match-background":"#2f282c","search-match-foreground":"#e0def4","search-match-active-background":"#f6c177","search-match-active-foreground":"#16141f","terminal-background":"#16141f","terminal-foreground":"#e0def4","terminal-cursor":"#c4a7e7","terminal-selection":"#3b344b","terminal-scrollbar":"#403d52","terminal-scrollbar-hover":"#908caa"}}', 1);
--> statement-breakpoint
INSERT INTO "themes" ("id", "definition", "builtin") VALUES ('nord', '{"version":1,"id":"nord","name":"Nord","light":{"canvas":"#e5e9f0","background":"#eceff4","foreground":"#2e3440","card":"#eceff4","card-foreground":"#2e3440","popover":"#f4f6fa","popover-foreground":"#2e3440","primary":"#4f6c90","primary-foreground":"#ffffff","secondary":"#d8dee9","secondary-foreground":"#2e3440","muted":"#f4f6fa","muted-foreground":"#4c566a","accent":"#d8dee9","accent-foreground":"#2e3440","border":"#c3cddb","input":"#c3cddb","ring":"#4f6c90","sidebar":"#e5e9f0","sidebar-foreground":"#2e3440","sidebar-muted-foreground":"#4c566a","sidebar-control-surface":"#e5e9f0","sidebar-row-hover":"#d8dee9","sidebar-row-active":"#d6dde6","sidebar-row-selected":"#d6dde6","sidebar-border":"#c3cddb","error":"#a2525a","error-foreground":"#974d54","error-surface":"#e8e1e6","destructive":"#bf616a","destructive-foreground":"#a2525a","success":"#607053","success-foreground":"#607053","warning":"#786847","warning-foreground":"#766646","warning-surface":"#ecebea","info":"#4f6c90","info-foreground":"#4f6c90","surface-raised":"#f4f6fa","app-chrome-background":"#e5e9f0","toolbar-background":"#e5e9f0","toolbar-foreground":"#2e3440","toolbar-border":"#c3cddb","toolbar-control":"#d8dee9","toolbar-control-foreground":"#2e3440","toolbar-control-hover":"#d6dde6","placeholder":"#4c566a","secondary-label":"#4c566a","icon-muted":"#4c566a","sidebar-stage-fade":"#e5e9f0","code-background":"#e5e9f0","code-foreground":"#2e3440","media-overlay":"#000000","media-foreground":"#ffffff","control-on-destructive":"#0f0f0f","text-muted":"#4c566a","update-surface":"#d6dde6","message-surface":"#f4f6fa","message-foreground":"#2e3440","message-action":"#4f6c90","message-action-foreground":"#ffffff","message-action-hover":"#496384","search-match-background":"#ecebea","search-match-foreground":"#2e3440","search-match-active-background":"#ebcb8b","search-match-active-foreground":"#555659","terminal-background":"#e5e9f0","terminal-foreground":"#2e3440","terminal-cursor":"#4f6c90","terminal-selection":"#d6dde6","terminal-scrollbar":"#c3cddb","terminal-scrollbar-hover":"#4c566a"},"dark":{"canvas":"#282e39","background":"#2e3440","foreground":"#eceff4","card":"#2e3440","card-foreground":"#eceff4","popover":"#3b4252","popover-foreground":"#eceff4","primary":"#88c0d0","primary-foreground":"#282e39","secondary":"#3b4252","secondary-foreground":"#eceff4","muted":"#3b4252","muted-foreground":"#b8c2d4","accent":"#3b4252","accent-foreground":"#eceff4","border":"#4c566a","input":"#4c566a","ring":"#88c0d0","sidebar":"#282e39","sidebar-foreground":"#eceff4","sidebar-muted-foreground":"#b8c2d4","sidebar-control-surface":"#282e39","sidebar-row-hover":"#3b4252","sidebar-row-active":"#40505d","sidebar-row-selected":"#40505d","sidebar-border":"#4c566a","error":"#d08c92","error-foreground":"#d5979d","error-surface":"#3d3944","destructive":"#bf616a","destructive-foreground":"#d08c92","success":"#a3be8c","success-foreground":"#a3be8c","warning":"#ebcb8b","warning-foreground":"#ebcb8b","warning-surface":"#414348","info":"#88c0d0","info-foreground":"#88c0d0","surface-raised":"#3b4252","app-chrome-background":"#282e39","toolbar-background":"#282e39","toolbar-foreground":"#eceff4","toolbar-border":"#4c566a","toolbar-control":"#3b4252","toolbar-control-foreground":"#eceff4","toolbar-control-hover":"#40505d","placeholder":"#b8c2d4","secondary-label":"#b8c2d4","icon-muted":"#b8c2d4","sidebar-stage-fade":"#282e39","code-background":"#282e39","code-foreground":"#eceff4","media-overlay":"#000000","media-foreground":"#ffffff","control-on-destructive":"#0f1116","text-muted":"#b8c2d4","update-surface":"#40505d","message-surface":"#3b4252","message-foreground":"#eceff4","message-action":"#88c0d0","message-action-foreground":"#282e39","message-action-hover":"#92c5d4","search-match-background":"#414348","search-match-foreground":"#eceff4","search-match-active-background":"#ebcb8b","search-match-active-foreground":"#282e39","terminal-background":"#282e39","terminal-foreground":"#eceff4","terminal-cursor":"#88c0d0","terminal-selection":"#40505d","terminal-scrollbar":"#4c566a","terminal-scrollbar-hover":"#b8c2d4"}}', 1);
--> statement-breakpoint
CREATE INDEX `ai_usage_run_id` ON `ai_usage` (`runId`);
--> statement-breakpoint
CREATE INDEX `ai_usage_timestamp` ON `ai_usage` (`timestamp`);
--> statement-breakpoint
CREATE TRIGGER authored_source_blocks_delete BEFORE DELETE ON blocks WHEN EXISTS(SELECT 1 FROM (SELECT source_id,revision,snapshot_id FROM "note_reply_sources" UNION ALL SELECT source_id,revision,snapshot_id FROM "note_context_sources" UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM "page_inputs" WHERE source_id IS NOT NULL UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE source_id IS NOT NULL UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM learning_practice_inputs WHERE source_id IS NOT NULL) p WHERE p.snapshot_id=OLD.document_id) BEGIN SELECT RAISE(ABORT,'exact evidence pins source extraction'); END;
--> statement-breakpoint
CREATE TRIGGER authored_source_blocks_insert BEFORE INSERT ON blocks WHEN EXISTS(SELECT 1 FROM "page_inputs" WHERE source_snapshot_id=NEW.document_id) BEGIN SELECT RAISE(ABORT,'authored provenance pins exact source extraction'); END;
--> statement-breakpoint
CREATE TRIGGER authored_source_blocks_update BEFORE UPDATE ON blocks WHEN EXISTS(SELECT 1 FROM (SELECT source_id,revision,snapshot_id FROM "note_reply_sources" UNION ALL SELECT source_id,revision,snapshot_id FROM "note_context_sources" UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM "page_inputs" WHERE source_id IS NOT NULL UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE source_id IS NOT NULL UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM learning_practice_inputs WHERE source_id IS NOT NULL) p WHERE p.snapshot_id=OLD.document_id) BEGIN SELECT RAISE(ABORT,'exact evidence pins source extraction'); END;
--> statement-breakpoint
CREATE TRIGGER authored_source_content_snapshots_delete BEFORE DELETE ON content_snapshots WHEN EXISTS(SELECT 1 FROM (SELECT source_id,revision,snapshot_id FROM "note_reply_sources" UNION ALL SELECT source_id,revision,snapshot_id FROM "note_context_sources" UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM "page_inputs" WHERE source_id IS NOT NULL UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE source_id IS NOT NULL UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM learning_practice_inputs WHERE source_id IS NOT NULL) p WHERE p.snapshot_id=OLD.id) BEGIN SELECT RAISE(ABORT,'exact evidence pins source extraction'); END;
--> statement-breakpoint
CREATE TRIGGER authored_source_content_snapshots_update BEFORE UPDATE ON content_snapshots WHEN EXISTS(SELECT 1 FROM (SELECT source_id,revision,snapshot_id FROM "note_reply_sources" UNION ALL SELECT source_id,revision,snapshot_id FROM "note_context_sources" UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM "page_inputs" WHERE source_id IS NOT NULL UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE source_id IS NOT NULL UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM learning_practice_inputs WHERE source_id IS NOT NULL) p WHERE p.snapshot_id=OLD.id) BEGIN SELECT RAISE(ABORT,'exact evidence pins source extraction'); END;
--> statement-breakpoint
CREATE TRIGGER authored_source_revision_update BEFORE UPDATE ON source_snapshots WHEN EXISTS(SELECT 1 FROM "page_inputs" WHERE source_id=OLD.source_id AND source_revision=OLD.revision) BEGIN SELECT RAISE(ABORT,'authored provenance pins exact source revision'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `blocks_document_editing_id_unique` ON `blocks` (`document_id`,`editing_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `blocks_document_id_ordinal_unique` ON `blocks` (`document_id`,`ordinal`);
--> statement-breakpoint
CREATE TRIGGER catalog_native_material_delete BEFORE DELETE ON materials BEGIN DELETE FROM catalog_fts WHERE kind='material' AND target_id=old.id; DELETE FROM catalog_fts WHERE kind='question' AND target_id IN (SELECT q.id FROM material_quiz_questions q JOIN material_versions v ON v.id=q.version_id WHERE v.material_id=old.id); END;
--> statement-breakpoint
CREATE TRIGGER catalog_native_material_update AFTER UPDATE OF title,archived_at ON materials WHEN NOT EXISTS(SELECT 1 FROM material_deletion_members WHERE material_id=NEW.id)
BEGIN
 DELETE FROM catalog_fts WHERE kind='material' AND target_id=new.id;
 DELETE FROM catalog_fts WHERE kind='question' AND target_id IN (SELECT q.id FROM material_quiz_questions q JOIN material_versions v ON v.id=q.version_id WHERE v.material_id=new.id);
 INSERT INTO catalog_fts SELECT m.title,'material',m.id,NULL FROM materials m WHERE m.id=new.id AND m.archived_at IS NULL AND EXISTS (SELECT 1 FROM material_versions v WHERE v.material_id=m.id AND v.status='published');
 INSERT INTO catalog_fts SELECT q.prompt,'question',q.id,NULL FROM materials m JOIN material_versions v ON v.material_id=m.id JOIN material_quiz_questions q ON q.version_id=v.id WHERE m.id=new.id AND m.archived_at IS NULL AND v.status='published' AND v.number=(SELECT max(h.number) FROM material_versions h WHERE h.material_id=m.id AND h.status='published');
END;
--> statement-breakpoint
CREATE TRIGGER catalog_native_question_delete BEFORE DELETE ON material_quiz_questions BEGIN DELETE FROM catalog_fts WHERE kind='question' AND target_id=old.id; END;
--> statement-breakpoint
CREATE TRIGGER catalog_native_version_delete AFTER DELETE ON material_versions WHEN NOT EXISTS(SELECT 1 FROM material_deletion_members WHERE material_id=OLD.material_id)
BEGIN
 DELETE FROM catalog_fts WHERE kind='material' AND target_id=old.material_id;
 DELETE FROM catalog_fts WHERE kind='question' AND target_id IN (SELECT q.id FROM material_quiz_questions q JOIN material_versions v ON v.id=q.version_id WHERE v.material_id=old.material_id);
 INSERT INTO catalog_fts SELECT m.title,'material',m.id,NULL FROM materials m WHERE m.id=old.material_id AND m.archived_at IS NULL AND EXISTS (SELECT 1 FROM material_versions v WHERE v.material_id=m.id AND v.status='published');
 INSERT INTO catalog_fts SELECT q.prompt,'question',q.id,NULL FROM materials m JOIN material_versions v ON v.material_id=m.id JOIN material_quiz_questions q ON q.version_id=v.id WHERE m.id=old.material_id AND m.archived_at IS NULL AND v.status='published' AND v.number=(SELECT max(h.number) FROM material_versions h WHERE h.material_id=m.id AND h.status='published');
END;
--> statement-breakpoint
CREATE TRIGGER catalog_native_version_insert AFTER INSERT ON material_versions WHEN NOT EXISTS(SELECT 1 FROM material_deletion_members WHERE material_id=NEW.material_id)
BEGIN
 DELETE FROM catalog_fts WHERE kind='material' AND target_id=new.material_id;
 DELETE FROM catalog_fts WHERE kind='question' AND target_id IN (SELECT q.id FROM material_quiz_questions q JOIN material_versions v ON v.id=q.version_id WHERE v.material_id=new.material_id);
 INSERT INTO catalog_fts SELECT m.title,'material',m.id,NULL FROM materials m WHERE m.id=new.material_id AND m.archived_at IS NULL AND EXISTS (SELECT 1 FROM material_versions v WHERE v.material_id=m.id AND v.status='published');
 INSERT INTO catalog_fts SELECT q.prompt,'question',q.id,NULL FROM materials m JOIN material_versions v ON v.material_id=m.id JOIN material_quiz_questions q ON q.version_id=v.id WHERE m.id=new.material_id AND m.archived_at IS NULL AND v.status='published' AND v.number=(SELECT max(h.number) FROM material_versions h WHERE h.material_id=m.id AND h.status='published');
END;
--> statement-breakpoint
CREATE TRIGGER catalog_native_version_update AFTER UPDATE OF status,number ON material_versions WHEN NOT EXISTS(SELECT 1 FROM material_deletion_members WHERE material_id=NEW.material_id)
BEGIN
 DELETE FROM catalog_fts WHERE kind='material' AND target_id=new.material_id;
 DELETE FROM catalog_fts WHERE kind='question' AND target_id IN (SELECT q.id FROM material_quiz_questions q JOIN material_versions v ON v.id=q.version_id WHERE v.material_id=new.material_id);
 INSERT INTO catalog_fts SELECT m.title,'material',m.id,NULL FROM materials m WHERE m.id=new.material_id AND m.archived_at IS NULL AND EXISTS (SELECT 1 FROM material_versions v WHERE v.material_id=m.id AND v.status='published');
 INSERT INTO catalog_fts SELECT q.prompt,'question',q.id,NULL FROM materials m JOIN material_versions v ON v.material_id=m.id JOIN material_quiz_questions q ON q.version_id=v.id WHERE m.id=new.material_id AND m.archived_at IS NULL AND v.status='published' AND v.number=(SELECT max(h.number) FROM material_versions h WHERE h.material_id=m.id AND h.status='published');
END;
--> statement-breakpoint
CREATE TRIGGER catalog_project_delete AFTER DELETE ON projects BEGIN DELETE FROM catalog_fts WHERE kind='project' AND target_id=old.id; END;
--> statement-breakpoint
CREATE TRIGGER catalog_project_insert AFTER INSERT ON projects BEGIN INSERT INTO catalog_fts VALUES(new.name, 'project', new.id, new.id); END;
--> statement-breakpoint
CREATE TRIGGER catalog_project_update AFTER UPDATE OF name ON projects BEGIN DELETE FROM catalog_fts WHERE kind='project' AND target_id=old.id; INSERT INTO catalog_fts VALUES(new.name, 'project', new.id, new.id); END;
--> statement-breakpoint
CREATE TRIGGER catalog_source_delete AFTER DELETE ON sources BEGIN DELETE FROM catalog_fts WHERE kind='source' AND target_id=old.id; END;
--> statement-breakpoint
CREATE TRIGGER catalog_source_insert AFTER INSERT ON sources BEGIN INSERT INTO catalog_fts VALUES(new.name, 'source', new.id, new.project_id); END;
--> statement-breakpoint
CREATE TRIGGER catalog_source_update AFTER UPDATE OF name,project_id ON sources BEGIN DELETE FROM catalog_fts WHERE kind='source' AND target_id=OLD.id; INSERT INTO catalog_fts VALUES(NEW.name,'source',NEW.id,NEW.project_id); END;
--> statement-breakpoint
CREATE INDEX `chunks_content_hash_idx` ON `chunks` (`content_hash`);
--> statement-breakpoint
CREATE UNIQUE INDEX `chunks_document_id_ordinal_unique` ON `chunks` (`document_id`,`ordinal`);
--> statement-breakpoint
CREATE TRIGGER chunks_fts_ad AFTER DELETE ON chunks BEGIN
    INSERT INTO chunks_fts (chunks_fts, rowid, text) VALUES ('delete', old.id, old.text);
END;
--> statement-breakpoint
CREATE TRIGGER chunks_fts_ai AFTER INSERT ON chunks BEGIN
    INSERT INTO chunks_fts (rowid, text) VALUES (new.id, new.text);
END;
--> statement-breakpoint
CREATE TRIGGER chunks_fts_au AFTER UPDATE OF text ON chunks BEGIN
    INSERT INTO chunks_fts (chunks_fts, rowid, text) VALUES ('delete', old.id, old.text);
    INSERT INTO chunks_fts (rowid, text) VALUES (new.id, new.text);
END;
--> statement-breakpoint
CREATE INDEX `citations_source_idx` ON `citations` (`source_id`);
--> statement-breakpoint
CREATE TRIGGER document_asset_insert AFTER INSERT ON blocks WHEN new.kind='image'
BEGIN
INSERT INTO document_assets(document_id,block_id,source_id,revision)
SELECT new.document_id,new.editing_id,CAST(json_extract(new.content,'$.sourceId') AS INTEGER),json_extract(new.content,'$.revision');
END;
--> statement-breakpoint
CREATE TRIGGER document_asset_kind BEFORE INSERT ON document_assets
WHEN NOT EXISTS(SELECT 1 FROM blocks b WHERE b.document_id=new.document_id AND b.editing_id=new.block_id AND b.kind='image' AND CAST(json_extract(b.content,'$.sourceId') AS INTEGER)=new.source_id AND json_extract(b.content,'$.revision')=new.revision) OR NOT EXISTS(SELECT 1 FROM source_snapshots ss WHERE ss.source_id=new.source_id AND ss.revision=new.revision AND ss.kind='image' AND lower(ss.mime) LIKE 'image/%')
BEGIN SELECT RAISE(ABORT, 'managed image revision is unavailable'); END;
--> statement-breakpoint
CREATE TRIGGER document_asset_snapshot_delete BEFORE DELETE ON source_snapshots
WHEN EXISTS(SELECT 1 FROM document_assets a WHERE a.source_id=old.source_id AND a.revision=old.revision)
BEGIN SELECT RAISE(ABORT, 'retained document asset is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER document_asset_snapshot_update BEFORE UPDATE ON source_snapshots
WHEN EXISTS(SELECT 1 FROM document_assets a WHERE a.source_id=old.source_id AND a.revision=old.revision)
BEGIN SELECT RAISE(ABORT, 'retained document asset is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER document_asset_update AFTER UPDATE OF content,kind,editing_id,document_id ON blocks
BEGIN
DELETE FROM document_assets WHERE document_id=old.document_id AND block_id=old.editing_id;
INSERT INTO document_assets(document_id,block_id,source_id,revision)
SELECT new.document_id,new.editing_id,CAST(json_extract(new.content,'$.sourceId') AS INTEGER),json_extract(new.content,'$.revision') WHERE new.kind='image';
END;
--> statement-breakpoint
CREATE TRIGGER document_asset_update_forbidden BEFORE UPDATE ON document_assets
BEGIN SELECT RAISE(ABORT, 'asset associations follow canonical blocks'); END;
--> statement-breakpoint
CREATE INDEX `documents_source_id_idx` ON "content_snapshots" (`source_id`,`id`);
--> statement-breakpoint
CREATE TRIGGER generation_history_publication BEFORE UPDATE ON material_generation_requests WHEN EXISTS(SELECT 1 FROM material_history_requests WHERE request_id=OLD.id) AND NOT((NEW.cancelled=1 AND NEW.payload='{}' AND NEW.result_version_id IS NULL AND NEW.result_hash IS NULL) OR (NEW.result_version_id IS NULL AND NEW.result_hash IS NULL AND NEW.payload IS OLD.payload AND NEW.cancelled IS OLD.cancelled)) BEGIN SELECT RAISE(ABORT,'retired generation cannot publish'); END;
--> statement-breakpoint
CREATE INDEX `integration_imports_created_idx` ON `integration_imports` (`created_at`,`id`);
--> statement-breakpoint
CREATE TRIGGER learning_practice_answer_immutable
BEFORE UPDATE OF answer ON material_quiz_responses
WHEN NEW.answer IS NOT OLD.answer AND EXISTS (
  SELECT 1 FROM learning_practice_slots p JOIN projects owner ON owner.id = p.project_id
  WHERE p.attempt_id = OLD.attempt_id AND p.status = 'answered'
)
BEGIN SELECT RAISE(ABORT, 'committed practice answers are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_control_identity
BEFORE UPDATE ON learning_practice_controls
WHEN NEW.project_id IS NOT OLD.project_id
  OR (OLD.enabled = 1 AND NEW.epoch IS NOT OLD.epoch)
  OR (OLD.enabled = 0 AND NEW.enabled = 1 AND NEW.epoch = OLD.epoch)
BEGIN SELECT RAISE(ABORT, 'practice control requires a fresh epoch'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_control_retained
BEFORE DELETE ON learning_practice_controls
WHEN EXISTS (SELECT 1 FROM projects WHERE id = OLD.project_id)
BEGIN SELECT RAISE(ABORT, 'practice control is retained'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_failure_clear
BEFORE UPDATE OF failure_kind ON learning_practice_slots
WHEN OLD.failure_kind IS NOT NULL AND NEW.failure_kind IS NULL
  AND NEW.generation_attempt = OLD.generation_attempt
  AND NEW.status = 'pending'
BEGIN SELECT RAISE(ABORT, 'practice failures require an explicit retry'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_inputs_available BEFORE INSERT ON learning_practice_inputs
WHEN NEW."page_version_id" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "page_versions" v JOIN "pages" d ON d.id=v."page_id"
WHERE v.id=NEW."page_version_id" AND v.status='published' AND d.archived_at IS NULL
AND NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'exact authored learning input is unavailable'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_inputs_capture BEFORE INSERT ON learning_practice_inputs
WHEN NOT EXISTS(SELECT 1 FROM learning_practice_slots p WHERE p.id=NEW.slot_id AND p.status IN ('pending','ready')
 AND json_extract(p.inputs,'$['||NEW.position||'].kind')=CASE WHEN NEW.note_context_id IS NOT NULL THEN 'note' WHEN NEW."page_version_id" IS NULL THEN 'source' ELSE 'page' END
 AND json_extract(p.inputs,'$['||NEW.position||'].contextId') IS NEW.note_context_id
 AND json_extract(p.inputs,'$['||NEW.position||'].versionId') IS CASE WHEN NEW."page_version_id" IS NULL THEN NULL ELSE CAST(NEW."page_version_id" AS TEXT) END
 AND json_extract(p.inputs,'$['||NEW.position||'].sourceId') IS CASE WHEN NEW.source_id IS NULL THEN NULL ELSE CAST(NEW.source_id AS TEXT) END
 AND json_extract(p.inputs,'$['||NEW.position||'].revision') IS CASE WHEN NEW.source_revision IS NULL THEN NULL ELSE CAST(NEW.source_revision AS TEXT) END
 AND json_extract(p.inputs,'$['||NEW.position||'].snapshotId') IS CASE WHEN NEW.source_snapshot_id IS NULL THEN NULL ELSE CAST(NEW.source_snapshot_id AS TEXT) END)
BEGIN SELECT RAISE(ABORT,'practice evidence does not match exact capture'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_inputs_immutable BEFORE UPDATE ON learning_practice_inputs
BEGIN SELECT RAISE(ABORT,'exact learning inputs are immutable'); END;
--> statement-breakpoint
CREATE INDEX `learning_practice_inputs_page` ON `learning_practice_inputs` (`page_version_id`);
--> statement-breakpoint
CREATE TRIGGER learning_practice_inputs_retained BEFORE DELETE ON learning_practice_inputs
WHEN EXISTS(SELECT 1 FROM learning_practice_slots p JOIN learning_practice_controls c ON c.project_id=p.project_id AND c.epoch=p.epoch
 WHERE p.id=OLD.slot_id AND p.status IN ('pending','ready') AND c.enabled=1)
BEGIN SELECT RAISE(ABORT,'active practice evidence is retained'); END;
--> statement-breakpoint
CREATE INDEX `learning_practice_inputs_source` ON `learning_practice_inputs` (`source_id`,`source_revision`,`source_snapshot_id`);
--> statement-breakpoint
CREATE TRIGGER learning_practice_retry_capture
BEFORE INSERT ON learning_practice_slots
WHEN NEW.generation_attempt != 0 OR NEW.failure_kind IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'practice slots start with an unfailed first generation'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_retry_transition
BEFORE UPDATE OF generation_attempt ON learning_practice_slots
WHEN NEW.generation_attempt IS NOT OLD.generation_attempt AND (
  OLD.status != 'pending' OR NEW.status != 'pending'
  OR OLD.failure_kind IS NULL OR NEW.failure_kind IS NOT NULL
  OR typeof(NEW.generation_attempt) != 'integer'
  OR NEW.generation_attempt != OLD.generation_attempt + 1
  OR NEW.generation_attempt > 9007199254740991
)
BEGIN SELECT RAISE(ABORT, 'practice retry must advance a failed generation exactly once'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_selection_delete
BEFORE DELETE ON material_quiz_selections
WHEN ((EXISTS (
  SELECT 1 FROM learning_practice_slots p JOIN projects owner ON owner.id = p.project_id
  WHERE p.attempt_id = OLD.attempt_id AND p.status = 'answered'
)) AND NOT (EXISTS(SELECT 1 FROM material_deletion_members dm JOIN material_deletions d ON d.material_id=dm.deletion_id WHERE dm.material_id=(SELECT material_id FROM material_versions WHERE id=(SELECT version_id FROM material_quiz_attempts WHERE id=OLD.attempt_id)) AND d.status IN ('pending','failed')))) AND NOT (EXISTS(SELECT 1 FROM material_history_members m JOIN material_history_prunes p ON p.operation_id=m.operation_id WHERE m.version_id=(SELECT version_id FROM material_quiz_attempts WHERE id=OLD.attempt_id) AND p.status IN ('pending','failed')))
BEGIN SELECT RAISE(ABORT, 'committed practice answers are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_selection_insert
BEFORE INSERT ON material_quiz_selections
WHEN EXISTS (SELECT 1 FROM learning_practice_slots p WHERE p.attempt_id = NEW.attempt_id AND p.status = 'answered')
BEGIN SELECT RAISE(ABORT, 'committed practice answers are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_selection_update
BEFORE UPDATE ON material_quiz_selections
WHEN EXISTS (SELECT 1 FROM learning_practice_slots p WHERE p.attempt_id IN (OLD.attempt_id, NEW.attempt_id) AND p.status = 'answered')
BEGIN SELECT RAISE(ABORT, 'committed practice answers are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_slot_answer
BEFORE UPDATE OF status ON learning_practice_slots
WHEN NEW.status = 'answered' AND OLD.status != 'answered' AND NOT EXISTS (
  SELECT 1 FROM material_quiz_responses r WHERE r.attempt_id = NEW.attempt_id AND r.version_id = NEW.version_id
)
BEGIN SELECT RAISE(ABORT, 'practice answer requires a canonical response'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_slot_capture
BEFORE INSERT ON learning_practice_slots
WHEN NEW.status != 'pending' OR NEW.version_id IS NOT NULL OR NEW.attempt_id IS NOT NULL
  OR NEW.kind IS NOT CASE WHEN NEW.ordinal % 3 = 2 THEN 'open' ELSE 'choice' END
  OR NOT EXISTS (SELECT 1 FROM learning_practice_controls c WHERE c.project_id = NEW.project_id AND c.epoch = NEW.epoch AND c.enabled = 1)
  OR (SELECT COUNT(*) FROM learning_practice_slots p WHERE p.project_id = NEW.project_id AND p.epoch = NEW.epoch AND p.status IN ('pending','ready')) >= 2
  OR NEW.ordinal != (SELECT COALESCE(MAX(p.ordinal) + 1, 0) FROM learning_practice_slots p WHERE p.project_id = NEW.project_id AND p.epoch = NEW.epoch)
  OR json_type(NEW.inputs) IS NOT 'array' OR json_array_length(NEW.inputs) NOT BETWEEN 1 AND 20
  OR (SELECT COUNT(DISTINCT value) FROM json_each(NEW.inputs)) != json_array_length(NEW.inputs)
  OR EXISTS(SELECT 1 FROM json_each(NEW.inputs) j WHERE
    (json_extract(j.value,'$.kind')='page' AND NOT EXISTS(
      SELECT 1 FROM "page_versions" v JOIN "pages" d ON d.id=v."page_id"
      JOIN "project_pages" p ON p."page_id"=d.id AND p.project_id=NEW.project_id
      WHERE CAST(v.id AS TEXT)=json_extract(j.value,'$.versionId') AND v.status='published' AND d.archived_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=v.id)))
    OR (json_extract(j.value,'$.kind')='source' AND NOT EXISTS(
      SELECT 1 FROM source_extraction_revisions e JOIN sources s ON s.id=e.source_id
      WHERE CAST(e.source_id AS TEXT)=json_extract(j.value,'$.sourceId') AND CAST(e.revision AS TEXT)=json_extract(j.value,'$.revision')
      AND CAST(e.snapshot_id AS TEXT)=json_extract(j.value,'$.snapshotId') AND s.project_id=NEW.project_id))
    OR (json_extract(j.value,'$.kind')='note' AND NOT EXISTS(
      SELECT 1 FROM note_run_contexts c JOIN project_notes p ON p.note_id=c.note_id
      WHERE c.request_id=json_extract(j.value,'$.contextId') AND p.project_id=NEW.project_id
      AND c.intent_key='study-evidence/'||c.request_id
      AND NOT EXISTS(SELECT 1 FROM note_deletions d WHERE d.note_id=c.note_id)))
    OR json_extract(j.value,'$.kind') IS NULL OR json_extract(j.value,'$.kind') NOT IN ('source','page','note'))
BEGIN SELECT RAISE(ABORT, 'invalid or unbounded practice slot capture'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_slot_immutable
BEFORE UPDATE ON learning_practice_slots
WHEN ((NEW.id IS NOT OLD.id OR NEW.project_id IS NOT OLD.project_id OR NEW.epoch IS NOT OLD.epoch
  OR NEW.ordinal IS NOT OLD.ordinal OR NEW.kind IS NOT OLD.kind OR NEW.inputs IS NOT OLD.inputs
  OR (OLD.version_id IS NOT NULL AND (NEW.version_id IS NOT OLD.version_id OR NEW.attempt_id IS NOT OLD.attempt_id))
  OR (OLD.status IN ('answered','cancelled') AND NEW.status IS NOT OLD.status)
  OR (OLD.status = 'ready' AND NEW.status NOT IN ('ready','answered','cancelled'))
  OR (OLD.status = 'pending' AND NEW.status NOT IN ('pending','ready','cancelled'))) AND NOT (EXISTS(SELECT 1 FROM material_versions v JOIN material_deletion_members d ON d.material_id=v.material_id WHERE v.id=OLD.version_id) AND NEW.status='cancelled' AND NEW.version_id IS NULL AND NEW.attempt_id IS NULL AND NEW.id IS OLD.id AND NEW.project_id IS OLD.project_id AND NEW.epoch IS OLD.epoch AND NEW.ordinal IS OLD.ordinal AND NEW.kind IS OLD.kind AND NEW.inputs IS OLD.inputs AND NEW.generation_attempt IS OLD.generation_attempt AND NEW.failure_kind IS OLD.failure_kind)) AND NOT (EXISTS(SELECT 1 FROM material_history_members h JOIN material_history_prunes p ON p.operation_id=h.operation_id WHERE h.version_id=OLD.version_id AND p.status IN ('pending','failed')) AND NEW.status='cancelled' AND NEW.version_id IS NULL AND NEW.attempt_id IS NULL AND NEW.id IS OLD.id AND NEW.project_id IS OLD.project_id AND NEW.epoch IS OLD.epoch AND NEW.ordinal IS OLD.ordinal AND NEW.kind IS OLD.kind AND NEW.inputs IS OLD.inputs AND NEW.generation_attempt IS OLD.generation_attempt AND NEW.failure_kind IS OLD.failure_kind)
BEGIN SELECT RAISE(ABORT, 'practice slot intent and receipts are immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `learning_practice_slot_ordinal` ON `learning_practice_slots` (`project_id`,`epoch`,`ordinal`);
--> statement-breakpoint
CREATE TRIGGER learning_practice_slot_publication
BEFORE UPDATE OF version_id,attempt_id,status ON learning_practice_slots
WHEN OLD.version_id IS NULL AND NEW.version_id IS NOT NULL AND (
  NEW.status != 'ready' OR NOT EXISTS (
    SELECT 1 FROM learning_practice_controls c JOIN material_generation_scopes g ON g.id = c.epoch AND g.project_id = c.project_id
    JOIN material_versions v ON v.id = NEW.version_id AND EXISTS(SELECT 1 FROM project_materials pm WHERE pm.material_id=v.material_id AND pm.project_id=c.project_id)
    JOIN material_generation_requests r ON r.id = NEW.id AND r.project_id = c.project_id AND r.result_version_id = v.id
    JOIN material_quiz_attempts a ON a.id = NEW.attempt_id AND a.version_id = v.id
    WHERE c.project_id = NEW.project_id AND c.epoch = NEW.epoch AND c.enabled = 1 AND g.enabled = 1
      AND v.status = 'published' AND v.kind = 'quiz' AND v.generation_request_id = NEW.id
      AND json_extract(r.payload, '$.scopeId') = NEW.epoch
      AND json_extract(r.payload, '$.questionSpec.count') = 1 AND json_extract(r.payload, '$.questionSpec.kind') = NEW.kind
      AND json_extract(r.payload, '$.inputs') = json(NEW.inputs)
      AND (SELECT COUNT(*) FROM material_quiz_questions q WHERE q.version_id = v.id) = 1
      AND NOT EXISTS (SELECT 1 FROM material_quiz_questions q WHERE q.version_id = v.id AND ((NEW.kind = 'open' AND q.kind != 'open') OR (NEW.kind = 'choice' AND q.kind NOT IN ('single_choice','multiple_choice'))))
  )
)
BEGIN SELECT RAISE(ABORT, 'practice publication does not match its slot'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_slot_retained
BEFORE DELETE ON learning_practice_slots
WHEN EXISTS (SELECT 1 FROM projects WHERE id = OLD.project_id)
BEGIN SELECT RAISE(ABORT, 'practice slot is retained'); END;
--> statement-breakpoint
CREATE INDEX `learning_practice_slot_status` ON `learning_practice_slots` (`project_id`,`epoch`,`status`);
--> statement-breakpoint
CREATE TRIGGER material_attempt_complete_answers BEFORE UPDATE OF status ON material_quiz_attempts
WHEN new.status='completed' AND EXISTS(SELECT 1 FROM material_quiz_responses r WHERE r.attempt_id=new.id AND r.question_kind IN ('single_choice','multiple_choice','true_false') AND NOT EXISTS(SELECT 1 FROM material_quiz_selections s WHERE s.attempt_id=r.attempt_id AND s.question_id=r.question_id))
BEGIN SELECT RAISE(ABORT, 'choice responses require a selection before completion'); END;
--> statement-breakpoint
CREATE TRIGGER material_attempt_delete BEFORE DELETE ON material_quiz_attempts
WHEN ((old.status='completed' AND EXISTS(SELECT 1 FROM material_versions v WHERE v.id=old.version_id AND v.status='published')) AND NOT (EXISTS(SELECT 1 FROM material_deletion_members dm JOIN material_deletions d ON d.material_id=dm.deletion_id WHERE dm.material_id=(SELECT material_id FROM material_versions WHERE id=OLD.version_id) AND d.status IN ('pending','failed')))) AND NOT (EXISTS(SELECT 1 FROM material_history_members m JOIN material_history_prunes p ON p.operation_id=m.operation_id WHERE m.version_id=OLD.version_id AND p.status IN ('pending','failed')))
BEGIN SELECT RAISE(ABORT, 'completed attempts cannot be deleted'); END;
--> statement-breakpoint
CREATE TRIGGER material_attempt_identity BEFORE UPDATE ON material_quiz_attempts
WHEN old.status='completed' OR new.id IS NOT old.id OR new.version_id IS NOT old.version_id OR new.started_at IS NOT old.started_at
BEGIN SELECT RAISE(ABORT, 'completed attempts and attempt identities are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_attempt_published BEFORE INSERT ON material_quiz_attempts
WHEN NOT EXISTS(SELECT 1 FROM material_versions v WHERE v.id=new.version_id AND v.status='published') OR new.status != 'in_progress'
BEGIN SELECT RAISE(ABORT, 'quiz attempts must start on a published quiz'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `material_card_identities_material` ON `material_card_identities` (`id`,`material_id`);
--> statement-breakpoint
CREATE INDEX `material_card_identities_material_fk` ON `material_card_identities` (`material_id`,`kind`);
--> statement-breakpoint
CREATE TRIGGER material_card_identity_update BEFORE UPDATE ON material_card_identities
WHEN new.id IS NOT old.id OR new.material_id IS NOT old.material_id OR new.kind IS NOT old.kind
BEGIN SELECT RAISE(ABORT, 'card identity ownership is immutable'); END;
--> statement-breakpoint
CREATE INDEX `material_card_reviews_card_time` ON `material_card_reviews` (`card_id`,`reviewed_at`);
--> statement-breakpoint
CREATE INDEX `material_card_reviews_entry_fk` ON `material_card_reviews` (`version_id`,`card_id`);
--> statement-breakpoint
CREATE TRIGGER material_card_reviews_history_insert BEFORE INSERT ON material_card_reviews WHEN EXISTS(SELECT 1 FROM material_history_members WHERE version_id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'pruned practice content is unavailable'); END;
--> statement-breakpoint
CREATE INDEX `material_card_schedules_due` ON `material_card_schedules` (`due`);
--> statement-breakpoint
CREATE TRIGGER material_deletion_identity BEFORE UPDATE ON material_deletions
WHEN NEW.material_id IS NOT OLD.material_id OR NEW.operation_id IS NOT OLD.operation_id OR NEW.selection IS NOT OLD.selection OR NEW.created_at IS NOT OLD.created_at
 OR (OLD.status='completed' AND (NEW.status IS NOT OLD.status OR NEW.phase IS NOT OLD.phase OR NEW.attempt IS NOT OLD.attempt OR NEW.completed_at IS NOT OLD.completed_at OR NEW.error_kind IS NOT OLD.error_kind))
BEGIN SELECT RAISE(ABORT,'deletion identity is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_deletion_member_valid BEFORE INSERT ON material_deletion_members
WHEN NOT EXISTS(SELECT 1 FROM material_deletions d JOIN json_each(d.selection) i WHERE d.material_id=NEW.deletion_id AND d.status='pending' AND CAST(i.value AS INTEGER)=NEW.material_id)
BEGIN SELECT RAISE(ABORT,'deletion member requires exact accepted selection'); END;
--> statement-breakpoint
CREATE TRIGGER material_deletion_members_delete_retained BEFORE DELETE ON material_deletion_members BEGIN SELECT RAISE(ABORT,'deletion ownership is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_deletion_members_update_retained BEFORE UPDATE ON material_deletion_members BEGIN SELECT RAISE(ABORT,'deletion ownership is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_deletion_publication BEFORE UPDATE OF status ON material_versions WHEN NEW.status='published' AND OLD.status!='published' AND (EXISTS(SELECT 1 FROM material_deletion_members WHERE material_id=NEW.material_id) OR EXISTS(SELECT 1 FROM material_deletion_requests WHERE request_id=NEW.generation_request_id)) BEGIN SELECT RAISE(ABORT,'deleted learning artifact cannot publish'); END;
--> statement-breakpoint
CREATE TRIGGER material_deletion_requests_delete_retained BEFORE DELETE ON material_deletion_requests BEGIN SELECT RAISE(ABORT,'deletion ownership is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_deletion_requests_owned BEFORE INSERT ON material_deletion_requests
WHEN NOT EXISTS(SELECT 1 FROM material_deletions p WHERE p.material_id=NEW.deletion_id AND p.status='pending') OR NOT(
(NEW.kind='generation' AND EXISTS(SELECT 1 FROM material_versions v JOIN material_deletion_members m ON m.material_id=v.material_id WHERE v.generation_request_id=NEW.request_id AND m.deletion_id=NEW.deletion_id))
OR (NEW.kind='publication' AND EXISTS(SELECT 1 FROM workflow_events e JOIN material_versions v ON CAST(v.id AS TEXT)=json_extract(e.payload,'$.materialVersionId') JOIN material_deletion_members m ON m.material_id=v.material_id WHERE e.correlation_id=NEW.request_id AND e.type='MaterialPublished' AND m.deletion_id=NEW.deletion_id))
OR (NEW.kind='learning' AND (EXISTS(SELECT 1 FROM learning_practice_slots p JOIN material_versions v ON v.id=p.version_id JOIN material_deletion_members m ON m.material_id=v.material_id WHERE p.id=NEW.request_id AND m.deletion_id=NEW.deletion_id) OR EXISTS(SELECT 1 FROM workflow_events e JOIN material_quiz_attempts a ON CAST(a.id AS TEXT)=json_extract(e.payload,'$.attemptId') JOIN material_versions v ON v.id=a.version_id JOIN material_deletion_members m ON m.material_id=v.material_id WHERE e.correlation_id=NEW.request_id AND e.type='QuizAnswerSubmitted' AND m.deletion_id=NEW.deletion_id))))
BEGIN SELECT RAISE(ABORT,'retirement requires exact learning ownership'); END;
--> statement-breakpoint
CREATE TRIGGER material_deletion_requests_update_retained BEFORE UPDATE ON material_deletion_requests BEGIN SELECT RAISE(ABORT,'deletion ownership is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_deletion_retained BEFORE DELETE ON material_deletions
BEGIN SELECT RAISE(ABORT,'deletion barrier is retained'); END;
--> statement-breakpoint
CREATE TRIGGER material_deletion_search AFTER INSERT ON material_deletion_members BEGIN DELETE FROM catalog_fts WHERE (kind='material' AND target_id=NEW.material_id) OR (kind='question' AND target_id IN(SELECT q.id FROM material_quiz_questions q JOIN material_versions v ON v.id=q.version_id WHERE v.material_id=NEW.material_id)); END;
--> statement-breakpoint
CREATE TRIGGER material_deletion_title BEFORE UPDATE ON materials
WHEN EXISTS(SELECT 1 FROM material_deletion_members WHERE material_id=OLD.id) AND (NEW.title!='-' OR NEW.kind IS NOT OLD.kind OR NEW.id IS NOT OLD.id)
BEGIN SELECT RAISE(ABORT,'deleted Material metadata is unavailable'); END;
--> statement-breakpoint
CREATE TRIGGER material_deletion_version_insert BEFORE INSERT ON material_versions
WHEN EXISTS(SELECT 1 FROM material_deletion_members WHERE material_id=NEW.material_id)
BEGIN SELECT RAISE(ABORT,'deleted Material cannot create versions'); END;
--> statement-breakpoint
CREATE TRIGGER material_evidence_citations_draft BEFORE INSERT ON material_evidence_citations
WHEN NOT EXISTS(SELECT 1 FROM material_versions WHERE id=NEW.version_id AND status='draft')
BEGIN SELECT RAISE(ABORT,'published learning citations are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_evidence_citations_immutable BEFORE UPDATE ON material_evidence_citations
BEGIN SELECT RAISE(ABORT,'exact learning citations are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_evidence_citations_retained BEFORE DELETE ON material_evidence_citations
WHEN EXISTS(SELECT 1 FROM material_versions WHERE id=OLD.version_id AND status='published') AND NOT (EXISTS(SELECT 1 FROM material_history_members WHERE version_id=OLD.version_id)
 OR EXISTS(SELECT 1 FROM material_versions v JOIN material_deletion_members d ON d.material_id=v.material_id WHERE v.id=OLD.version_id))
BEGIN SELECT RAISE(ABORT,'published learning citations are retained'); END;
--> statement-breakpoint
CREATE TRIGGER material_evidence_inputs_available BEFORE INSERT ON material_evidence_inputs
WHEN NEW."page_version_id" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "page_versions" v JOIN "pages" d ON d.id=v."page_id"
WHERE v.id=NEW."page_version_id" AND v.status='published' AND d.archived_at IS NULL
AND NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'exact authored learning input is unavailable'); END;
--> statement-breakpoint
CREATE TRIGGER material_evidence_inputs_immutable BEFORE UPDATE ON material_evidence_inputs
BEGIN SELECT RAISE(ABORT,'exact learning inputs are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_evidence_inputs_owner BEFORE INSERT ON material_evidence_inputs
WHEN (NEW.version_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM material_versions v WHERE v.id=NEW.version_id AND v.status='draft' AND v.kind IN ('quiz','flashcards')))
 OR (NEW.request_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM material_generation_requests r WHERE r.id=NEW.request_id AND r.cancelled=0 AND r.result_version_id IS NULL
 AND json_extract(r.payload,'$.inputs['||NEW.position||'].kind')=CASE WHEN NEW.note_context_id IS NOT NULL THEN 'note' WHEN NEW."page_version_id" IS NULL THEN 'source' ELSE 'page' END
 AND json_extract(r.payload,'$.inputs['||NEW.position||'].contextId') IS NEW.note_context_id
 AND json_extract(r.payload,'$.inputs['||NEW.position||'].versionId') IS CASE WHEN NEW."page_version_id" IS NULL THEN NULL ELSE CAST(NEW."page_version_id" AS TEXT) END
 AND json_extract(r.payload,'$.inputs['||NEW.position||'].sourceId') IS CASE WHEN NEW.source_id IS NULL THEN NULL ELSE CAST(NEW.source_id AS TEXT) END
 AND json_extract(r.payload,'$.inputs['||NEW.position||'].revision') IS CASE WHEN NEW.source_revision IS NULL THEN NULL ELSE CAST(NEW.source_revision AS TEXT) END
 AND json_extract(r.payload,'$.inputs['||NEW.position||'].snapshotId') IS CASE WHEN NEW.source_snapshot_id IS NULL THEN NULL ELSE CAST(NEW.source_snapshot_id AS TEXT) END))
BEGIN SELECT RAISE(ABORT,'exact learning input does not match its owner'); END;
--> statement-breakpoint
CREATE INDEX `material_evidence_inputs_page` ON `material_evidence_inputs` (`page_version_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `material_evidence_inputs_request_position` ON `material_evidence_inputs` (`request_id`,`position`);
--> statement-breakpoint
CREATE TRIGGER material_evidence_inputs_retained BEFORE DELETE ON material_evidence_inputs
WHEN (OLD.version_id IS NOT NULL AND EXISTS(SELECT 1 FROM material_versions WHERE id=OLD.version_id AND status='published')
 AND NOT (EXISTS(SELECT 1 FROM material_history_members WHERE version_id=OLD.version_id)
 OR EXISTS(SELECT 1 FROM material_versions v JOIN material_deletion_members d ON d.material_id=v.material_id WHERE v.id=OLD.version_id))) OR (OLD.request_id IS NOT NULL AND EXISTS(SELECT 1 FROM material_generation_requests r WHERE r.id=OLD.request_id AND r.cancelled=0))
BEGIN SELECT RAISE(ABORT,'published learning evidence is retained'); END;
--> statement-breakpoint
CREATE INDEX `material_evidence_inputs_source` ON `material_evidence_inputs` (`source_id`,`source_revision`,`source_snapshot_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `material_evidence_inputs_version_owner` ON `material_evidence_inputs` (`id`,`version_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `material_evidence_inputs_version_position` ON `material_evidence_inputs` (`version_id`,`position`);
--> statement-breakpoint
CREATE INDEX `material_flashcard_entries_card_fk` ON `material_flashcard_entries` (`card_id`,`material_id`);
--> statement-breakpoint
CREATE TRIGGER material_flashcard_entries_delete_draft BEFORE DELETE ON material_flashcard_entries
WHEN ((EXISTS(SELECT 1 FROM material_versions v WHERE v.id=old.version_id AND v.status='published')) AND NOT (EXISTS(SELECT 1 FROM material_deletion_members dm JOIN material_deletions d ON d.material_id=dm.deletion_id WHERE dm.material_id=(SELECT material_id FROM material_versions WHERE id=OLD.version_id) AND d.status IN ('pending','failed')))) AND NOT (EXISTS(SELECT 1 FROM material_history_members h JOIN material_history_prunes p ON p.operation_id=h.operation_id WHERE h.version_id=OLD.version_id AND p.status IN ('pending','failed')))
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_flashcard_entries_deletion_insert BEFORE INSERT ON material_flashcard_entries WHEN EXISTS(SELECT 1 FROM material_versions v JOIN material_deletion_members d ON d.material_id=v.material_id WHERE v.id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'deleted Material cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER material_flashcard_entries_history_insert BEFORE INSERT ON material_flashcard_entries WHEN EXISTS(SELECT 1 FROM material_history_members WHERE version_id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'pruned version cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER material_flashcard_entries_history_update BEFORE UPDATE ON material_flashcard_entries WHEN EXISTS(SELECT 1 FROM material_history_members WHERE version_id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'pruned version cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER material_flashcard_entries_insert_draft BEFORE INSERT ON material_flashcard_entries
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=new.version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `material_flashcard_entries_position` ON `material_flashcard_entries` (`version_id`,`position`);
--> statement-breakpoint
CREATE TRIGGER material_flashcard_entries_update_draft BEFORE UPDATE ON material_flashcard_entries
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=old.version_id AND v.status='published') OR EXISTS(SELECT 1 FROM material_versions v WHERE v.id=new.version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_flashcard_versions_delete_draft BEFORE DELETE ON material_flashcard_versions
WHEN ((EXISTS(SELECT 1 FROM material_versions v WHERE v.id=old.version_id AND v.status='published')) AND NOT (EXISTS(SELECT 1 FROM material_deletion_members dm JOIN material_deletions d ON d.material_id=dm.deletion_id WHERE dm.material_id=(SELECT material_id FROM material_versions WHERE id=OLD.version_id) AND d.status IN ('pending','failed')))) AND NOT (EXISTS(SELECT 1 FROM material_history_members h JOIN material_history_prunes p ON p.operation_id=h.operation_id WHERE h.version_id=OLD.version_id AND p.status IN ('pending','failed')))
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_flashcard_versions_deletion_insert BEFORE INSERT ON material_flashcard_versions WHEN EXISTS(SELECT 1 FROM material_versions v JOIN material_deletion_members d ON d.material_id=v.material_id WHERE v.id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'deleted Material cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER material_flashcard_versions_history_insert BEFORE INSERT ON material_flashcard_versions WHEN EXISTS(SELECT 1 FROM material_history_members WHERE version_id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'pruned version cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER material_flashcard_versions_history_update BEFORE UPDATE ON material_flashcard_versions WHEN EXISTS(SELECT 1 FROM material_history_members WHERE version_id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'pruned version cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER material_flashcard_versions_insert_draft BEFORE INSERT ON material_flashcard_versions
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=new.version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `material_flashcard_versions_material` ON `material_flashcard_versions` (`version_id`,`material_id`);
--> statement-breakpoint
CREATE INDEX `material_flashcard_versions_material_fk` ON `material_flashcard_versions` (`material_id`);
--> statement-breakpoint
CREATE TRIGGER material_flashcard_versions_update_draft BEFORE UPDATE ON material_flashcard_versions
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=old.version_id AND v.status='published') OR EXISTS(SELECT 1 FROM material_versions v WHERE v.id=new.version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_active_publication BEFORE UPDATE OF status ON material_versions WHEN NEW.status='published' AND OLD.status!='published' AND EXISTS(SELECT 1 FROM material_generation_requests r WHERE r.id=NEW.generation_request_id AND r.cancelled=1) BEGIN SELECT RAISE(ABORT,'cancelled generation cannot publish'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_auto_title_specification
BEFORE INSERT ON material_generation_requests
WHEN json_type(NEW.payload, '$.autoTitle') IS NOT NULL
  AND json_type(NEW.payload, '$.autoTitle') NOT IN ('true', 'false', 'null')
BEGIN SELECT RAISE(ABORT, 'invalid automatic generation title specification'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_binding_immutable BEFORE UPDATE OF generation_request_id ON material_versions
WHEN OLD.generation_request_id IS NOT NULL AND NEW.generation_request_id IS NOT OLD.generation_request_id
BEGIN SELECT RAISE(ABORT, 'generation binding is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_cancel_fence BEFORE UPDATE ON material_generation_requests WHEN (OLD.cancelled=1 AND NEW.cancelled!=1) OR (NEW.cancelled=1 AND OLD.result_version_id IS NULL AND NEW.result_version_id IS NOT NULL) BEGIN SELECT RAISE(ABORT,'generation cancellation is permanent'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_input_project BEFORE INSERT ON material_evidence_inputs WHEN NEW.request_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM material_generation_requests r WHERE r.id=NEW.request_id AND ((NEW.note_context_id IS NOT NULL AND EXISTS(
   SELECT 1 FROM note_run_contexts c JOIN project_notes p ON p.note_id=c.note_id
   WHERE c.request_id=NEW.note_context_id AND p.project_id=r.project_id
   AND NOT EXISTS(SELECT 1 FROM note_deletions d WHERE d.note_id=c.note_id)
 )) OR (NEW."page_version_id" IS NOT NULL AND EXISTS(SELECT 1 FROM "page_versions" v JOIN "pages" d ON d.id=v."page_id" JOIN "project_pages" p ON p."page_id"=d.id WHERE v.id=NEW."page_version_id" AND v.status='published' AND d.archived_at IS NULL AND p.project_id=r.project_id AND NOT EXISTS(SELECT 1 FROM "page_retirements" x WHERE x.version_id=v.id))) OR (NEW.source_id IS NOT NULL AND EXISTS(SELECT 1 FROM sources s JOIN source_extraction_revisions e ON e.source_id=s.id WHERE s.id=NEW.source_id AND (s.project_id=r.project_id OR EXISTS(
   SELECT 1 FROM project_sources ps
   WHERE ps.source_id=s.id AND ps.project_id=r.project_id
 )) AND e.revision=NEW.source_revision AND e.snapshot_id=NEW.source_snapshot_id)))) BEGIN SELECT RAISE(ABORT,'exact learning input is outside its project'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_intent_immutable BEFORE UPDATE ON material_generation_requests WHEN NEW.id IS NOT OLD.id OR NEW.project_id IS NOT OLD.project_id OR NEW.created_at IS NOT OLD.created_at OR (NEW.payload IS NOT OLD.payload AND NOT(NEW.payload='{}' AND NEW.cancelled=1 AND EXISTS(SELECT 1 FROM (SELECT request_id,kind FROM material_deletion_requests UNION ALL SELECT request_id,kind FROM material_history_requests) d WHERE d.request_id=OLD.id AND d.kind='generation'))) BEGIN SELECT RAISE(ABORT,'generation intent is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_intent_insert BEFORE INSERT ON material_generation_requests
WHEN NEW.result_version_id IS NOT NULL OR NEW.result_hash IS NOT NULL
 OR json_type(NEW.payload,'$.inputs') IS NOT 'array' OR json_array_length(NEW.payload,'$.inputs') NOT BETWEEN 1 AND 20
 OR (SELECT COUNT(DISTINCT value) FROM json_each(NEW.payload,'$.inputs'))!=json_array_length(NEW.payload,'$.inputs')
 OR EXISTS(SELECT 1 FROM json_each(NEW.payload,'$.inputs') j WHERE j.type!='object'
 OR json_extract(j.value,'$.kind') IS NULL OR json_extract(j.value,'$.kind') NOT IN ('source','page','note')
 OR (json_extract(j.value,'$.kind')='note' AND (json_type(j.value,'$.contextId') IS NOT 'text'
 OR length(json_extract(j.value,'$.contextId'))!=36))
 OR (json_extract(j.value,'$.kind')='page' AND (json_type(j.value,'$.versionId') IS NOT 'text'
 OR json_extract(j.value,'$.versionId') NOT GLOB '[1-9]*' OR json_extract(j.value,'$.versionId') GLOB '*[^0-9]*'))
 OR (json_extract(j.value,'$.kind')='source' AND (json_type(j.value,'$.sourceId') IS NOT 'text'
 OR json_extract(j.value,'$.sourceId') NOT GLOB '[1-9]*' OR json_extract(j.value,'$.sourceId') GLOB '*[^0-9]*'
 OR json_type(j.value,'$.revision') IS NOT 'text' OR json_extract(j.value,'$.revision') NOT GLOB '[1-9]*' OR json_extract(j.value,'$.revision') GLOB '*[^0-9]*'
 OR json_type(j.value,'$.snapshotId') IS NOT 'text' OR json_extract(j.value,'$.snapshotId') NOT GLOB '[1-9]*' OR json_extract(j.value,'$.snapshotId') GLOB '*[^0-9]*')))
BEGIN SELECT RAISE(ABORT,'invalid exact generation intent'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_intent_retained BEFORE DELETE ON material_generation_requests
WHEN 1
BEGIN SELECT RAISE(ABORT, 'generation intent cannot be deleted'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_note_scope BEFORE INSERT ON material_generation_requests
WHEN NEW.project_id IS NULL OR json_extract(NEW.payload,'$.kind') IS NULL
 OR json_extract(NEW.payload,'$.kind') NOT IN ('quiz','flashcards')
 OR json_extract(NEW.payload,'$.documentTransform') IS NOT NULL
BEGIN SELECT RAISE(ABORT,'invalid learning generation scope'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_publication_input_project BEFORE UPDATE OF status ON material_versions
WHEN NEW.status='published' AND OLD.status!='published' AND NEW.generation_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM material_generation_requests r JOIN material_evidence_inputs i ON i.request_id=r.id WHERE r.id=NEW.generation_request_id AND NOT ((i.note_context_id IS NOT NULL AND EXISTS(
   SELECT 1 FROM note_run_contexts c JOIN project_notes p ON p.note_id=c.note_id
   WHERE c.request_id=i.note_context_id AND p.project_id=r.project_id
   AND NOT EXISTS(SELECT 1 FROM note_deletions d WHERE d.note_id=c.note_id)
 )) OR (i."page_version_id" IS NOT NULL AND EXISTS(SELECT 1 FROM "page_versions" v JOIN "pages" d ON d.id=v."page_id" JOIN "project_pages" p ON p."page_id"=d.id WHERE v.id=i."page_version_id" AND v.status='published' AND d.archived_at IS NULL AND p.project_id=r.project_id AND NOT EXISTS(SELECT 1 FROM "page_retirements" x WHERE x.version_id=v.id))) OR (i.source_id IS NOT NULL AND EXISTS(SELECT 1 FROM sources s JOIN source_extraction_revisions e ON e.source_id=s.id WHERE s.id=i.source_id AND (s.project_id=r.project_id OR EXISTS(
   SELECT 1 FROM project_sources ps
   WHERE ps.source_id=s.id AND ps.project_id=r.project_id
 )) AND e.revision=i.source_revision AND e.snapshot_id=i.source_snapshot_id))))
BEGIN SELECT RAISE(ABORT,'exact learning input is outside its project'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_publication_scope
BEFORE UPDATE OF status ON material_versions
WHEN NEW.status = 'published' AND OLD.status != 'published' AND EXISTS (
  SELECT 1 FROM material_generation_requests r
  WHERE r.id = NEW.generation_request_id AND json_extract(r.payload, '$.scopeId') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM material_generation_scopes s
      WHERE s.id = json_extract(r.payload, '$.scopeId') AND s.project_id = r.project_id AND s.enabled = 1)
)
BEGIN SELECT RAISE(ABORT, 'generation scope is not active for publication'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_publish BEFORE UPDATE OF status ON material_versions
WHEN NEW.status='published' AND NEW.creator='agent' AND NEW.operation='generate' AND NOT EXISTS(SELECT 1 FROM material_generation_requests r JOIN material_versions v ON v.generation_request_id=r.id JOIN materials m ON m.id=v.material_id
 WHERE v.id=NEW.id AND r.cancelled=0 AND v.kind IN ('quiz','flashcards') AND json_extract(r.payload,'$.kind')=v.kind
 AND ((json_type(r.payload,'$.autoTitle')='true' AND length(m.title) BETWEEN 1 AND 200 AND m.title=trim(m.title)) OR (coalesce(json_type(r.payload,'$.autoTitle'),'false')!='true' AND json_extract(r.payload,'$.title')=m.title)) AND json_extract(r.payload,'$.instruction') IS v.instruction
 AND EXISTS(SELECT 1 FROM project_materials p WHERE p.material_id=v.material_id AND p.project_id=r.project_id)
 AND json_array_length(r.payload,'$.inputs') BETWEEN 1 AND 20
 AND (SELECT COUNT(*) FROM material_evidence_inputs WHERE request_id=r.id)=json_array_length(r.payload,'$.inputs')
 AND NOT EXISTS(SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE request_id=r.id
 EXCEPT SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE version_id=v.id)
 AND NOT EXISTS(SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE version_id=v.id
 EXCEPT SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE request_id=r.id))
BEGIN SELECT RAISE(ABORT,'generated publication does not match exact request'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_question_publication
BEFORE UPDATE OF status ON material_versions
WHEN NEW.status = 'published' AND OLD.status != 'published' AND EXISTS (
  SELECT 1 FROM material_generation_requests r WHERE r.id = NEW.generation_request_id
    AND json_extract(r.payload, '$.questionSpec') IS NOT NULL AND (
      NEW.kind != 'quiz'
      OR (SELECT COUNT(*) FROM material_quiz_questions q WHERE q.version_id = NEW.id) != 1
      OR EXISTS (SELECT 1 FROM material_quiz_questions q WHERE q.version_id = NEW.id AND (
        (json_extract(r.payload, '$.questionSpec.kind') = 'open' AND q.kind != 'open')
        OR (json_extract(r.payload, '$.questionSpec.kind') = 'choice' AND q.kind NOT IN ('single_choice', 'multiple_choice'))
      ))
    )
)
BEGIN SELECT RAISE(ABORT, 'generated quiz does not match its captured question specification'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_question_specification
BEFORE INSERT ON material_generation_requests
WHEN json_extract(NEW.payload, '$.questionSpec') IS NOT NULL AND (
  json_type(NEW.payload, '$.questionSpec') IS NOT 'object'
  OR json_extract(NEW.payload, '$.kind') IS NOT 'quiz'
  OR json_extract(NEW.payload, '$.questionSpec.count') IS NOT 1
  OR json_extract(NEW.payload, '$.questionSpec.kind') IS NULL
  OR json_extract(NEW.payload, '$.questionSpec.kind') NOT IN ('choice', 'open')
)
BEGIN SELECT RAISE(ABORT, 'invalid generation question specification'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_receipt_input_project BEFORE UPDATE OF result_version_id ON material_generation_requests
WHEN OLD.result_version_id IS NULL AND NEW.result_version_id IS NOT NULL AND EXISTS(SELECT 1 FROM material_generation_requests r JOIN material_evidence_inputs i ON i.request_id=r.id WHERE r.id=NEW.id AND NOT ((i.note_context_id IS NOT NULL AND EXISTS(
   SELECT 1 FROM note_run_contexts c JOIN project_notes p ON p.note_id=c.note_id
   WHERE c.request_id=i.note_context_id AND p.project_id=r.project_id
   AND NOT EXISTS(SELECT 1 FROM note_deletions d WHERE d.note_id=c.note_id)
 )) OR (i."page_version_id" IS NOT NULL AND EXISTS(SELECT 1 FROM "page_versions" v JOIN "pages" d ON d.id=v."page_id" JOIN "project_pages" p ON p."page_id"=d.id WHERE v.id=i."page_version_id" AND v.status='published' AND d.archived_at IS NULL AND p.project_id=r.project_id AND NOT EXISTS(SELECT 1 FROM "page_retirements" x WHERE x.version_id=v.id))) OR (i.source_id IS NOT NULL AND EXISTS(SELECT 1 FROM sources s JOIN source_extraction_revisions e ON e.source_id=s.id WHERE s.id=i.source_id AND (s.project_id=r.project_id OR EXISTS(
   SELECT 1 FROM project_sources ps
   WHERE ps.source_id=s.id AND ps.project_id=r.project_id
 )) AND e.revision=i.source_revision AND e.snapshot_id=i.source_snapshot_id))))
BEGIN SELECT RAISE(ABORT,'exact learning input is outside its project'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_receipt_scope
BEFORE UPDATE OF result_version_id ON material_generation_requests
WHEN OLD.result_version_id IS NULL AND NEW.result_version_id IS NOT NULL
  AND json_extract(NEW.payload, '$.scopeId') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM material_generation_scopes s
    WHERE s.id = json_extract(NEW.payload, '$.scopeId') AND s.project_id = NEW.project_id AND s.enabled = 1
  )
BEGIN SELECT RAISE(ABORT, 'generation scope is not active for publication'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_receipt_valid BEFORE UPDATE OF result_version_id,result_hash ON material_generation_requests
WHEN OLD.result_version_id IS NULL AND NEW.result_version_id IS NOT NULL AND (length(NEW.result_hash)!=64 OR NEW.result_hash GLOB '*[^0-9a-f]*'
 OR NOT EXISTS(SELECT 1 FROM material_generation_requests r JOIN material_versions v ON v.generation_request_id=r.id JOIN materials m ON m.id=v.material_id
 WHERE v.id=NEW.result_version_id AND r.cancelled=0 AND v.kind IN ('quiz','flashcards') AND json_extract(r.payload,'$.kind')=v.kind
 AND ((json_type(r.payload,'$.autoTitle')='true' AND length(m.title) BETWEEN 1 AND 200 AND m.title=trim(m.title)) OR (coalesce(json_type(r.payload,'$.autoTitle'),'false')!='true' AND json_extract(r.payload,'$.title')=m.title)) AND json_extract(r.payload,'$.instruction') IS v.instruction
 AND EXISTS(SELECT 1 FROM project_materials p WHERE p.material_id=v.material_id AND p.project_id=r.project_id)
 AND json_array_length(r.payload,'$.inputs') BETWEEN 1 AND 20
 AND (SELECT COUNT(*) FROM material_evidence_inputs WHERE request_id=r.id)=json_array_length(r.payload,'$.inputs')
 AND NOT EXISTS(SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE request_id=r.id
 EXCEPT SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE version_id=v.id)
 AND NOT EXISTS(SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE version_id=v.id
 EXCEPT SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE request_id=r.id) AND r.id=NEW.id AND v.status='published'))
BEGIN SELECT RAISE(ABORT,'generated receipt does not match exact publication'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_request_scope
BEFORE INSERT ON material_generation_requests
WHEN json_extract(NEW.payload, '$.scopeId') IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM material_generation_scopes s
  WHERE s.id = json_extract(NEW.payload, '$.scopeId') AND s.project_id = NEW.project_id AND s.enabled = 1
)
BEGIN SELECT RAISE(ABORT, 'generation scope is not active for this project'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `material_generation_requests_id_project_unique` ON `material_generation_requests` (`id`,`project_id`);
--> statement-breakpoint
CREATE TRIGGER material_generation_result_immutable BEFORE UPDATE OF result_version_id,result_hash ON material_generation_requests WHEN OLD.result_version_id IS NOT NULL AND (NEW.result_version_id IS NOT OLD.result_version_id OR NEW.result_hash IS NOT OLD.result_hash) AND NOT(NEW.result_version_id IS NULL AND NEW.result_hash IS NULL AND EXISTS(SELECT 1 FROM (SELECT request_id,kind FROM material_deletion_requests UNION ALL SELECT request_id,kind FROM material_history_requests) d WHERE d.request_id=OLD.id AND d.kind='generation')) BEGIN SELECT RAISE(ABORT,'generation result is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_scope_immutable
BEFORE UPDATE ON material_generation_scopes
WHEN NEW.id IS NOT OLD.id OR NEW.project_id IS NOT OLD.project_id
  OR NEW.created_at IS NOT OLD.created_at OR (OLD.enabled = 0 AND NEW.enabled != 0)
BEGIN SELECT RAISE(ABORT, 'generation scope identity and closure are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_generation_scope_retained
BEFORE DELETE ON material_generation_scopes
WHEN EXISTS (SELECT 1 FROM projects WHERE id = OLD.project_id)
BEGIN SELECT RAISE(ABORT, 'generation scope cannot be deleted'); END;
--> statement-breakpoint
CREATE TRIGGER material_history_members_delete BEFORE DELETE ON material_history_members BEGIN SELECT RAISE(ABORT,'history cleanup ownership is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_history_members_update BEFORE UPDATE ON material_history_members BEGIN SELECT RAISE(ABORT,'history cleanup ownership is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_history_members_valid BEFORE INSERT ON material_history_members WHEN NOT EXISTS(SELECT 1 FROM material_history_prunes p JOIN material_versions v ON v.material_id=p.material_id,json_each(p.selection) j WHERE p.operation_id=NEW.operation_id AND p.status='pending' AND v.id=NEW.version_id AND CAST(v.id AS TEXT)=j.value AND v.status='published' AND (SELECT count(*) FROM material_versions newer WHERE newer.material_id=v.material_id AND newer.status='published' AND newer.number>v.number AND NOT EXISTS(SELECT 1 FROM material_history_members retired WHERE retired.version_id=newer.id))>=p.keep_latest) BEGIN SELECT RAISE(ABORT,'history cannot prune protected learning versions'); END;
--> statement-breakpoint
CREATE TRIGGER material_history_prunes_identity BEFORE UPDATE ON material_history_prunes
WHEN NEW.operation_id IS NOT OLD.operation_id OR NEW.material_id IS NOT OLD.material_id OR NEW.keep_latest IS NOT OLD.keep_latest OR NEW.token IS NOT OLD.token OR NEW.selection IS NOT OLD.selection OR NEW.created_at IS NOT OLD.created_at OR OLD.status='completed'
OR NOT ((NEW.attempt=OLD.attempt AND NEW.status IN ('failed','completed')) OR (NEW.attempt=OLD.attempt+1 AND NEW.status='pending' AND OLD.status IN ('pending','failed')))
BEGIN SELECT RAISE(ABORT,'history intent and completion are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_history_prunes_retained BEFORE DELETE ON material_history_prunes BEGIN SELECT RAISE(ABORT,'history cleanup is retained'); END;
--> statement-breakpoint
CREATE TRIGGER material_history_prunes_valid BEFORE INSERT ON material_history_prunes
WHEN NEW.status!='pending' OR NEW.attempt!=1 OR EXISTS(SELECT 1 FROM material_deletion_members WHERE material_id=NEW.material_id)
OR EXISTS(SELECT 1 FROM material_history_prunes WHERE material_id=NEW.material_id AND status!='completed')
OR EXISTS(SELECT 1 FROM json_each(NEW.selection) j LEFT JOIN material_versions v ON CAST(v.id AS TEXT)=j.value WHERE v.id IS NULL OR v.material_id!=NEW.material_id)
BEGIN SELECT RAISE(ABORT,'history requires available exact scope'); END;
--> statement-breakpoint
CREATE TRIGGER material_history_requests_delete BEFORE DELETE ON material_history_requests BEGIN SELECT RAISE(ABORT,'history cleanup ownership is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_history_requests_owned BEFORE INSERT ON material_history_requests
WHEN NOT EXISTS(SELECT 1 FROM material_history_prunes p WHERE p.operation_id=NEW.operation_id AND p.status='pending') OR NOT(
(NEW.kind='generation' AND EXISTS(SELECT 1 FROM material_versions v JOIN material_history_members m ON m.version_id=v.id WHERE v.generation_request_id=NEW.request_id AND m.operation_id=NEW.operation_id))
OR (NEW.kind='publication' AND EXISTS(SELECT 1 FROM workflow_events e JOIN material_versions v ON CAST(v.id AS TEXT)=json_extract(e.payload,'$.materialVersionId') JOIN material_history_members m ON m.version_id=v.id WHERE e.correlation_id=NEW.request_id AND e.type='MaterialPublished' AND m.operation_id=NEW.operation_id))
OR (NEW.kind='learning' AND (EXISTS(SELECT 1 FROM learning_practice_slots p JOIN material_versions v ON v.id=p.version_id JOIN material_history_members m ON m.version_id=v.id WHERE p.id=NEW.request_id AND m.operation_id=NEW.operation_id) OR EXISTS(SELECT 1 FROM workflow_events e JOIN material_quiz_attempts a ON CAST(a.id AS TEXT)=json_extract(e.payload,'$.attemptId') JOIN material_versions v ON v.id=a.version_id JOIN material_history_members m ON m.version_id=v.id WHERE e.correlation_id=NEW.request_id AND e.type='QuizAnswerSubmitted' AND m.operation_id=NEW.operation_id))))
BEGIN SELECT RAISE(ABORT,'retirement requires exact learning ownership'); END;
--> statement-breakpoint
CREATE TRIGGER material_history_requests_update BEFORE UPDATE ON material_history_requests BEGIN SELECT RAISE(ABORT,'history cleanup ownership is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_identity_update BEFORE UPDATE ON materials
WHEN new.id IS NOT old.id OR new.kind IS NOT old.kind
BEGIN SELECT RAISE(ABORT, 'material ownership and kind are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_matching_answer_insert BEFORE INSERT ON material_quiz_responses
WHEN NEW.question_kind='matching' AND (
  NOT EXISTS(SELECT 1 FROM material_quiz_questions q WHERE q.id=NEW.question_id AND q.kind='matching' AND json_array_length(q.matching_pairs)=json_array_length(NEW.answer))
  OR json_type(NEW.answer) != 'array'
  OR (SELECT count(DISTINCT json_extract(value,'$.termId')) FROM json_each(NEW.answer)) != json_array_length(NEW.answer)
  OR (SELECT count(DISTINCT json_extract(value,'$.definitionId')) FROM json_each(NEW.answer)) != json_array_length(NEW.answer)
  OR EXISTS(SELECT 1 FROM json_each(NEW.answer) a WHERE
    NOT EXISTS(SELECT 1 FROM material_quiz_questions q, json_each(q.matching_pairs) p WHERE q.id=NEW.question_id AND json_extract(p.value,'$.termId')=json_extract(a.value,'$.termId'))
    OR NOT EXISTS(SELECT 1 FROM material_quiz_questions q, json_each(q.matching_pairs) p WHERE q.id=NEW.question_id AND json_extract(p.value,'$.definitionId')=json_extract(a.value,'$.definitionId')))
)
BEGIN SELECT RAISE(ABORT, 'matching answers require a complete question-owned permutation'); END;
--> statement-breakpoint
CREATE TRIGGER material_matching_answer_update BEFORE UPDATE ON material_quiz_responses
WHEN NEW.question_kind='matching' AND (
  NOT EXISTS(SELECT 1 FROM material_quiz_questions q WHERE q.id=NEW.question_id AND q.kind='matching' AND json_array_length(q.matching_pairs)=json_array_length(NEW.answer))
  OR json_type(NEW.answer) != 'array'
  OR (SELECT count(DISTINCT json_extract(value,'$.termId')) FROM json_each(NEW.answer)) != json_array_length(NEW.answer)
  OR (SELECT count(DISTINCT json_extract(value,'$.definitionId')) FROM json_each(NEW.answer)) != json_array_length(NEW.answer)
  OR EXISTS(SELECT 1 FROM json_each(NEW.answer) a WHERE
    NOT EXISTS(SELECT 1 FROM material_quiz_questions q, json_each(q.matching_pairs) p WHERE q.id=NEW.question_id AND json_extract(p.value,'$.termId')=json_extract(a.value,'$.termId'))
    OR NOT EXISTS(SELECT 1 FROM material_quiz_questions q, json_each(q.matching_pairs) p WHERE q.id=NEW.question_id AND json_extract(p.value,'$.definitionId')=json_extract(a.value,'$.definitionId')))
)
BEGIN SELECT RAISE(ABORT, 'matching answers require a complete question-owned permutation'); END;
--> statement-breakpoint
CREATE TRIGGER material_matching_order_immutable BEFORE UPDATE OF matching_order ON material_quiz_attempt_questions
WHEN OLD.matching_order IS NOT NULL AND NEW.matching_order IS NOT OLD.matching_order
BEGIN SELECT RAISE(ABORT, 'matching attempt definition order is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_matching_order_insert BEFORE INSERT ON material_quiz_attempt_questions
WHEN (SELECT kind FROM material_quiz_questions WHERE id=NEW.question_id)='matching' AND (
  NEW.matching_order IS NULL OR NOT json_valid(NEW.matching_order)
  OR json_type(NEW.matching_order) != 'array'
  OR json_array_length(NEW.matching_order) != (SELECT json_array_length(matching_pairs) FROM material_quiz_questions WHERE id=NEW.question_id)
  OR (SELECT count(DISTINCT value) FROM json_each(NEW.matching_order)) != json_array_length(NEW.matching_order)
  OR EXISTS(SELECT 1 FROM json_each(NEW.matching_order) o WHERE NOT EXISTS(SELECT 1 FROM material_quiz_questions q, json_each(q.matching_pairs) p WHERE q.id=NEW.question_id AND json_extract(p.value,'$.definitionId')=o.value))
)
BEGIN SELECT RAISE(ABORT, 'matching attempt order must contain every definition exactly once'); END;
--> statement-breakpoint
CREATE TRIGGER material_matching_order_update BEFORE UPDATE ON material_quiz_attempt_questions
WHEN (SELECT kind FROM material_quiz_questions WHERE id=NEW.question_id)='matching' AND (
  NEW.matching_order IS NULL OR NOT json_valid(NEW.matching_order)
  OR json_type(NEW.matching_order) != 'array'
  OR json_array_length(NEW.matching_order) != (SELECT json_array_length(matching_pairs) FROM material_quiz_questions WHERE id=NEW.question_id)
  OR (SELECT count(DISTINCT value) FROM json_each(NEW.matching_order)) != json_array_length(NEW.matching_order)
  OR EXISTS(SELECT 1 FROM json_each(NEW.matching_order) o WHERE NOT EXISTS(SELECT 1 FROM material_quiz_questions q, json_each(q.matching_pairs) p WHERE q.id=NEW.question_id AND json_extract(p.value,'$.definitionId')=o.value))
)
BEGIN SELECT RAISE(ABORT, 'matching attempt order must contain every definition exactly once'); END;
--> statement-breakpoint
CREATE TRIGGER material_matching_pairs_insert BEFORE INSERT ON material_quiz_questions
WHEN NEW.kind='matching' AND (
  json_type(NEW.matching_pairs) != 'array'
  OR EXISTS(SELECT 1 FROM json_each(NEW.matching_pairs) p WHERE
    coalesce(json_type(p.value,'$.termId'),'') != 'text' OR length(json_extract(p.value,'$.termId')) != 36
    OR coalesce(json_type(p.value,'$.definitionId'),'') != 'text' OR length(json_extract(p.value,'$.definitionId')) != 36
    OR coalesce(json_type(p.value,'$.term'),'') != 'text' OR length(trim(json_extract(p.value,'$.term'))) = 0
    OR coalesce(json_type(p.value,'$.definition'),'') != 'text' OR length(trim(json_extract(p.value,'$.definition'))) = 0)
  OR (SELECT count(DISTINCT json_extract(value,'$.termId')) FROM json_each(NEW.matching_pairs)) != json_array_length(NEW.matching_pairs)
  OR (SELECT count(DISTINCT json_extract(value,'$.definitionId')) FROM json_each(NEW.matching_pairs)) != json_array_length(NEW.matching_pairs)
  OR (SELECT count(DISTINCT lower(trim(json_extract(value,'$.term')))) FROM json_each(NEW.matching_pairs)) != json_array_length(NEW.matching_pairs)
  OR (SELECT count(DISTINCT lower(trim(json_extract(value,'$.definition')))) FROM json_each(NEW.matching_pairs)) != json_array_length(NEW.matching_pairs)
  OR EXISTS(SELECT 1 FROM json_each(NEW.matching_pairs) t JOIN json_each(NEW.matching_pairs) d ON json_extract(t.value,'$.termId')=json_extract(d.value,'$.definitionId'))
)
BEGIN SELECT RAISE(ABORT, 'matching pairs require distinct identities, terms and definitions'); END;
--> statement-breakpoint
CREATE TRIGGER material_matching_pairs_update BEFORE UPDATE ON material_quiz_questions
WHEN NEW.kind='matching' AND (
  json_type(NEW.matching_pairs) != 'array'
  OR EXISTS(SELECT 1 FROM json_each(NEW.matching_pairs) p WHERE
    coalesce(json_type(p.value,'$.termId'),'') != 'text' OR length(json_extract(p.value,'$.termId')) != 36
    OR coalesce(json_type(p.value,'$.definitionId'),'') != 'text' OR length(json_extract(p.value,'$.definitionId')) != 36
    OR coalesce(json_type(p.value,'$.term'),'') != 'text' OR length(trim(json_extract(p.value,'$.term'))) = 0
    OR coalesce(json_type(p.value,'$.definition'),'') != 'text' OR length(trim(json_extract(p.value,'$.definition'))) = 0)
  OR (SELECT count(DISTINCT json_extract(value,'$.termId')) FROM json_each(NEW.matching_pairs)) != json_array_length(NEW.matching_pairs)
  OR (SELECT count(DISTINCT json_extract(value,'$.definitionId')) FROM json_each(NEW.matching_pairs)) != json_array_length(NEW.matching_pairs)
  OR (SELECT count(DISTINCT lower(trim(json_extract(value,'$.term')))) FROM json_each(NEW.matching_pairs)) != json_array_length(NEW.matching_pairs)
  OR (SELECT count(DISTINCT lower(trim(json_extract(value,'$.definition')))) FROM json_each(NEW.matching_pairs)) != json_array_length(NEW.matching_pairs)
  OR EXISTS(SELECT 1 FROM json_each(NEW.matching_pairs) t JOIN json_each(NEW.matching_pairs) d ON json_extract(t.value,'$.termId')=json_extract(d.value,'$.definitionId'))
)
BEGIN SELECT RAISE(ABORT, 'matching pairs require distinct identities, terms and definitions'); END;
--> statement-breakpoint
CREATE TRIGGER material_ordering_response_insert BEFORE INSERT ON material_quiz_responses
WHEN NEW.question_kind='ordering' AND (CASE WHEN json_valid(NEW.answer) THEN
  json_extract(NEW.answer,'$.type') IS NOT 'ordering'
  OR json_type(NEW.answer,'$.itemIds') IS NOT 'array'
  OR json_array_length(NEW.answer,'$.itemIds') != (SELECT count(*) FROM material_quiz_ordering_items WHERE question_id=NEW.question_id)
  OR (SELECT count(DISTINCT value) FROM json_each(NEW.answer,'$.itemIds')) != json_array_length(NEW.answer,'$.itemIds')
  OR EXISTS(SELECT 1 FROM json_each(NEW.answer,'$.itemIds') j WHERE j.type != 'text' OR NOT EXISTS(SELECT 1 FROM material_quiz_ordering_items i WHERE i.question_id=NEW.question_id AND CAST(i.id AS TEXT)=j.value))
  ELSE 1 END)
BEGIN SELECT RAISE(ABORT, 'invalid ordering permutation'); END;
--> statement-breakpoint
CREATE TRIGGER material_ordering_response_update BEFORE UPDATE ON material_quiz_responses
WHEN NEW.question_kind='ordering' AND (CASE WHEN json_valid(NEW.answer) THEN
  json_extract(NEW.answer,'$.type') IS NOT 'ordering'
  OR json_type(NEW.answer,'$.itemIds') IS NOT 'array'
  OR json_array_length(NEW.answer,'$.itemIds') != (SELECT count(*) FROM material_quiz_ordering_items WHERE question_id=NEW.question_id)
  OR (SELECT count(DISTINCT value) FROM json_each(NEW.answer,'$.itemIds')) != json_array_length(NEW.answer,'$.itemIds')
  OR EXISTS(SELECT 1 FROM json_each(NEW.answer,'$.itemIds') j WHERE j.type != 'text' OR NOT EXISTS(SELECT 1 FROM material_quiz_ordering_items i WHERE i.question_id=NEW.question_id AND CAST(i.id AS TEXT)=j.value))
  ELSE 1 END)
BEGIN SELECT RAISE(ABORT, 'invalid ordering permutation'); END;
--> statement-breakpoint
CREATE TRIGGER material_publish_flashcards BEFORE UPDATE OF status ON material_versions
WHEN new.status='published' AND new.kind='flashcards' AND NOT EXISTS(SELECT 1 FROM material_flashcard_entries WHERE version_id=new.id)
BEGIN SELECT RAISE(ABORT, 'published flashcards require at least one card'); END;
--> statement-breakpoint
CREATE TRIGGER material_publish_quiz BEFORE UPDATE OF status ON material_versions
WHEN new.status='published' AND new.kind='quiz' AND (
      NOT EXISTS(SELECT 1 FROM material_quiz_questions WHERE version_id=new.id)
      OR EXISTS(SELECT 1 FROM material_quiz_questions q WHERE q.version_id=new.id AND (
        (q.kind='ordering' AND (SELECT count(*) FROM material_quiz_ordering_items i WHERE i.question_id=q.id) NOT BETWEEN 2 AND 10)
        OR (q.kind='true_false' AND ((SELECT count(*) FROM material_quiz_choices c WHERE c.question_id=q.id) != 2 OR NOT EXISTS(SELECT 1 FROM material_quiz_choices c WHERE c.question_id=q.id AND c.text='true') OR NOT EXISTS(SELECT 1 FROM material_quiz_choices c WHERE c.question_id=q.id AND c.text='false')))
        OR (q.kind IN ('open','fill_blank') AND NOT EXISTS(SELECT 1 FROM material_quiz_open_answers a WHERE a.question_id=q.id))
        OR (q.kind IN ('single_choice','multiple_choice','true_false') AND (
          (SELECT count(*) FROM material_quiz_choices c WHERE c.question_id=q.id) NOT BETWEEN 2 AND 100
          OR (q.kind IN ('single_choice','true_false') AND (SELECT count(*) FROM material_quiz_choices c WHERE c.question_id=q.id AND c.is_correct=1) != 1)
          OR (q.kind='multiple_choice' AND NOT EXISTS(SELECT 1 FROM material_quiz_choices c WHERE c.question_id=q.id AND c.is_correct=1))
        ))
      )))
BEGIN SELECT RAISE(ABORT, 'published quizzes require complete questions and correct answers'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `material_quiz_attempt_choices_position` ON `material_quiz_attempt_choices` (`attempt_id`,`question_id`,`position`);
--> statement-breakpoint
CREATE UNIQUE INDEX `material_quiz_attempt_ordering_items_position` ON `material_quiz_attempt_ordering_items` (`attempt_id`,`question_id`,`position`);
--> statement-breakpoint
CREATE UNIQUE INDEX `material_quiz_attempt_questions_position` ON `material_quiz_attempt_questions` (`attempt_id`,`position`);
--> statement-breakpoint
CREATE TRIGGER material_quiz_attempts_history_insert BEFORE INSERT ON material_quiz_attempts WHEN EXISTS(SELECT 1 FROM material_history_members WHERE version_id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'pruned practice content is unavailable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `material_quiz_attempts_version` ON `material_quiz_attempts` (`id`,`version_id`);
--> statement-breakpoint
CREATE INDEX `material_quiz_attempts_version_fk` ON `material_quiz_attempts` (`version_id`);
--> statement-breakpoint
CREATE TRIGGER material_quiz_choices_delete_draft BEFORE DELETE ON material_quiz_choices
WHEN ((EXISTS(SELECT 1 FROM material_versions v WHERE v.id=(SELECT version_id FROM material_quiz_questions WHERE id=old.question_id) AND v.status='published')) AND NOT (EXISTS(SELECT 1 FROM material_deletion_members dm JOIN material_deletions d ON d.material_id=dm.deletion_id WHERE dm.material_id=(SELECT material_id FROM material_versions WHERE id=(SELECT version_id FROM material_quiz_questions WHERE id=OLD.question_id)) AND d.status IN ('pending','failed')))) AND NOT (EXISTS(SELECT 1 FROM material_history_members h JOIN material_history_prunes p ON p.operation_id=h.operation_id WHERE h.version_id=(SELECT version_id FROM material_quiz_questions WHERE id=OLD.question_id) AND p.status IN ('pending','failed')))
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_choices_insert_draft BEFORE INSERT ON material_quiz_choices
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=(SELECT version_id FROM material_quiz_questions WHERE id=new.question_id) AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `material_quiz_choices_position` ON `material_quiz_choices` (`question_id`,`position`);
--> statement-breakpoint
CREATE UNIQUE INDEX `material_quiz_choices_question` ON `material_quiz_choices` (`id`,`question_id`);
--> statement-breakpoint
CREATE TRIGGER material_quiz_choices_update_draft BEFORE UPDATE ON material_quiz_choices
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=(SELECT version_id FROM material_quiz_questions WHERE id=old.question_id) AND v.status='published') OR EXISTS(SELECT 1 FROM material_versions v WHERE v.id=(SELECT version_id FROM material_quiz_questions WHERE id=new.question_id) AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_open_answers_delete_draft BEFORE DELETE ON material_quiz_open_answers
WHEN ((EXISTS(SELECT 1 FROM material_versions v WHERE v.id=(SELECT version_id FROM material_quiz_questions WHERE id=old.question_id) AND v.status='published')) AND NOT (EXISTS(SELECT 1 FROM material_deletion_members dm JOIN material_deletions d ON d.material_id=dm.deletion_id WHERE dm.material_id=(SELECT material_id FROM material_versions WHERE id=(SELECT version_id FROM material_quiz_questions WHERE id=OLD.question_id)) AND d.status IN ('pending','failed')))) AND NOT (EXISTS(SELECT 1 FROM material_history_members h JOIN material_history_prunes p ON p.operation_id=h.operation_id WHERE h.version_id=(SELECT version_id FROM material_quiz_questions WHERE id=OLD.question_id) AND p.status IN ('pending','failed')))
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_open_answers_insert_draft BEFORE INSERT ON material_quiz_open_answers
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=(SELECT version_id FROM material_quiz_questions WHERE id=new.question_id) AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_open_answers_update_draft BEFORE UPDATE ON material_quiz_open_answers
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=(SELECT version_id FROM material_quiz_questions WHERE id=old.question_id) AND v.status='published') OR EXISTS(SELECT 1 FROM material_versions v WHERE v.id=(SELECT version_id FROM material_quiz_questions WHERE id=new.question_id) AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_ordering_items_delete_draft BEFORE DELETE ON material_quiz_ordering_items
WHEN ((EXISTS(SELECT 1 FROM material_versions v WHERE v.id=(SELECT version_id FROM material_quiz_questions WHERE id=old.question_id) AND v.status='published')) AND NOT (EXISTS(SELECT 1 FROM material_deletion_members dm JOIN material_deletions d ON d.material_id=dm.deletion_id WHERE dm.material_id=(SELECT material_id FROM material_versions WHERE id=(SELECT version_id FROM material_quiz_questions WHERE id=OLD.question_id)) AND d.status IN ('pending','failed')))) AND NOT (EXISTS(SELECT 1 FROM material_history_members h JOIN material_history_prunes p ON p.operation_id=h.operation_id WHERE h.version_id=(SELECT version_id FROM material_quiz_questions WHERE id=OLD.question_id) AND p.status IN ('pending','failed')))
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_ordering_items_insert_draft BEFORE INSERT ON material_quiz_ordering_items
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=(SELECT version_id FROM material_quiz_questions WHERE id=new.question_id) AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `material_quiz_ordering_items_position` ON `material_quiz_ordering_items` (`question_id`,`position`);
--> statement-breakpoint
CREATE UNIQUE INDEX `material_quiz_ordering_items_question` ON `material_quiz_ordering_items` (`id`,`question_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `material_quiz_ordering_items_text` ON `material_quiz_ordering_items` (`question_id`,`text`);
--> statement-breakpoint
CREATE TRIGGER material_quiz_ordering_items_update_draft BEFORE UPDATE ON material_quiz_ordering_items
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=(SELECT version_id FROM material_quiz_questions WHERE id=old.question_id) AND v.status='published') OR EXISTS(SELECT 1 FROM material_versions v WHERE v.id=(SELECT version_id FROM material_quiz_questions WHERE id=new.question_id) AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_questions_delete_draft BEFORE DELETE ON material_quiz_questions
WHEN ((EXISTS(SELECT 1 FROM material_versions v WHERE v.id=old.version_id AND v.status='published')) AND NOT (EXISTS(SELECT 1 FROM material_deletion_members dm JOIN material_deletions d ON d.material_id=dm.deletion_id WHERE dm.material_id=(SELECT material_id FROM material_versions WHERE id=OLD.version_id) AND d.status IN ('pending','failed')))) AND NOT (EXISTS(SELECT 1 FROM material_history_members h JOIN material_history_prunes p ON p.operation_id=h.operation_id WHERE h.version_id=OLD.version_id AND p.status IN ('pending','failed')))
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_questions_deletion_insert BEFORE INSERT ON material_quiz_questions WHEN EXISTS(SELECT 1 FROM material_versions v JOIN material_deletion_members d ON d.material_id=v.material_id WHERE v.id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'deleted Material cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_questions_history_insert BEFORE INSERT ON material_quiz_questions WHEN EXISTS(SELECT 1 FROM material_history_members WHERE version_id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'pruned version cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_questions_history_update BEFORE UPDATE ON material_quiz_questions WHEN EXISTS(SELECT 1 FROM material_history_members WHERE version_id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'pruned version cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_questions_insert_draft BEFORE INSERT ON material_quiz_questions
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=new.version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `material_quiz_questions_kind` ON `material_quiz_questions` (`id`,`kind`);
--> statement-breakpoint
CREATE UNIQUE INDEX `material_quiz_questions_position` ON `material_quiz_questions` (`version_id`,`position`);
--> statement-breakpoint
CREATE TRIGGER material_quiz_questions_update_draft BEFORE UPDATE ON material_quiz_questions
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=old.version_id AND v.status='published') OR EXISTS(SELECT 1 FROM material_versions v WHERE v.id=new.version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `material_quiz_questions_version` ON `material_quiz_questions` (`id`,`version_id`);
--> statement-breakpoint
CREATE TRIGGER material_quiz_responses_completed_delete BEFORE DELETE ON material_quiz_responses
WHEN ((EXISTS(SELECT 1 FROM material_quiz_attempts a JOIN material_versions v ON v.id=a.version_id WHERE a.id=old.attempt_id AND a.status='completed')) AND NOT (EXISTS(SELECT 1 FROM material_deletion_members dm JOIN material_deletions d ON d.material_id=dm.deletion_id WHERE dm.material_id=(SELECT material_id FROM material_versions WHERE id=OLD.version_id) AND d.status IN ('pending','failed')))) AND NOT (EXISTS(SELECT 1 FROM material_history_members m JOIN material_history_prunes p ON p.operation_id=m.operation_id WHERE m.version_id=OLD.version_id AND p.status IN ('pending','failed')))
BEGIN SELECT RAISE(ABORT, 'completed quiz answers are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_responses_completed_insert BEFORE INSERT ON material_quiz_responses
WHEN EXISTS(SELECT 1 FROM material_quiz_attempts a JOIN material_versions v ON v.id=a.version_id WHERE a.id=new.attempt_id AND a.status='completed')
BEGIN SELECT RAISE(ABORT, 'completed quiz answers are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_responses_completed_update BEFORE UPDATE ON material_quiz_responses
WHEN (EXISTS(SELECT 1 FROM material_quiz_attempts WHERE id=OLD.attempt_id AND status='completed')
 OR EXISTS(SELECT 1 FROM material_quiz_attempts WHERE id=NEW.attempt_id AND status='completed'))
 AND NOT (
   OLD.question_kind IN ('open','fill_blank') AND OLD.score IS NULL AND NEW.score IS NOT NULL
   AND NEW.score BETWEEN 0 AND 1
   AND NEW.attempt_id IS OLD.attempt_id
   AND NEW.version_id IS OLD.version_id
   AND NEW.question_id IS OLD.question_id
   AND NEW.question_kind IS OLD.question_kind
   AND NEW.answer IS OLD.answer
 )
BEGIN SELECT RAISE(ABORT, 'completed quiz answers are immutable'); END;
--> statement-breakpoint
CREATE INDEX `material_quiz_responses_question_kind_fk` ON `material_quiz_responses` (`question_id`,`question_kind`);
--> statement-breakpoint
CREATE INDEX `material_quiz_responses_question_version_fk` ON `material_quiz_responses` (`question_id`,`version_id`);
--> statement-breakpoint
CREATE INDEX `material_quiz_selections_choice_fk` ON `material_quiz_selections` (`choice_id`,`question_id`);
--> statement-breakpoint
CREATE TRIGGER material_quiz_selections_completed_delete BEFORE DELETE ON material_quiz_selections
WHEN ((EXISTS(SELECT 1 FROM material_quiz_attempts a JOIN material_versions v ON v.id=a.version_id WHERE a.id=old.attempt_id AND a.status='completed')) AND NOT (EXISTS(SELECT 1 FROM material_deletion_members dm JOIN material_deletions d ON d.material_id=dm.deletion_id WHERE dm.material_id=(SELECT material_id FROM material_versions WHERE id=(SELECT version_id FROM material_quiz_attempts WHERE id=OLD.attempt_id)) AND d.status IN ('pending','failed')))) AND NOT (EXISTS(SELECT 1 FROM material_history_members m JOIN material_history_prunes p ON p.operation_id=m.operation_id WHERE m.version_id=(SELECT version_id FROM material_quiz_attempts WHERE id=OLD.attempt_id) AND p.status IN ('pending','failed')))
BEGIN SELECT RAISE(ABORT, 'completed quiz answers are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_selections_completed_insert BEFORE INSERT ON material_quiz_selections
WHEN EXISTS(SELECT 1 FROM material_quiz_attempts a JOIN material_versions v ON v.id=a.version_id WHERE a.id=new.attempt_id AND a.status='completed')
BEGIN SELECT RAISE(ABORT, 'completed quiz answers are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_selections_completed_update BEFORE UPDATE ON material_quiz_selections
WHEN EXISTS(SELECT 1 FROM material_quiz_attempts a JOIN material_versions v ON v.id=a.version_id WHERE a.id=old.attempt_id AND a.status='completed') OR EXISTS(SELECT 1 FROM material_quiz_attempts a JOIN material_versions v ON v.id=a.version_id WHERE a.id=new.attempt_id AND a.status='completed')
BEGIN SELECT RAISE(ABORT, 'completed quiz answers are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_versions_delete_draft BEFORE DELETE ON material_quiz_versions
WHEN ((EXISTS(SELECT 1 FROM material_versions v WHERE v.id=old.version_id AND v.status='published')) AND NOT (EXISTS(SELECT 1 FROM material_deletion_members dm JOIN material_deletions d ON d.material_id=dm.deletion_id WHERE dm.material_id=(SELECT material_id FROM material_versions WHERE id=OLD.version_id) AND d.status IN ('pending','failed')))) AND NOT (EXISTS(SELECT 1 FROM material_history_members h JOIN material_history_prunes p ON p.operation_id=h.operation_id WHERE h.version_id=OLD.version_id AND p.status IN ('pending','failed')))
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_versions_deletion_insert BEFORE INSERT ON material_quiz_versions WHEN EXISTS(SELECT 1 FROM material_versions v JOIN material_deletion_members d ON d.material_id=v.material_id WHERE v.id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'deleted Material cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_versions_history_insert BEFORE INSERT ON material_quiz_versions WHEN EXISTS(SELECT 1 FROM material_history_members WHERE version_id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'pruned version cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_versions_history_update BEFORE UPDATE ON material_quiz_versions WHEN EXISTS(SELECT 1 FROM material_history_members WHERE version_id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'pruned version cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_versions_insert_draft BEFORE INSERT ON material_quiz_versions
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=new.version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_quiz_versions_update_draft BEFORE UPDATE ON material_quiz_versions
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=old.version_id AND v.status='published') OR EXISTS(SELECT 1 FROM material_versions v WHERE v.id=new.version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_review_delete BEFORE DELETE ON material_card_reviews
WHEN ((EXISTS(SELECT 1 FROM material_versions v WHERE v.id=old.version_id AND v.status='published')) AND NOT (EXISTS(SELECT 1 FROM material_deletion_members dm JOIN material_deletions d ON d.material_id=dm.deletion_id WHERE dm.material_id=(SELECT material_id FROM material_versions WHERE id=OLD.version_id) AND d.status IN ('pending','failed')))) AND NOT (EXISTS(SELECT 1 FROM material_history_members m JOIN material_history_prunes p ON p.operation_id=m.operation_id WHERE m.version_id=OLD.version_id AND p.status IN ('pending','failed')))
BEGIN SELECT RAISE(ABORT, 'card reviews are append only'); END;
--> statement-breakpoint
CREATE TRIGGER material_review_published BEFORE INSERT ON material_card_reviews
WHEN NOT EXISTS(SELECT 1 FROM material_versions v WHERE v.id=new.version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'card reviews require a published deck'); END;
--> statement-breakpoint
CREATE TRIGGER material_review_update BEFORE UPDATE ON material_card_reviews
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=old.version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'card reviews are append only'); END;
--> statement-breakpoint
CREATE TRIGGER material_selection_single_insert BEFORE INSERT ON material_quiz_selections
WHEN (SELECT question_kind FROM material_quiz_responses WHERE attempt_id=new.attempt_id AND question_id=new.question_id) IN ('single_choice','true_false')
          AND EXISTS(SELECT 1 FROM material_quiz_selections s WHERE s.attempt_id=new.attempt_id AND s.question_id=new.question_id )
BEGIN SELECT RAISE(ABORT, 'single choice answers may select exactly one choice'); END;
--> statement-breakpoint
CREATE TRIGGER material_selection_single_update BEFORE UPDATE ON material_quiz_selections
WHEN (SELECT question_kind FROM material_quiz_responses WHERE attempt_id=new.attempt_id AND question_id=new.question_id) IN ('single_choice','true_false')
          AND EXISTS(SELECT 1 FROM material_quiz_selections s WHERE s.attempt_id=new.attempt_id AND s.question_id=new.question_id AND (s.attempt_id != old.attempt_id OR s.question_id != old.question_id OR s.choice_id != old.choice_id))
BEGIN SELECT RAISE(ABORT, 'single choice answers may select exactly one choice'); END;
--> statement-breakpoint
CREATE TRIGGER material_version_parents_delete_draft BEFORE DELETE ON material_version_parents
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=old.version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_version_parents_history_capture BEFORE INSERT ON material_version_parents WHEN EXISTS(SELECT 1 FROM material_history_members WHERE version_id=NEW.parent_version_id) BEGIN SELECT RAISE(ABORT,'pruned version cannot be linked as new input'); END;
--> statement-breakpoint
CREATE TRIGGER material_version_parents_history_insert BEFORE INSERT ON material_version_parents WHEN EXISTS(SELECT 1 FROM material_history_members WHERE version_id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'pruned version cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER material_version_parents_history_update BEFORE UPDATE ON material_version_parents WHEN EXISTS(SELECT 1 FROM material_history_members WHERE version_id=NEW.version_id) BEGIN SELECT RAISE(ABORT,'pruned version cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER material_version_parents_insert_draft BEFORE INSERT ON material_version_parents
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=new.version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE INDEX `material_version_parents_material_idx` ON `material_version_parents` (`material_id`);
--> statement-breakpoint
CREATE INDEX `material_version_parents_parent_idx` ON `material_version_parents` (`parent_version_id`,`version_id`);
--> statement-breakpoint
CREATE TRIGGER material_version_parents_target_insert BEFORE INSERT ON material_version_parents
WHEN NOT EXISTS(SELECT 1 FROM material_versions v WHERE v.id=new.parent_version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'version dependencies must already be published'); END;
--> statement-breakpoint
CREATE TRIGGER material_version_parents_target_update BEFORE UPDATE ON material_version_parents
WHEN NOT EXISTS(SELECT 1 FROM material_versions v WHERE v.id=new.parent_version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'version dependencies must already be published'); END;
--> statement-breakpoint
CREATE TRIGGER material_version_parents_update_draft BEFORE UPDATE ON material_version_parents
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=old.version_id AND v.status='published') OR EXISTS(SELECT 1 FROM material_versions v WHERE v.id=new.version_id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published material content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER material_versions_delete_frozen BEFORE DELETE ON material_versions
WHEN EXISTS(SELECT 1 FROM material_versions v WHERE v.id=old.id AND v.status='published')
BEGIN SELECT RAISE(ABORT, 'published versions cannot be deleted'); END;
--> statement-breakpoint
CREATE TRIGGER material_versions_frozen BEFORE UPDATE ON material_versions WHEN (OLD.status='published' OR NEW.id IS NOT OLD.id OR NEW.material_id IS NOT OLD.material_id OR NEW.kind IS NOT OLD.kind OR NEW.number IS NOT OLD.number OR NEW.created_at IS NOT OLD.created_at)
AND NOT(NEW.id IS OLD.id AND NEW.material_id IS OLD.material_id AND NEW.kind IS OLD.kind AND NEW.number IS OLD.number AND NEW.status IS OLD.status AND NEW.operation IS OLD.operation AND NEW.creator IS OLD.creator AND NEW.generation_request_id IS OLD.generation_request_id AND NEW.created_at IS OLD.created_at AND NEW.published_at IS OLD.published_at AND ((NEW.instruction IS NULL AND NEW.language IS NULL AND (EXISTS(SELECT 1 FROM material_deletion_members m JOIN material_deletions d ON d.material_id=m.deletion_id WHERE m.material_id=OLD.material_id AND d.status IN('pending','failed')) OR EXISTS(SELECT 1 FROM material_history_members m JOIN material_history_prunes p ON p.operation_id=m.operation_id WHERE m.version_id=OLD.id AND p.status IN('pending','failed')))) OR (NEW.instruction IS NULL AND NEW.language IS OLD.language AND EXISTS(SELECT 1 FROM (SELECT request_id,kind FROM material_deletion_requests UNION ALL SELECT request_id,kind FROM material_history_requests) d JOIN material_generation_requests r ON r.id=d.request_id WHERE d.request_id=OLD.generation_request_id AND d.kind='generation' AND OLD.instruction IS json_extract(r.payload,'$.instruction'))))) BEGIN SELECT RAISE(ABORT,'published versions and version identities are immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `material_versions_generation_request_unique` ON `material_versions` (`generation_request_id`);
--> statement-breakpoint
CREATE INDEX `material_versions_heads_idx` ON `material_versions` (`material_id`,`status`,"number" desc);
--> statement-breakpoint
CREATE UNIQUE INDEX `material_versions_id_kind_unique` ON `material_versions` (`id`,`kind`);
--> statement-breakpoint
CREATE UNIQUE INDEX `material_versions_id_material_kind_unique` ON `material_versions` (`id`,`material_id`,`kind`);
--> statement-breakpoint
CREATE UNIQUE INDEX `material_versions_id_material_unique` ON `material_versions` (`id`,`material_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `material_versions_number_unique` ON `material_versions` (`material_id`,`number`);
--> statement-breakpoint
CREATE TRIGGER material_versions_publish_payload BEFORE UPDATE OF status ON material_versions WHEN NEW.status='published' AND CASE NEW.kind WHEN 'quiz' THEN NOT EXISTS(SELECT 1 FROM material_quiz_versions WHERE version_id=NEW.id) WHEN 'flashcards' THEN NOT EXISTS(SELECT 1 FROM material_flashcard_versions WHERE version_id=NEW.id) ELSE 1 END BEGIN SELECT RAISE(ABORT,'published learning artifacts require their typed payload'); END;
--> statement-breakpoint
CREATE TRIGGER material_versions_start_draft BEFORE INSERT ON material_versions
WHEN new.status != 'draft'
BEGIN SELECT RAISE(ABORT, 'material versions must start as drafts'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `materials_create_key_unique` ON `materials` (`create_key`);
--> statement-breakpoint
CREATE UNIQUE INDEX `materials_id_kind_unique` ON `materials` (`id`,`kind`);
--> statement-breakpoint
CREATE TRIGGER message_fts_ad AFTER DELETE ON message_versions WHEN old.status = 'complete' BEGIN
    INSERT INTO message_fts (message_fts, rowid, text) VALUES ('delete', old.id, old.text);
END;
--> statement-breakpoint
CREATE TRIGGER message_fts_ai AFTER INSERT ON message_versions WHEN new.status = 'complete' BEGIN
    INSERT INTO message_fts (rowid, text) VALUES (new.id, new.text);
END;
--> statement-breakpoint
CREATE TRIGGER message_fts_finish AFTER UPDATE OF status ON message_versions
WHEN old.status != 'complete' AND new.status = 'complete' BEGIN
    INSERT INTO message_fts (rowid, text) VALUES (new.id, new.text);
END;
--> statement-breakpoint
CREATE UNIQUE INDEX `message_parts_message_id_ordinal_unique` ON `message_parts` (`message_id`,`ordinal`);
--> statement-breakpoint
CREATE INDEX `message_parts_source_idx` ON `message_parts` (`source_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `message_versions_active_idx` ON `message_versions` (`message_id`) WHERE status IN ('pending', 'writing');
--> statement-breakpoint
CREATE INDEX `message_versions_based_on_idx` ON `message_versions` (`based_on`) WHERE based_on IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `message_versions_message_id_number_unique` ON `message_versions` (`message_id`,`number`);
--> statement-breakpoint
CREATE INDEX `messages_active_version_idx` ON `messages` (`active_version_id`) WHERE active_version_id IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `messages_note_capture_key_unique` ON `messages` (`note_id`,`capture_key`);
--> statement-breakpoint
CREATE INDEX `messages_note_idx` ON `messages` (`note_id`,`id`);
--> statement-breakpoint
CREATE INDEX `messages_recording_idx` ON `messages` (`recording_id`) WHERE recording_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX `messages_thread_idx` ON `messages` (`thread_root`,`id`) WHERE thread_root IS NOT NULL;
--> statement-breakpoint
CREATE TRIGGER note_deletion_correlations_delete_retained BEFORE DELETE ON "note_deletion_correlations"
BEGIN SELECT RAISE(ABORT, 'retirement identities are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER note_deletion_correlations_update_retained BEFORE UPDATE ON "note_deletion_correlations"
BEGIN SELECT RAISE(ABORT, 'retirement identities are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER note_deletion_identity BEFORE UPDATE ON "note_deletions"
WHEN NEW."note_id" IS NOT OLD."note_id" OR NEW.operation_id IS NOT OLD.operation_id OR NEW.created_at IS NOT OLD.created_at
 OR (OLD.status='completed' AND (NEW.status!='completed' OR NEW.completed_at IS NOT OLD.completed_at OR NEW.error_kind IS NOT OLD.error_kind))
BEGIN SELECT RAISE(ABORT, 'deletion identity and completion are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER note_deletion_retained BEFORE DELETE ON "note_deletions"
BEGIN SELECT RAISE(ABORT, 'deletion barriers are retained'); END;
--> statement-breakpoint
CREATE TRIGGER note_id_not_reusable BEFORE INSERT ON "notes"
WHEN EXISTS(SELECT 1 FROM "note_deletions" WHERE "note_id"=NEW.id)
BEGIN SELECT RAISE(ABORT, 'deleted session identity cannot be reused'); END;
--> statement-breakpoint
CREATE INDEX `note_materials_material_idx` ON `note_materials` (`material_id`,`note_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `note_materials_position_unique` ON `note_materials` (`note_id`,`position`);
--> statement-breakpoint
CREATE INDEX `note_pages_page_idx` ON `note_pages` (`page_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `note_pages_position_unique` ON `note_pages` (`note_id`,`position`);
--> statement-breakpoint
CREATE TRIGGER note_recording_posts_immutable BEFORE UPDATE ON "note_recording_posts"
BEGIN SELECT RAISE(ABORT,'conversation recording post is immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `note_recording_posts_message_idx` ON `note_recording_posts` (`message_id`);
--> statement-breakpoint
CREATE TRIGGER note_recording_posts_retain BEFORE DELETE ON "note_recording_posts"
WHEN EXISTS(SELECT 1 FROM "notes" s WHERE s.id=OLD."note_id")
BEGIN SELECT RAISE(ABORT,'conversation recording post is retained'); END;
--> statement-breakpoint
CREATE TRIGGER note_recording_posts_validate_insert BEFORE INSERT ON "note_recording_posts"
WHEN NOT EXISTS (
 SELECT 1 FROM messages m JOIN "notes" s ON s.id=m."note_id"
 JOIN message_versions v ON v.id=m.active_version_id AND v.message_id=m.id
 JOIN message_parts p ON p.message_id=m.id AND p.ordinal=0 JOIN sources src ON src.id=p.source_id
 WHERE m.id=NEW.message_id AND m."note_id"=NEW."note_id" AND m.role='user' AND m.recording_ms IS NOT NULL AND m.recorded_in=src.id AND v.origin='typed' AND v.status='complete' AND v.text='' AND src.origin='recording' AND src.kind='audio' AND src.mime LIKE 'audio/%'
)
BEGIN SELECT RAISE(ABORT,'invalid conversation recording post'); END;
--> statement-breakpoint
CREATE TRIGGER note_reply_requests_active_insert BEFORE INSERT ON "note_reply_requests" WHEN EXISTS(SELECT 1 FROM "note_retired_intents" r WHERE r.request_id=NEW.request_id) OR EXISTS(SELECT 1 FROM workflow_retired_correlations r WHERE r.correlation_id=NEW.request_id AND r.event_type='NoteGenerationRequested') BEGIN SELECT RAISE(ABORT,'retired reply cannot restore captured content'); END;
--> statement-breakpoint
CREATE TRIGGER note_reply_requests_active_update BEFORE UPDATE ON "note_reply_requests" WHEN EXISTS(SELECT 1 FROM "note_retired_intents" r WHERE r.request_id=NEW.request_id) OR EXISTS(SELECT 1 FROM workflow_retired_correlations r WHERE r.correlation_id=NEW.request_id AND r.event_type='NoteGenerationRequested') BEGIN SELECT RAISE(ABORT,'retired reply cannot restore captured content'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `note_reply_requests_version_idx` ON `note_reply_requests` (`version_id`);
--> statement-breakpoint
CREATE TRIGGER note_reply_sources_capture BEFORE INSERT ON "note_reply_sources"
WHEN (NEW.snapshot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "note_reply_requests" r,json_each(r.snapshot,'$.messages') m,json_each(m.value,'$.attachments') p
 WHERE r.request_id=NEW.request_id AND CAST(json_extract(p.value,'$.partId') AS INTEGER)=NEW.part_id
 AND CAST(json_extract(p.value,'$.sourceId') AS INTEGER)=NEW.source_id AND CAST(json_extract(p.value,'$.revision') AS INTEGER)=NEW.revision
 AND CAST(json_extract(p.value,'$.snapshotId') AS INTEGER)=NEW.snapshot_id)) OR (NEW.snapshot_id IS NULL AND NOT EXISTS(SELECT 1 FROM "note_reply_requests" r,json_each(r.snapshot,'$.pendingAttachments') p
 WHERE r.request_id=NEW.request_id AND CAST(json_extract(p.value,'$.partId') AS INTEGER)=NEW.part_id
 AND CAST(json_extract(p.value,'$.sourceId') AS INTEGER)=NEW.source_id AND CAST(json_extract(p.value,'$.inputRevision') AS INTEGER)=NEW.revision))
BEGIN SELECT RAISE(ABORT,'reply source pin does not match exact captured intent'); END;
--> statement-breakpoint
CREATE TRIGGER note_reply_sources_immutable BEFORE UPDATE ON "note_reply_sources"
WHEN NEW.request_id IS NOT OLD.request_id OR NEW.part_id IS NOT OLD.part_id OR NEW.source_id IS NOT OLD.source_id OR NEW.revision IS NOT OLD.revision
 OR (OLD.snapshot_id IS NOT NULL AND NEW.snapshot_id IS NOT OLD.snapshot_id) OR (NEW.snapshot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "note_reply_requests" r,json_each(r.snapshot,'$.messages') m,json_each(m.value,'$.attachments') p
 WHERE r.request_id=NEW.request_id AND CAST(json_extract(p.value,'$.partId') AS INTEGER)=NEW.part_id
 AND CAST(json_extract(p.value,'$.sourceId') AS INTEGER)=NEW.source_id AND CAST(json_extract(p.value,'$.revision') AS INTEGER)=NEW.revision
 AND CAST(json_extract(p.value,'$.snapshotId') AS INTEGER)=NEW.snapshot_id))
BEGIN SELECT RAISE(ABORT,'reply source identity is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER note_reply_sources_retained BEFORE DELETE ON "note_reply_sources"
WHEN EXISTS(SELECT 1 FROM "note_reply_requests" r WHERE r.request_id=OLD.request_id)
BEGIN SELECT RAISE(ABORT,'retained reply source pins require capture retirement'); END;
--> statement-breakpoint
CREATE INDEX `note_reply_sources_revision` ON `note_reply_sources` (`source_id`,`revision`);
--> statement-breakpoint
CREATE INDEX `note_reply_sources_snapshot` ON `note_reply_sources` (`snapshot_id`);
--> statement-breakpoint
CREATE TRIGGER note_reply_version_active_insert BEFORE INSERT ON message_versions WHEN EXISTS(SELECT 1 FROM workflow_retired_correlations r WHERE r.event_type='NoteGenerationRequested' AND (r.correlation_id=NEW.generation_request_id OR EXISTS(SELECT 1 FROM "note_reply_requests" captured WHERE captured.version_id=NEW.id AND captured.request_id=r.correlation_id))) BEGIN SELECT RAISE(ABORT,'retired reply cannot publish'); END;
--> statement-breakpoint
CREATE TRIGGER note_reply_version_active_update BEFORE UPDATE OF status,text ON message_versions WHEN EXISTS(SELECT 1 FROM workflow_retired_correlations r WHERE r.event_type='NoteGenerationRequested' AND (r.correlation_id=NEW.generation_request_id OR EXISTS(SELECT 1 FROM "note_reply_requests" captured WHERE captured.version_id=NEW.id AND captured.request_id=r.correlation_id))) BEGIN SELECT RAISE(ABORT,'retired reply cannot publish'); END;
--> statement-breakpoint
CREATE TRIGGER note_retired_intent_recapture BEFORE INSERT ON "note_run_contexts"
WHEN EXISTS(SELECT 1 FROM "note_retired_intents" r WHERE r."note_id"=NEW."note_id" AND r.intent_key=NEW.intent_key)
BEGIN SELECT RAISE(ABORT,'retired intent cannot capture newer content'); END;
--> statement-breakpoint
CREATE TRIGGER note_retired_intents_delete BEFORE DELETE ON "note_retired_intents" BEGIN SELECT RAISE(ABORT,'retired intent identity is retained'); END;
--> statement-breakpoint
CREATE TRIGGER note_retired_intents_owner BEFORE INSERT ON "note_retired_intents"
WHEN NOT EXISTS(SELECT 1 FROM "note_run_contexts" c WHERE c.request_id=NEW.request_id AND c."note_id"=NEW."note_id" AND c.intent_key=NEW.intent_key)
BEGIN SELECT RAISE(ABORT,'retired intent requires its exact captured identity'); END;
--> statement-breakpoint
CREATE TRIGGER note_retired_intents_update BEFORE UPDATE ON "note_retired_intents" BEGIN SELECT RAISE(ABORT,'retired intent identity is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER note_run_contexts_active_request BEFORE INSERT ON "note_run_contexts" WHEN EXISTS(SELECT 1 FROM "note_retired_intents" r WHERE r.request_id=NEW.request_id) OR EXISTS(SELECT 1 FROM workflow_retired_correlations r WHERE r.correlation_id=NEW.request_id AND r.event_type='NoteGenerationRequested') BEGIN SELECT RAISE(ABORT,'retired context cannot capture newer content'); END;
--> statement-breakpoint
CREATE TRIGGER note_run_contexts_immutable BEFORE UPDATE ON "note_run_contexts" BEGIN SELECT RAISE(ABORT,'captured session context is immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `note_run_contexts_intent_unique` ON `note_run_contexts` (`note_id`,`intent_key`);
--> statement-breakpoint
CREATE TRIGGER note_selection_exact_inputs BEFORE UPDATE OF selection ON "notes"
WHEN EXISTS(SELECT 1 FROM json_each(NEW.selection) j WHERE
 json_extract(j.value,'$.input.kind') IS NULL OR json_extract(j.value,'$.input.kind') NOT IN('page','source')
 OR (json_extract(j.value,'$.input.kind')='page' AND NOT EXISTS(SELECT 1 FROM "page_versions" v WHERE CAST(v.id AS TEXT)=CAST(json_extract(j.value,'$.input.versionId') AS TEXT) AND v.status='published' AND NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=v.id) AND NOT EXISTS(SELECT 1 FROM "page_deletions" d WHERE d."page_id"=v."page_id")))
 OR (json_extract(j.value,'$.input.kind')='source' AND NOT EXISTS(SELECT 1 FROM source_extraction_revisions e WHERE CAST(e.source_id AS TEXT)=CAST(json_extract(j.value,'$.input.sourceId') AS TEXT) AND CAST(e.revision AS TEXT)=CAST(json_extract(j.value,'$.input.revision') AS TEXT) AND CAST(e.snapshot_id AS TEXT)=CAST(json_extract(j.value,'$.input.snapshotId') AS TEXT))))
BEGIN SELECT RAISE(ABORT,'session selection requires available exact domain inputs'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `note_sources_position` ON `note_sources` (`note_id`,`position`);
--> statement-breakpoint
CREATE UNIQUE INDEX `notes_assistant_for_note_unique` ON `notes` (`assistant_for_note_id`);
--> statement-breakpoint
CREATE TRIGGER page_annotation_head BEFORE UPDATE ON "page_annotations"
WHEN NEW.id!=OLD.id OR NEW."page_id"!=OLD."page_id" OR NEW.revision!=OLD.revision+1 OR NOT EXISTS(SELECT 1 FROM "page_annotation_revisions" WHERE annotation_id=NEW.id AND revision=NEW.revision)
BEGIN SELECT RAISE(ABORT,'annotation head requires exact next revision'); END;
--> statement-breakpoint
CREATE TRIGGER page_annotation_retired_insert BEFORE INSERT ON page_annotation_revisions
WHEN EXISTS(SELECT 1 FROM page_deletions d WHERE d.page_id=NEW.page_id)
 OR EXISTS(SELECT 1 FROM page_retirements r WHERE r.version_id=NEW.version_id)
BEGIN SELECT RAISE(ABORT,'retired annotation content cannot be recreated'); END;
--> statement-breakpoint
CREATE TRIGGER page_annotation_revision_owner BEFORE INSERT ON "page_annotation_revisions"
WHEN NOT EXISTS(SELECT 1 FROM "page_annotations" a JOIN "page_versions" v ON v.id=NEW.version_id AND v."page_id"=a."page_id" WHERE a.id=NEW.annotation_id AND a."page_id"=NEW."page_id" AND v.status='published' AND (NEW.revision=a.revision+1 OR (NEW.revision=1 AND a.revision=1))
AND CAST(json_extract(NEW.payload,'$.id') AS INTEGER)=NEW.annotation_id AND CAST(json_extract(NEW.payload,'$.revision') AS INTEGER)=NEW.revision AND CAST(json_extract(NEW.payload,'$.target.pageId') AS INTEGER)=NEW."page_id" AND CAST(json_extract(NEW.payload,'$.target.range.versionId') AS INTEGER)=NEW.version_id AND CAST(json_extract(NEW.payload,'$.target.range.snapshotId') AS INTEGER)=NEW.snapshot_id)
BEGIN SELECT RAISE(ABORT,'annotation revision requires exact published ownership'); END;
--> statement-breakpoint
CREATE TRIGGER page_annotation_revisions_delete BEFORE DELETE ON page_annotation_revisions
WHEN NOT EXISTS(SELECT 1 FROM page_deletions d WHERE d.page_id=OLD.page_id)
BEGIN SELECT RAISE(ABORT,'annotation history requires entity deletion'); END;
--> statement-breakpoint
CREATE TRIGGER page_annotation_revisions_update BEFORE UPDATE ON "page_annotation_revisions" BEGIN SELECT RAISE(ABORT,'annotation revisions are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_annotation_snapshot BEFORE INSERT ON "page_annotation_revisions"
WHEN NOT EXISTS(SELECT 1 FROM "page_versions" WHERE id=NEW.version_id AND "page_id"=NEW."page_id" AND content_snapshot_id=NEW.snapshot_id)
BEGIN SELECT RAISE(ABORT,'annotation target must match exact authored version'); END;
--> statement-breakpoint
CREATE TRIGGER page_annotations_delete BEFORE DELETE ON "page_annotations" BEGIN SELECT RAISE(ABORT,'annotation identity is retained'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `page_annotations_owner` ON `page_annotations` (`id`,`page_id`);
--> statement-breakpoint
CREATE TRIGGER page_blocks_delete BEFORE DELETE ON blocks WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE v.status='published' AND (v.content_snapshot_id=OLD.document_id) AND NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=v.id)) BEGIN SELECT RAISE(ABORT,'published document content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_blocks_insert BEFORE INSERT ON blocks
WHEN EXISTS (SELECT 1 FROM "page_versions" v WHERE v.status='published' AND (v.content_snapshot_id=NEW.document_id))
BEGIN SELECT RAISE(ABORT, 'published document content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_blocks_update BEFORE UPDATE ON blocks WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE v.status='published' AND (v.content_snapshot_id=OLD.document_id OR v.content_snapshot_id=NEW.document_id) AND NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=v.id)) BEGIN SELECT RAISE(ABORT,'published document content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_citation_assessments_exact_user_insert BEFORE INSERT ON "page_citation_assessments"
WHEN json_type(NEW.payload,'$.independentVerification') IS NOT 'false'
 OR json_extract(NEW.payload,'$.suppliedBy') IS NOT 'user'
 OR json_type(NEW.payload,'$.note') IS NOT 'text'
 OR json_type(NEW.payload,'$.judgment') IS NOT 'text'
 OR json_type(NEW.payload,'$.evidenceRange') IS NOT 'object'
 OR json_extract(NEW.payload,'$.judgment') NOT IN('supports','contradicts','uncertain')
 OR NOT EXISTS(SELECT 1 FROM "page_versions" v
 JOIN "page_citations" c ON c.version_id=v.id AND c.marker=NEW.marker
 JOIN "page_inputs" i ON i.id=c.input_id AND i.version_id=v.id
 WHERE v.id=NEW.version_id AND v.status='published'
 AND NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=v.id)
 AND CAST(json_extract(NEW.payload,'$.claim.pageId') AS INTEGER)=v."page_id"
 AND CAST(json_extract(NEW.payload,'$.claim.range.versionId') AS INTEGER)=v.id
 AND CAST(json_extract(NEW.payload,'$.claim.range.snapshotId') AS INTEGER)=v.content_snapshot_id
 AND json_extract(NEW.payload,'$.claim.range.start')>=0 AND json_extract(NEW.payload,'$.claim.range.end')>json_extract(NEW.payload,'$.claim.range.start')
 AND EXISTS(SELECT 1 FROM blocks b WHERE b.document_id=v.content_snapshot_id AND b.editing_id=json_extract(NEW.payload,'$.claim.range.blockId'))
 AND json_extract(NEW.payload,'$.marker')=NEW.marker AND json_extract(NEW.payload,'$.citation.marker')=NEW.marker
 AND json_extract(NEW.payload,'$.citation.quote') IS c.quote
 AND json_extract(c.target,'$.blockId') IS NOT NULL
 AND json_extract(NEW.payload,'$.citation.target.blockId') IS json_extract(c.target,'$.blockId')
 AND json_extract(NEW.payload,'$.citation.target.start') IS json_extract(c.target,'$.start')
 AND json_extract(NEW.payload,'$.citation.target.end') IS json_extract(c.target,'$.end')
 AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree(json_extract(NEW.payload,'$.citation.anchor')) EXCEPT SELECT fullkey,type,atom FROM json_tree(c.anchor))
 AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree(c.anchor) EXCEPT SELECT fullkey,type,atom FROM json_tree(json_extract(NEW.payload,'$.citation.anchor')))

 AND json_extract(NEW.payload,'$.evidenceRange.blockId') IS json_extract(c.target,'$.blockId')
 AND json_extract(NEW.payload,'$.evidenceRange.start') IS json_extract(c.target,'$.start')
 AND json_extract(NEW.payload,'$.evidenceRange.end') IS json_extract(c.target,'$.end')
 AND ((i."page_version_id" IS NOT NULL AND json_extract(NEW.payload,'$.evidence.kind')='page'
   AND CAST(json_extract(NEW.payload,'$.evidence.versionId') AS INTEGER)=i."page_version_id"
   AND json_extract(NEW.payload,'$.citation.input.kind')='page'
   AND CAST(json_extract(NEW.payload,'$.citation.input.versionId') AS INTEGER)=i."page_version_id")
 OR (i.source_id IS NOT NULL AND i.source_snapshot_id IS NOT NULL AND json_extract(NEW.payload,'$.evidence.kind')='source'
   AND CAST(json_extract(NEW.payload,'$.evidence.sourceId') AS INTEGER)=i.source_id
   AND CAST(json_extract(NEW.payload,'$.evidence.revision') AS INTEGER)=i.source_revision
   AND CAST(json_extract(NEW.payload,'$.evidence.snapshotId') AS INTEGER)=i.source_snapshot_id
   AND json_extract(NEW.payload,'$.citation.input.kind')='source'
   AND CAST(json_extract(NEW.payload,'$.citation.input.sourceId') AS INTEGER)=i.source_id
   AND CAST(json_extract(NEW.payload,'$.citation.input.revision') AS INTEGER)=i.source_revision
   AND CAST(json_extract(NEW.payload,'$.citation.input.snapshotId') AS INTEGER)=i.source_snapshot_id)))
BEGIN SELECT RAISE(ABORT,'judgments require an exact declared citation and remain user supplied'); END;
--> statement-breakpoint
CREATE TRIGGER page_citation_assessments_immutable_update BEFORE UPDATE ON "page_citation_assessments" BEGIN SELECT RAISE(ABORT,'document evidence is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_citation_assessments_retained BEFORE DELETE ON "page_citation_assessments"
WHEN NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=OLD.version_id)
BEGIN SELECT RAISE(ABORT,'user judgments require explicit body retirement'); END;
--> statement-breakpoint
CREATE TRIGGER page_citation_retained BEFORE INSERT ON "page_retirements"
WHEN EXISTS(SELECT 1 FROM citations c JOIN "page_versions" v ON v.id=NEW.version_id WHERE c.authored_version_id=v.id OR c.document_id=v.content_snapshot_id)
BEGIN SELECT RAISE(ABORT,'raw citations retain exact authored bodies'); END;
--> statement-breakpoint
CREATE TRIGGER page_citations_delete BEFORE DELETE ON "page_citations" WHEN (EXISTS(SELECT 1 FROM "page_versions" WHERE id=OLD.version_id AND status='published')) AND NOT EXISTS(SELECT 1 FROM "page_retirements" WHERE version_id=OLD.version_id) BEGIN SELECT RAISE(ABORT,'published document evidence is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_citations_insert BEFORE INSERT ON "page_citations" WHEN EXISTS(SELECT 1 FROM "page_versions" WHERE id=NEW.version_id AND status='published') BEGIN SELECT RAISE(ABORT,'published document evidence is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_citations_update BEFORE UPDATE ON "page_citations" WHEN EXISTS(SELECT 1 FROM "page_versions" WHERE id IN(OLD.version_id,NEW.version_id) AND status='published') BEGIN SELECT RAISE(ABORT,'published document evidence is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_content_snapshots_delete BEFORE DELETE ON content_snapshots WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE v.status='published' AND (v.content_snapshot_id=OLD.id) AND NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=v.id)) BEGIN SELECT RAISE(ABORT,'published document content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_content_snapshots_update BEFORE UPDATE ON content_snapshots WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE v.status='published' AND (v.content_snapshot_id=OLD.id OR v.content_snapshot_id=NEW.id) AND NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=v.id)) BEGIN SELECT RAISE(ABORT,'published document content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_document_assets_delete BEFORE DELETE ON document_assets WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE v.status='published' AND (v.content_snapshot_id=OLD.document_id) AND NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=v.id)) BEGIN SELECT RAISE(ABORT,'published document content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_document_assets_insert BEFORE INSERT ON document_assets
WHEN EXISTS (SELECT 1 FROM "page_versions" v WHERE v.status='published' AND (v.content_snapshot_id=NEW.document_id))
BEGIN SELECT RAISE(ABORT, 'published document content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_document_assets_update BEFORE UPDATE ON document_assets WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE v.status='published' AND (v.content_snapshot_id=OLD.document_id OR v.content_snapshot_id=NEW.document_id) AND NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=v.id)) BEGIN SELECT RAISE(ABORT,'published document content is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_edit_receipts_delete BEFORE DELETE ON "page_edit_receipts"
BEGIN SELECT RAISE(ABORT, 'document edit receipts are immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `page_edit_receipts_submitted_unique` ON `page_edit_receipts` (`submitted_version_id`);
--> statement-breakpoint
CREATE TRIGGER page_edit_receipts_update BEFORE UPDATE ON "page_edit_receipts"
BEGIN SELECT RAISE(ABORT, 'document edit receipts are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_generation_base_insert BEFORE INSERT ON "page_generation_requests"
WHEN (1) AND NEW.expected_version_id IS NOT NULL AND NOT (EXISTS(SELECT 1 FROM "page_versions" b WHERE b.id=NEW.expected_version_id AND b."page_id"=NEW."page_id" AND b.status='published' AND NOT EXISTS(SELECT 1 FROM "page_retirements" x WHERE x.version_id=b.id)))
BEGIN SELECT RAISE(ABORT,'generation requires its exact retained authored base'); END;
--> statement-breakpoint
CREATE TRIGGER page_generation_base_update BEFORE UPDATE OF result_version_id ON "page_generation_requests"
WHEN (OLD.result_version_id IS NULL AND NEW.result_version_id IS NOT NULL) AND NEW.expected_version_id IS NOT NULL AND NOT (EXISTS(SELECT 1 FROM "page_versions" b WHERE b.id=NEW.expected_version_id AND b."page_id"=NEW."page_id" AND b.status='published' AND NOT EXISTS(SELECT 1 FROM "page_retirements" x WHERE x.version_id=b.id)))
BEGIN SELECT RAISE(ABORT,'generation requires its exact retained authored base'); END;
--> statement-breakpoint
CREATE TRIGGER page_generation_intent BEFORE UPDATE ON "page_generation_requests"
WHEN NEW.id IS NOT OLD.id OR NEW."page_id" IS NOT OLD."page_id" OR NEW.expected_version_id IS NOT OLD.expected_version_id OR NEW.intent_hash IS NOT OLD.intent_hash OR NEW.created_at IS NOT OLD.created_at OR (NEW."note_id" IS NOT OLD."note_id" AND NEW."note_id" IS NOT NULL) OR (OLD.result_version_id IS NOT NULL AND NEW.result_version_id IS NOT OLD.result_version_id)
BEGIN SELECT RAISE(ABORT,'generation publication intent and result are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_generation_requests_retained_delete BEFORE DELETE ON "page_generation_requests"
WHEN 1
BEGIN SELECT RAISE(ABORT,'authored generation identities are retained'); END;
--> statement-breakpoint
CREATE TRIGGER page_generation_result_insert BEFORE INSERT ON "page_generation_requests"
WHEN NEW.result_version_id IS NOT NULL AND (NOT (EXISTS(SELECT 1 FROM "page_versions" v WHERE v.id=NEW.result_version_id AND v."page_id"=NEW."page_id" AND v.creator='agent' AND v.operation IN ('generate','summarize','translate')
 AND NOT EXISTS(SELECT 1 FROM "page_retirements" x WHERE x.version_id=v.id)
 AND ((NEW.expected_version_id IS NULL AND v.status='published' AND v.number=1)
 OR (NEW.expected_version_id IS NOT NULL
  AND (SELECT COUNT(*) FROM "page_version_parents" p WHERE p.version_id=v.id)=1
  AND EXISTS(SELECT 1 FROM "page_version_parents" p WHERE p.version_id=v.id AND p.parent_version_id=NEW.expected_version_id AND p."page_id"=NEW."page_id")
  AND (v.status='published' OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.request_id=NEW.id AND p.base_version_id=NEW.expected_version_id AND p.proposed_version_id=v.id)))))) OR NOT (NOT EXISTS(SELECT 1 FROM "page_transform_requests" WHERE id=NEW.id) OR EXISTS(
 SELECT 1 FROM "page_transform_requests" tr
 JOIN "page_versions" v ON v.id=NEW.result_version_id
 JOIN "pages" output ON output.id=v."page_id"
 WHERE tr.id=NEW.id AND tr."note_id" IS NULL AND NEW."note_id" IS NULL
 AND NEW.expected_version_id IS NULL AND tr.cancelled=0
 AND json_type(tr.request,'$.merge')='object'
 AND json_extract(tr.request,'$.contextRequestId')=tr.context_request_id
 AND tr.context_request_id='merge/' || json_extract(tr.request,'$.merge.key')
 AND json_extract(tr.request,'$.editTargetVersionId') IS NULL
 AND json_extract(tr.request,'$.title')=json_extract(tr.request,'$.merge.title')
 AND output.title=json_extract(tr.request,'$.title')
 AND v.operation='generate' AND v.language IS json_extract(tr.request,'$.merge.language')
 AND v.instruction=CASE WHEN tr.instruction!='' THEN tr.instruction ELSE (SELECT group_concat(value,', ') FROM json_each(tr.request,'$.operations')) END
 AND NOT EXISTS(SELECT 1 FROM workflow_retired_correlations r WHERE r.correlation_id IN (tr.id,tr.context_request_id))
 AND NOT EXISTS(SELECT 1 FROM workflow_instances e WHERE (e.status='cancelled' OR e.cancel_requested=1 OR e.terminate_requested=1) AND json_extract(e.input,'$.event.correlationId') IN (tr.id,tr.context_request_id))
 AND json_type(tr.request,'$.merge.versions')='array'
 AND json_array_length(tr.request,'$.merge.versions') BETWEEN 2 AND 20
 AND (SELECT COUNT(*) FROM "page_inputs" i WHERE i.version_id=v.id)=json_array_length(tr.request,'$.merge.versions')
 AND (SELECT COUNT(DISTINCT b."page_id") FROM json_each(tr.request,'$.merge.versions') j
      JOIN "page_versions" b ON CAST(b.id AS TEXT)=j.value)=json_array_length(tr.request,'$.merge.versions')
 AND NOT EXISTS(
   SELECT 1 FROM json_each(tr.request,'$.merge.versions') j WHERE NOT EXISTS(
     SELECT 1 FROM "page_versions" b
     JOIN "pages" d ON d.id=b."page_id"
     JOIN "page_inputs" i ON i.version_id=v.id AND i."page_version_id"=b.id AND i.position=CAST(j.key AS INTEGER)
     WHERE CAST(b.id AS TEXT)=j.value AND b.status='published'
     AND b."page_id"!=v."page_id" AND d.archived_at IS NULL
     AND NOT EXISTS(SELECT 1 FROM "page_versions" newer WHERE newer."page_id"=b."page_id" AND newer.status='published' AND newer.number>b.number)
     AND NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=b.id)
     AND NOT EXISTS(SELECT 1 FROM "page_deletions" x WHERE x."page_id"=b."page_id")
   )
 )
) OR EXISTS(
 SELECT 1 FROM page_transform_requests tr
 JOIN page_versions v ON v.id=NEW.result_version_id AND v.page_id=NEW.page_id
 JOIN pages output ON output.id=v.page_id
 WHERE tr.id=NEW.id AND tr.note_id IS NULL AND NEW.note_id IS NULL
 AND NEW.expected_version_id IS NULL AND tr.cancelled=0
 AND json_type(tr.request,'$.studyNotes')='object'
 AND tr.context_request_id='study-notes/' || json_extract(tr.request,'$.studyNotes.key')
 AND json_extract(tr.request,'$.contextRequestId')=tr.context_request_id
 AND json_extract(tr.request,'$.editTargetVersionId') IS NULL
 AND output.title=json_extract(tr.request,'$.studyNotes.title')
 AND v.operation='summarize' AND v.language IS json_extract(tr.request,'$.studyNotes.language')
 AND v.instruction=CASE WHEN tr.instruction!='' THEN tr.instruction ELSE 'summarize, structure' END
 AND NOT EXISTS(SELECT 1 FROM workflow_retired_correlations r WHERE r.correlation_id IN (tr.id,tr.context_request_id))
 AND NOT EXISTS(SELECT 1 FROM workflow_instances e WHERE (e.status='cancelled' OR e.cancel_requested=1 OR e.terminate_requested=1) AND json_extract(e.input,'$.event.correlationId') IN (tr.id,tr.context_request_id))
 AND json_array_length(tr.request,'$.studyNotes.inputs') BETWEEN 1 AND 20
 AND NOT EXISTS(
   SELECT 1 FROM json_each(tr.request,'$.studyNotes.inputs') j
   WHERE CASE json_extract(j.value,'$.kind')
     WHEN 'page' THEN NOT EXISTS(
       SELECT 1 FROM page_inputs i WHERE i.version_id=v.id
         AND CAST(i.page_version_id AS TEXT)=json_extract(j.value,'$.versionId')
     )
     WHEN 'source' THEN NOT EXISTS(
       SELECT 1 FROM page_inputs i WHERE i.version_id=v.id
         AND CAST(i.source_id AS TEXT)=json_extract(j.value,'$.sourceId')
         AND CAST(i.source_revision AS TEXT)=json_extract(j.value,'$.revision')
         AND CAST(i.source_snapshot_id AS TEXT)=json_extract(j.value,'$.snapshotId')
     )
     WHEN 'note' THEN NOT EXISTS(
       SELECT 1 FROM note_run_contexts c JOIN project_notes p ON p.note_id=c.note_id
       WHERE c.request_id=json_extract(j.value,'$.contextId')
         AND c.intent_key='study-evidence/'||c.request_id
         AND CAST(p.project_id AS TEXT)=json_extract(tr.request,'$.studyNotes.projectId')
         AND NOT EXISTS(SELECT 1 FROM note_deletions d WHERE d.note_id=c.note_id)
         AND NOT EXISTS(
           SELECT 1 FROM json_each(c.snapshot,'$.messages') m
           WHERE NOT EXISTS(
             SELECT 1 FROM page_inputs i WHERE i.version_id=v.id
               AND CAST(i.exact_message_version_id AS TEXT)=json_extract(m.value,'$.versionId')
           )
         )
     )
     ELSE 1
   END
 )
 AND (SELECT COUNT(*) FROM page_inputs i WHERE i.version_id=v.id)=(
   SELECT COUNT(*) FROM json_each(tr.request,'$.studyNotes.inputs') j
   WHERE json_extract(j.value,'$.kind')!='note'
 ) + (
   SELECT COUNT(DISTINCT json_extract(m.value,'$.versionId'))
   FROM json_each(tr.request,'$.studyNotes.inputs') j
   JOIN note_run_contexts c ON c.request_id=json_extract(j.value,'$.contextId')
   JOIN json_each(c.snapshot,'$.messages') m
   WHERE json_extract(j.value,'$.kind')='note'
 )
) OR EXISTS(
 SELECT 1 FROM "page_transform_requests" tr JOIN "note_run_contexts" c ON c.request_id=tr.context_request_id JOIN "page_versions" v ON v.id=NEW.result_version_id
 WHERE tr.id=NEW.id AND (NEW."note_id" IS NULL OR NEW."note_id"=tr."note_id") AND tr.cancelled=0 AND tr."note_id" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "note_deletions" d WHERE d."note_id"=tr."note_id")
 AND NOT EXISTS(SELECT 1 FROM workflow_retired_correlations r WHERE r.correlation_id IN (tr.id,tr.context_request_id))
 AND NOT EXISTS(SELECT 1 FROM workflow_instances e WHERE (e.status='cancelled' OR e.cancel_requested=1 OR e.terminate_requested=1) AND json_extract(e.input,'$.event.correlationId') IN (tr.id,tr.context_request_id))
 AND tr.context_request_id=c.request_id AND c."note_id"=tr."note_id"
 AND json_extract(c.snapshot,'$.requestId')=c.request_id AND json_extract(c.snapshot,'$.noteId')=CAST(c."note_id" AS TEXT)
 AND json_extract(tr.request,'$.contextRequestId')=tr.context_request_id
 AND json_extract(tr.request,'$.editTargetVersionId') IS CASE WHEN NEW.expected_version_id IS NULL THEN NULL ELSE CAST(NEW.expected_version_id AS TEXT) END
 AND (NEW.expected_version_id IS NULL OR EXISTS(SELECT 1 FROM json_each(c.snapshot,'$.inputs') j JOIN "page_versions" b ON CAST(json_extract(j.value,'$.input.versionId') AS INTEGER)=b.id
  WHERE json_extract(j.value,'$.input.kind')='page' AND b.id=NEW.expected_version_id
   AND json_extract(j.value,'$.scope.kind')='document' AND json_extract(j.value,'$.snapshotId')=CAST(b.content_snapshot_id AS TEXT)))
 AND NOT EXISTS(SELECT 1 FROM json_each(c.snapshot,'$.inputs') j WHERE
  (json_extract(j.value,'$.input.kind')='page' AND NOT EXISTS(SELECT 1 FROM "page_versions" b JOIN "note_context_pages" p ON p.version_id=b.id AND p.request_id=c.request_id
   WHERE b.id=CAST(json_extract(j.value,'$.input.versionId') AS INTEGER) AND CAST(b.content_snapshot_id AS TEXT)=json_extract(j.value,'$.snapshotId')))
  OR (json_extract(j.value,'$.input.kind')='source' AND NOT EXISTS(SELECT 1 FROM "note_context_sources" p WHERE p.request_id=c.request_id
   AND CAST(p.source_id AS TEXT)=json_extract(j.value,'$.input.sourceId') AND CAST(p.revision AS TEXT)=json_extract(j.value,'$.input.revision')
   AND CAST(p.snapshot_id AS TEXT)=json_extract(j.value,'$.input.snapshotId') AND CAST(p.snapshot_id AS TEXT)=json_extract(j.value,'$.snapshotId')))
  OR json_extract(j.value,'$.input.kind') IS NULL OR json_extract(j.value,'$.input.kind') NOT IN ('page','source'))
 AND (SELECT COUNT(*) FROM "page_inputs" i WHERE i.version_id=NEW.result_version_id)=
  (SELECT COUNT(*) FROM "note_context_pages" WHERE request_id=c.request_id)+(SELECT COUNT(*) FROM "note_context_sources" WHERE request_id=c.request_id)+json_array_length(c.snapshot,'$.messages')
 AND NOT EXISTS(SELECT version_id FROM "note_context_pages" WHERE request_id=c.request_id EXCEPT SELECT "page_version_id" FROM "page_inputs" WHERE version_id=NEW.result_version_id AND "page_version_id" IS NOT NULL)
 AND NOT EXISTS(SELECT "page_version_id" FROM "page_inputs" WHERE version_id=NEW.result_version_id AND "page_version_id" IS NOT NULL EXCEPT SELECT version_id FROM "note_context_pages" WHERE request_id=c.request_id)
 AND NOT EXISTS(SELECT source_id,revision,snapshot_id FROM "note_context_sources" WHERE request_id=c.request_id EXCEPT SELECT source_id,source_revision,source_snapshot_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND source_id IS NOT NULL)
 AND NOT EXISTS(SELECT source_id,source_revision,source_snapshot_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND source_id IS NOT NULL EXCEPT SELECT source_id,revision,snapshot_id FROM "note_context_sources" WHERE request_id=c.request_id)
 AND NOT EXISTS(SELECT CAST(json_extract(j.value,'$.versionId') AS INTEGER) FROM json_each(c.snapshot,'$.messages') j EXCEPT SELECT exact_message_version_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND exact_message_version_id IS NOT NULL)
 AND NOT EXISTS(SELECT exact_message_version_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND exact_message_version_id IS NOT NULL EXCEPT SELECT CAST(json_extract(j.value,'$.versionId') AS INTEGER) FROM json_each(c.snapshot,'$.messages') j)
 AND v.instruction=CASE WHEN tr.instruction!='' THEN tr.instruction ELSE (SELECT group_concat(value,', ') FROM json_each(tr.request,'$.operations')) END
 AND v.operation=CASE WHEN EXISTS(SELECT 1 FROM json_each(tr.request,'$.operations') WHERE value='translate') THEN 'translate' WHEN EXISTS(SELECT 1 FROM json_each(tr.request,'$.operations') WHERE value='summarize') THEN 'summarize' ELSE 'generate' END
 AND (NEW.expected_version_id IS NOT NULL OR (SELECT title FROM "pages" WHERE id=v."page_id")=json_extract(tr.request,'$.title')))))
BEGIN SELECT RAISE(ABORT,'authored generation result does not match its exact retained authority'); END;
--> statement-breakpoint
CREATE TRIGGER page_generation_result_update BEFORE UPDATE OF result_version_id ON "page_generation_requests"
WHEN NEW.result_version_id IS NOT NULL AND OLD.result_version_id IS NULL AND (NOT (EXISTS(SELECT 1 FROM "page_versions" v WHERE v.id=NEW.result_version_id AND v."page_id"=NEW."page_id" AND v.creator='agent' AND v.operation IN ('generate','summarize','translate')
 AND NOT EXISTS(SELECT 1 FROM "page_retirements" x WHERE x.version_id=v.id)
 AND ((NEW.expected_version_id IS NULL AND v.status='published' AND v.number=1)
 OR (NEW.expected_version_id IS NOT NULL
  AND (SELECT COUNT(*) FROM "page_version_parents" p WHERE p.version_id=v.id)=1
  AND EXISTS(SELECT 1 FROM "page_version_parents" p WHERE p.version_id=v.id AND p.parent_version_id=NEW.expected_version_id AND p."page_id"=NEW."page_id")
  AND (v.status='published' OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.request_id=NEW.id AND p.base_version_id=NEW.expected_version_id AND p.proposed_version_id=v.id)))))) OR NOT (NOT EXISTS(SELECT 1 FROM "page_transform_requests" WHERE id=NEW.id) OR EXISTS(
 SELECT 1 FROM "page_transform_requests" tr
 JOIN "page_versions" v ON v.id=NEW.result_version_id
 JOIN "pages" output ON output.id=v."page_id"
 WHERE tr.id=NEW.id AND tr."note_id" IS NULL AND NEW."note_id" IS NULL
 AND NEW.expected_version_id IS NULL AND tr.cancelled=0
 AND json_type(tr.request,'$.merge')='object'
 AND json_extract(tr.request,'$.contextRequestId')=tr.context_request_id
 AND tr.context_request_id='merge/' || json_extract(tr.request,'$.merge.key')
 AND json_extract(tr.request,'$.editTargetVersionId') IS NULL
 AND json_extract(tr.request,'$.title')=json_extract(tr.request,'$.merge.title')
 AND output.title=json_extract(tr.request,'$.title')
 AND v.operation='generate' AND v.language IS json_extract(tr.request,'$.merge.language')
 AND v.instruction=CASE WHEN tr.instruction!='' THEN tr.instruction ELSE (SELECT group_concat(value,', ') FROM json_each(tr.request,'$.operations')) END
 AND NOT EXISTS(SELECT 1 FROM workflow_retired_correlations r WHERE r.correlation_id IN (tr.id,tr.context_request_id))
 AND NOT EXISTS(SELECT 1 FROM workflow_instances e WHERE (e.status='cancelled' OR e.cancel_requested=1 OR e.terminate_requested=1) AND json_extract(e.input,'$.event.correlationId') IN (tr.id,tr.context_request_id))
 AND json_type(tr.request,'$.merge.versions')='array'
 AND json_array_length(tr.request,'$.merge.versions') BETWEEN 2 AND 20
 AND (SELECT COUNT(*) FROM "page_inputs" i WHERE i.version_id=v.id)=json_array_length(tr.request,'$.merge.versions')
 AND (SELECT COUNT(DISTINCT b."page_id") FROM json_each(tr.request,'$.merge.versions') j
      JOIN "page_versions" b ON CAST(b.id AS TEXT)=j.value)=json_array_length(tr.request,'$.merge.versions')
 AND NOT EXISTS(
   SELECT 1 FROM json_each(tr.request,'$.merge.versions') j WHERE NOT EXISTS(
     SELECT 1 FROM "page_versions" b
     JOIN "pages" d ON d.id=b."page_id"
     JOIN "page_inputs" i ON i.version_id=v.id AND i."page_version_id"=b.id AND i.position=CAST(j.key AS INTEGER)
     WHERE CAST(b.id AS TEXT)=j.value AND b.status='published'
     AND b."page_id"!=v."page_id" AND d.archived_at IS NULL
     AND NOT EXISTS(SELECT 1 FROM "page_versions" newer WHERE newer."page_id"=b."page_id" AND newer.status='published' AND newer.number>b.number)
     AND NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=b.id)
     AND NOT EXISTS(SELECT 1 FROM "page_deletions" x WHERE x."page_id"=b."page_id")
   )
 )
) OR EXISTS(
 SELECT 1 FROM page_transform_requests tr
 JOIN page_versions v ON v.id=NEW.result_version_id AND v.page_id=NEW.page_id
 JOIN pages output ON output.id=v.page_id
 WHERE tr.id=NEW.id AND tr.note_id IS NULL AND NEW.note_id IS NULL
 AND NEW.expected_version_id IS NULL AND tr.cancelled=0
 AND json_type(tr.request,'$.studyNotes')='object'
 AND tr.context_request_id='study-notes/' || json_extract(tr.request,'$.studyNotes.key')
 AND json_extract(tr.request,'$.contextRequestId')=tr.context_request_id
 AND json_extract(tr.request,'$.editTargetVersionId') IS NULL
 AND output.title=json_extract(tr.request,'$.studyNotes.title')
 AND v.operation='summarize' AND v.language IS json_extract(tr.request,'$.studyNotes.language')
 AND v.instruction=CASE WHEN tr.instruction!='' THEN tr.instruction ELSE 'summarize, structure' END
 AND NOT EXISTS(SELECT 1 FROM workflow_retired_correlations r WHERE r.correlation_id IN (tr.id,tr.context_request_id))
 AND NOT EXISTS(SELECT 1 FROM workflow_instances e WHERE (e.status='cancelled' OR e.cancel_requested=1 OR e.terminate_requested=1) AND json_extract(e.input,'$.event.correlationId') IN (tr.id,tr.context_request_id))
 AND json_array_length(tr.request,'$.studyNotes.inputs') BETWEEN 1 AND 20
 AND NOT EXISTS(
   SELECT 1 FROM json_each(tr.request,'$.studyNotes.inputs') j
   WHERE CASE json_extract(j.value,'$.kind')
     WHEN 'page' THEN NOT EXISTS(
       SELECT 1 FROM page_inputs i WHERE i.version_id=v.id
         AND CAST(i.page_version_id AS TEXT)=json_extract(j.value,'$.versionId')
     )
     WHEN 'source' THEN NOT EXISTS(
       SELECT 1 FROM page_inputs i WHERE i.version_id=v.id
         AND CAST(i.source_id AS TEXT)=json_extract(j.value,'$.sourceId')
         AND CAST(i.source_revision AS TEXT)=json_extract(j.value,'$.revision')
         AND CAST(i.source_snapshot_id AS TEXT)=json_extract(j.value,'$.snapshotId')
     )
     WHEN 'note' THEN NOT EXISTS(
       SELECT 1 FROM note_run_contexts c JOIN project_notes p ON p.note_id=c.note_id
       WHERE c.request_id=json_extract(j.value,'$.contextId')
         AND c.intent_key='study-evidence/'||c.request_id
         AND CAST(p.project_id AS TEXT)=json_extract(tr.request,'$.studyNotes.projectId')
         AND NOT EXISTS(SELECT 1 FROM note_deletions d WHERE d.note_id=c.note_id)
         AND NOT EXISTS(
           SELECT 1 FROM json_each(c.snapshot,'$.messages') m
           WHERE NOT EXISTS(
             SELECT 1 FROM page_inputs i WHERE i.version_id=v.id
               AND CAST(i.exact_message_version_id AS TEXT)=json_extract(m.value,'$.versionId')
           )
         )
     )
     ELSE 1
   END
 )
 AND (SELECT COUNT(*) FROM page_inputs i WHERE i.version_id=v.id)=(
   SELECT COUNT(*) FROM json_each(tr.request,'$.studyNotes.inputs') j
   WHERE json_extract(j.value,'$.kind')!='note'
 ) + (
   SELECT COUNT(DISTINCT json_extract(m.value,'$.versionId'))
   FROM json_each(tr.request,'$.studyNotes.inputs') j
   JOIN note_run_contexts c ON c.request_id=json_extract(j.value,'$.contextId')
   JOIN json_each(c.snapshot,'$.messages') m
   WHERE json_extract(j.value,'$.kind')='note'
 )
) OR EXISTS(
 SELECT 1 FROM "page_transform_requests" tr JOIN "note_run_contexts" c ON c.request_id=tr.context_request_id JOIN "page_versions" v ON v.id=NEW.result_version_id
 WHERE tr.id=NEW.id AND (NEW."note_id" IS NULL OR NEW."note_id"=tr."note_id") AND tr.cancelled=0 AND tr."note_id" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "note_deletions" d WHERE d."note_id"=tr."note_id")
 AND NOT EXISTS(SELECT 1 FROM workflow_retired_correlations r WHERE r.correlation_id IN (tr.id,tr.context_request_id))
 AND NOT EXISTS(SELECT 1 FROM workflow_instances e WHERE (e.status='cancelled' OR e.cancel_requested=1 OR e.terminate_requested=1) AND json_extract(e.input,'$.event.correlationId') IN (tr.id,tr.context_request_id))
 AND tr.context_request_id=c.request_id AND c."note_id"=tr."note_id"
 AND json_extract(c.snapshot,'$.requestId')=c.request_id AND json_extract(c.snapshot,'$.noteId')=CAST(c."note_id" AS TEXT)
 AND json_extract(tr.request,'$.contextRequestId')=tr.context_request_id
 AND json_extract(tr.request,'$.editTargetVersionId') IS CASE WHEN NEW.expected_version_id IS NULL THEN NULL ELSE CAST(NEW.expected_version_id AS TEXT) END
 AND (NEW.expected_version_id IS NULL OR EXISTS(SELECT 1 FROM json_each(c.snapshot,'$.inputs') j JOIN "page_versions" b ON CAST(json_extract(j.value,'$.input.versionId') AS INTEGER)=b.id
  WHERE json_extract(j.value,'$.input.kind')='page' AND b.id=NEW.expected_version_id
   AND json_extract(j.value,'$.scope.kind')='document' AND json_extract(j.value,'$.snapshotId')=CAST(b.content_snapshot_id AS TEXT)))
 AND NOT EXISTS(SELECT 1 FROM json_each(c.snapshot,'$.inputs') j WHERE
  (json_extract(j.value,'$.input.kind')='page' AND NOT EXISTS(SELECT 1 FROM "page_versions" b JOIN "note_context_pages" p ON p.version_id=b.id AND p.request_id=c.request_id
   WHERE b.id=CAST(json_extract(j.value,'$.input.versionId') AS INTEGER) AND CAST(b.content_snapshot_id AS TEXT)=json_extract(j.value,'$.snapshotId')))
  OR (json_extract(j.value,'$.input.kind')='source' AND NOT EXISTS(SELECT 1 FROM "note_context_sources" p WHERE p.request_id=c.request_id
   AND CAST(p.source_id AS TEXT)=json_extract(j.value,'$.input.sourceId') AND CAST(p.revision AS TEXT)=json_extract(j.value,'$.input.revision')
   AND CAST(p.snapshot_id AS TEXT)=json_extract(j.value,'$.input.snapshotId') AND CAST(p.snapshot_id AS TEXT)=json_extract(j.value,'$.snapshotId')))
  OR json_extract(j.value,'$.input.kind') IS NULL OR json_extract(j.value,'$.input.kind') NOT IN ('page','source'))
 AND (SELECT COUNT(*) FROM "page_inputs" i WHERE i.version_id=NEW.result_version_id)=
  (SELECT COUNT(*) FROM "note_context_pages" WHERE request_id=c.request_id)+(SELECT COUNT(*) FROM "note_context_sources" WHERE request_id=c.request_id)+json_array_length(c.snapshot,'$.messages')
 AND NOT EXISTS(SELECT version_id FROM "note_context_pages" WHERE request_id=c.request_id EXCEPT SELECT "page_version_id" FROM "page_inputs" WHERE version_id=NEW.result_version_id AND "page_version_id" IS NOT NULL)
 AND NOT EXISTS(SELECT "page_version_id" FROM "page_inputs" WHERE version_id=NEW.result_version_id AND "page_version_id" IS NOT NULL EXCEPT SELECT version_id FROM "note_context_pages" WHERE request_id=c.request_id)
 AND NOT EXISTS(SELECT source_id,revision,snapshot_id FROM "note_context_sources" WHERE request_id=c.request_id EXCEPT SELECT source_id,source_revision,source_snapshot_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND source_id IS NOT NULL)
 AND NOT EXISTS(SELECT source_id,source_revision,source_snapshot_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND source_id IS NOT NULL EXCEPT SELECT source_id,revision,snapshot_id FROM "note_context_sources" WHERE request_id=c.request_id)
 AND NOT EXISTS(SELECT CAST(json_extract(j.value,'$.versionId') AS INTEGER) FROM json_each(c.snapshot,'$.messages') j EXCEPT SELECT exact_message_version_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND exact_message_version_id IS NOT NULL)
 AND NOT EXISTS(SELECT exact_message_version_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND exact_message_version_id IS NOT NULL EXCEPT SELECT CAST(json_extract(j.value,'$.versionId') AS INTEGER) FROM json_each(c.snapshot,'$.messages') j)
 AND v.instruction=CASE WHEN tr.instruction!='' THEN tr.instruction ELSE (SELECT group_concat(value,', ') FROM json_each(tr.request,'$.operations')) END
 AND v.operation=CASE WHEN EXISTS(SELECT 1 FROM json_each(tr.request,'$.operations') WHERE value='translate') THEN 'translate' WHEN EXISTS(SELECT 1 FROM json_each(tr.request,'$.operations') WHERE value='summarize') THEN 'summarize' ELSE 'generate' END
 AND (NEW.expected_version_id IS NOT NULL OR (SELECT title FROM "pages" WHERE id=v."page_id")=json_extract(tr.request,'$.title')))))
BEGIN SELECT RAISE(ABORT,'authored generation result does not match its exact retained authority'); END;
--> statement-breakpoint
CREATE TRIGGER page_input_message BEFORE INSERT ON "page_inputs"
WHEN NEW.exact_message_version_id IS NOT NULL AND NOT (
 (NEW.message_version_id=NEW.exact_message_version_id AND EXISTS(SELECT 1 FROM message_versions WHERE id=NEW.message_version_id AND status='complete')) OR
 (NEW.message_version_id IS NULL AND EXISTS(SELECT 1 FROM "page_inputs" i JOIN "page_versions" old ON old.id=i.version_id JOIN "page_versions" child ON child.id=NEW.version_id AND child."page_id"=old."page_id" WHERE i.exact_message_version_id=NEW.exact_message_version_id AND old.status='published')))
BEGIN SELECT RAISE(ABORT,'message input requires exact complete or inherited message version'); END;
--> statement-breakpoint
CREATE TRIGGER page_input_publication BEFORE UPDATE OF status ON "page_versions"
WHEN NEW.status='published' AND EXISTS(SELECT 1 FROM "page_inputs" i JOIN "page_versions" target ON target.id=i."page_version_id" WHERE i.version_id=NEW.id AND (target.status!='published' OR target.id=NEW.id OR EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=target.id)))
BEGIN SELECT RAISE(ABORT,'authored publication requires retained published exact document inputs'); END;
--> statement-breakpoint
CREATE TRIGGER page_inputs_delete BEFORE DELETE ON "page_inputs" WHEN (EXISTS(SELECT 1 FROM "page_versions" WHERE id=OLD.version_id AND status='published')) AND NOT EXISTS(SELECT 1 FROM "page_retirements" WHERE version_id=OLD.version_id) BEGIN SELECT RAISE(ABORT,'published document evidence is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_inputs_insert BEFORE INSERT ON "page_inputs" WHEN EXISTS(SELECT 1 FROM "page_versions" WHERE id=NEW.version_id AND status='published') BEGIN SELECT RAISE(ABORT,'published document evidence is immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `page_inputs_owner` ON `page_inputs` (`id`,`version_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `page_inputs_request_position` ON `page_inputs` (`request_id`,`position`);
--> statement-breakpoint
CREATE TRIGGER page_inputs_update BEFORE UPDATE ON "page_inputs" WHEN (EXISTS(SELECT 1 FROM "page_versions" WHERE id=NEW.version_id AND status='published') OR EXISTS(SELECT 1 FROM "page_versions" WHERE id=OLD.version_id AND status='published')) AND NOT (OLD.message_version_id IS NOT NULL AND NEW.message_version_id IS NULL AND NEW.id IS OLD.id AND NEW.version_id IS OLD.version_id AND NEW.request_id IS OLD.request_id AND NEW.position IS OLD.position AND NEW."page_version_id" IS OLD."page_version_id" AND NEW.source_id IS OLD.source_id AND NEW.source_revision IS OLD.source_revision AND NEW.source_snapshot_id IS OLD.source_snapshot_id AND NEW.exact_message_version_id IS OLD.exact_message_version_id) BEGIN SELECT RAISE(ABORT,'published document evidence is immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `page_inputs_version_position` ON `page_inputs` (`version_id`,`position`);
--> statement-breakpoint
CREATE TRIGGER page_parents_delete BEFORE DELETE ON "page_version_parents"
WHEN EXISTS (SELECT 1 FROM "page_versions" WHERE id=OLD.version_id AND status='published')
BEGIN SELECT RAISE(ABORT, 'published document ancestry is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_parents_insert BEFORE INSERT ON "page_version_parents"
WHEN NOT EXISTS (SELECT 1 FROM "page_versions" child JOIN "page_versions" parent
 ON parent.id=NEW.parent_version_id WHERE child.id=NEW.version_id AND child.status='draft'
 AND parent.status='published' AND child."page_id"=NEW."page_id" AND parent."page_id"=NEW."page_id"
 AND parent.number<child.number)
BEGIN SELECT RAISE(ABORT, 'document ancestry requires an earlier published version of the same document'); END;
--> statement-breakpoint
CREATE TRIGGER page_parents_update BEFORE UPDATE ON "page_version_parents"
BEGIN SELECT RAISE(ABORT, 'document ancestry cannot be rewritten'); END;
--> statement-breakpoint
CREATE TRIGGER page_proposal_exact_owner BEFORE INSERT ON "page_proposals"
WHEN NOT (EXISTS(SELECT 1 FROM "page_generation_requests" r JOIN "page_versions" b ON b.id=NEW.base_version_id JOIN "page_versions" p ON p.id=NEW.proposed_version_id
 WHERE r.id=NEW.request_id AND r."page_id"=b."page_id" AND r.expected_version_id=b.id AND b.status='published'
 AND p."page_id"=b."page_id" AND p.status='draft' AND p.creator='agent' AND p.operation IN ('generate','summarize','translate')
 AND (r.result_version_id IS NULL OR r.result_version_id=p.id)
 AND NOT EXISTS(SELECT 1 FROM "page_retirements" x WHERE x.version_id IN (b.id,p.id))))
BEGIN SELECT RAISE(ABORT,'proposal requires its exact authored request and target'); END;
--> statement-breakpoint
CREATE TRIGGER page_proposal_receipt_exact_owner BEFORE INSERT ON "page_proposal_receipts"
WHEN NOT (EXISTS(SELECT 1 FROM "page_proposals" p JOIN "page_versions" base ON base.id=p.base_version_id JOIN "page_versions" proposed ON proposed.id=p.proposed_version_id JOIN "page_versions" current ON current.id=NEW.current_version_id
 WHERE p.request_id=NEW.request_id AND current."page_id"=base."page_id" AND current.status='published'
 AND NOT EXISTS(SELECT 1 FROM "page_retirements" x WHERE x.version_id IN (base.id,proposed.id,current.id))
 AND NOT EXISTS(SELECT 1 FROM "page_transform_requests" t WHERE t.id=p.request_id AND (t.cancelled=1 OR t."note_id" IS NULL OR EXISTS(SELECT 1 FROM "note_deletions" d WHERE d."note_id"=t."note_id")))
 AND NOT EXISTS(SELECT 1 FROM "page_proposal_receipts" old WHERE old.request_id=NEW.request_id AND old.operation=NEW.operation AND old.result_version_id IS NOT NULL)
 AND ((NEW.outcome='conflict' AND NOT EXISTS(SELECT 1 FROM "page_versions" newer WHERE newer."page_id"=current."page_id" AND newer.status='published' AND newer.number>current.number))
 OR EXISTS(SELECT 1 FROM "page_versions" result WHERE result.id=NEW.result_version_id AND result.status='published'
 AND NOT EXISTS(SELECT 1 FROM "page_retirements" x WHERE x.version_id=result.id)
 AND NOT EXISTS(SELECT position,"page_version_id",source_id,source_revision,source_snapshot_id,exact_message_version_id FROM "page_inputs" WHERE version_id=proposed.id EXCEPT SELECT position,"page_version_id",source_id,source_revision,source_snapshot_id,exact_message_version_id FROM "page_inputs" WHERE version_id=result.id) AND NOT EXISTS(SELECT position,"page_version_id",source_id,source_revision,source_snapshot_id,exact_message_version_id FROM "page_inputs" WHERE version_id=result.id EXCEPT SELECT position,"page_version_id",source_id,source_revision,source_snapshot_id,exact_message_version_id FROM "page_inputs" WHERE version_id=proposed.id) AND NOT EXISTS(SELECT c.marker,c.quote,i.position,i."page_version_id",i.source_id,i.source_revision,i.source_snapshot_id,i.exact_message_version_id FROM "page_citations" c JOIN "page_inputs" i ON i.id=c.input_id WHERE c.version_id=proposed.id EXCEPT SELECT c.marker,c.quote,i.position,i."page_version_id",i.source_id,i.source_revision,i.source_snapshot_id,i.exact_message_version_id FROM "page_citations" c JOIN "page_inputs" i ON i.id=c.input_id WHERE c.version_id=result.id) AND NOT EXISTS(SELECT c.marker,c.quote,i.position,i."page_version_id",i.source_id,i.source_revision,i.source_snapshot_id,i.exact_message_version_id FROM "page_citations" c JOIN "page_inputs" i ON i.id=c.input_id WHERE c.version_id=result.id EXCEPT SELECT c.marker,c.quote,i.position,i."page_version_id",i.source_id,i.source_revision,i.source_snapshot_id,i.exact_message_version_id FROM "page_citations" c JOIN "page_inputs" i ON i.id=c.input_id WHERE c.version_id=proposed.id) AND NOT EXISTS(SELECT 1 FROM "page_citations" ca JOIN "page_citations" cb ON cb.version_id=result.id AND cb.marker=ca.marker WHERE ca.version_id=proposed.id AND (NOT (ca.anchor IS cb.anchor OR (ca.anchor IS NOT NULL AND cb.anchor IS NOT NULL AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree(ca.anchor) EXCEPT SELECT fullkey,type,atom FROM json_tree(cb.anchor)) AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree(cb.anchor) EXCEPT SELECT fullkey,type,atom FROM json_tree(ca.anchor)))) OR NOT (ca.target IS cb.target OR (ca.target IS NOT NULL AND cb.target IS NOT NULL AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree(ca.target) EXCEPT SELECT fullkey,type,atom FROM json_tree(cb.target)) AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree(cb.target) EXCEPT SELECT fullkey,type,atom FROM json_tree(ca.target))))))
 AND ((NEW.outcome='applied' AND result."page_id"=base."page_id" AND current.id=base.id AND result.creator='user' AND result.operation='edit'
 AND result.instruction IS proposed.instruction AND result.language IS proposed.language
 AND EXISTS(SELECT 1 FROM "page_version_parents" parent WHERE parent.version_id=result.id AND parent.parent_version_id=base.id)
 AND NOT EXISTS(SELECT 1 FROM "page_version_parents" parent WHERE parent.version_id=result.id AND parent.parent_version_id!=base.id)
 AND NOT EXISTS(SELECT 1 FROM "page_versions" middle WHERE middle."page_id"=base."page_id" AND middle.status='published' AND middle.number>base.number AND middle.number<result.number)
 AND ((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id) IS (SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id) OR ((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id) IS NOT NULL AND (SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id) IS NOT NULL AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id)) EXCEPT SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id))) AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id)) EXCEPT SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id)))))
 AND (SELECT COUNT(*) FROM blocks WHERE document_id=proposed.content_snapshot_id)=(SELECT COUNT(*) FROM blocks WHERE document_id=result.content_snapshot_id)
 AND NOT EXISTS(SELECT 1 FROM blocks ob WHERE ob.document_id=proposed.content_snapshot_id AND NOT EXISTS(SELECT 1 FROM blocks nb WHERE nb.document_id=result.content_snapshot_id
 AND nb.ordinal=ob.ordinal AND nb.kind=ob.kind AND nb.text=ob.text AND nb.editing_id=ob.editing_id
 AND (ob.content IS nb.content OR (ob.content IS NOT NULL AND nb.content IS NOT NULL AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree(ob.content) EXCEPT SELECT fullkey,type,atom FROM json_tree(nb.content)) AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree(nb.content) EXCEPT SELECT fullkey,type,atom FROM json_tree(ob.content)))) AND (ob.anchor IS nb.anchor OR (ob.anchor IS NOT NULL AND nb.anchor IS NOT NULL AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree(ob.anchor) EXCEPT SELECT fullkey,type,atom FROM json_tree(nb.anchor)) AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree(nb.anchor) EXCEPT SELECT fullkey,type,atom FROM json_tree(ob.anchor)))))))
 OR (NEW.outcome='kept' AND result."page_id"!=base."page_id" AND result.number=1 AND result.creator='agent'
 AND result.operation=CASE WHEN proposed.operation='translate' THEN 'translate' ELSE 'generate' END
 AND result.instruction=coalesce(proposed.instruction,'Retained proposal') AND result.language IS proposed.language
 AND NOT EXISTS(SELECT 1 FROM "page_version_parents" parent WHERE parent.version_id=result.id)
 AND NOT EXISTS(SELECT 1 FROM "page_versions" newer WHERE newer."page_id"=current."page_id" AND newer.status='published' AND newer.number>current.number)
 AND NOT EXISTS(SELECT 1 FROM blocks old JOIN blocks fresh ON fresh.editing_id=old.editing_id WHERE old.document_id=proposed.content_snapshot_id AND fresh.document_id=result.content_snapshot_id)
 AND ((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id) IS (SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id) OR ((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id) IS NOT NULL AND (SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id) IS NOT NULL AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id)) EXCEPT SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id))) AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id)) EXCEPT SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id)))))
 AND (SELECT COUNT(*) FROM blocks WHERE document_id=proposed.content_snapshot_id)=(SELECT COUNT(*) FROM blocks WHERE document_id=result.content_snapshot_id)
 AND NOT EXISTS(SELECT 1 FROM blocks ob WHERE ob.document_id=proposed.content_snapshot_id AND NOT EXISTS(SELECT 1 FROM blocks nb WHERE nb.document_id=result.content_snapshot_id
 AND nb.ordinal=ob.ordinal AND nb.kind=ob.kind AND nb.text=ob.text AND nb.editing_id!=ob.editing_id
 AND (ob.content IS nb.content OR (ob.content IS NOT NULL AND nb.content IS NOT NULL AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree(ob.content) EXCEPT SELECT fullkey,type,atom FROM json_tree(nb.content)) AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree(nb.content) EXCEPT SELECT fullkey,type,atom FROM json_tree(ob.content)))) AND (ob.anchor IS nb.anchor OR (ob.anchor IS NOT NULL AND nb.anchor IS NOT NULL AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree(ob.anchor) EXCEPT SELECT fullkey,type,atom FROM json_tree(nb.anchor)) AND NOT EXISTS(SELECT fullkey,type,atom FROM json_tree(nb.anchor) EXCEPT SELECT fullkey,type,atom FROM json_tree(ob.anchor))))))))))))
BEGIN SELECT RAISE(ABORT,'proposal receipt requires its exact retained result and target'); END;
--> statement-breakpoint
CREATE TRIGGER page_proposal_receipts_immutable_update BEFORE UPDATE ON "page_proposal_receipts" BEGIN SELECT RAISE(ABORT,'document evidence is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_proposal_receipts_retained_delete BEFORE DELETE ON "page_proposal_receipts"
WHEN 1
BEGIN SELECT RAISE(ABORT,'authored proposal receipts are retained'); END;
--> statement-breakpoint
CREATE TRIGGER page_proposals_immutable_update BEFORE UPDATE ON "page_proposals" BEGIN SELECT RAISE(ABORT,'document evidence is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_proposals_retained_delete BEFORE DELETE ON "page_proposals"
WHEN 1
BEGIN SELECT RAISE(ABORT,'authored generation identities are retained'); END;
--> statement-breakpoint
CREATE TRIGGER page_publication_locations BEFORE UPDATE OF status ON "page_versions"
WHEN NEW.status='published' AND OLD.status!='published' AND EXISTS(SELECT 1 FROM blocks b WHERE b.document_id=NEW.content_snapshot_id AND NOT (CASE WHEN json_valid(b.anchor) THEN coalesce(
    json_type(b.anchor) = 'object' AND CASE json_extract(b.anchor, '$.type')
    WHEN 'authored' THEN 1
    WHEN 'time' THEN json_type(b.anchor, '$.startMs') = 'integer' AND json_extract(b.anchor, '$.startMs') >= 0
      AND json_type(b.anchor, '$.endMs') = 'integer' AND json_extract(b.anchor, '$.endMs') >= json_extract(b.anchor, '$.startMs')
    WHEN 'page' THEN json_type(b.anchor, '$.page') = 'integer' AND json_extract(b.anchor, '$.page') >= 1
    WHEN 'paragraph' THEN json_type(b.anchor, '$.index') = 'integer' AND json_extract(b.anchor, '$.index') >= 0
    WHEN 'slide' THEN json_type(b.anchor, '$.index') = 'integer' AND json_extract(b.anchor, '$.index') >= 0
    WHEN 'url' THEN json_type(b.anchor, '$.url') = 'text' AND length(trim(json_extract(b.anchor, '$.url'))) > 0
      AND json_type(b.anchor, '$.fragment') IN ('null', 'text')
    WHEN 'text' THEN json_type(b.anchor, '$.lineStart') = 'integer' AND json_extract(b.anchor, '$.lineStart') >= 0
      AND json_type(b.anchor, '$.lineEnd') = 'integer' AND json_extract(b.anchor, '$.lineEnd') >= json_extract(b.anchor, '$.lineStart')
      AND json_type(b.anchor, '$.start') = 'integer' AND json_extract(b.anchor, '$.start') >= 0
      AND json_type(b.anchor, '$.end') = 'integer' AND json_extract(b.anchor, '$.end') >= json_extract(b.anchor, '$.start')
    ELSE 0 END, 0) ELSE 0 END))
BEGIN SELECT RAISE(ABORT,'document publication requires canonical block locations'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_blocks_delete BEFORE DELETE ON blocks
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.content_snapshot_id=OLD.document_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_blocks_insert BEFORE INSERT ON blocks
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.content_snapshot_id=NEW.document_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_blocks_update BEFORE UPDATE ON blocks
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.content_snapshot_id=OLD.document_id OR v.content_snapshot_id=NEW.document_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_content_snapshots_delete BEFORE DELETE ON content_snapshots
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.content_snapshot_id=OLD.id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_content_snapshots_insert BEFORE INSERT ON content_snapshots
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.content_snapshot_id=NEW.id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_content_snapshots_update BEFORE UPDATE ON content_snapshots
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.content_snapshot_id=OLD.id OR v.content_snapshot_id=NEW.id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_document_assets_delete BEFORE DELETE ON document_assets
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.content_snapshot_id=OLD.document_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_document_assets_insert BEFORE INSERT ON document_assets
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.content_snapshot_id=NEW.document_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_document_assets_update BEFORE UPDATE ON document_assets
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.content_snapshot_id=OLD.document_id OR v.content_snapshot_id=NEW.document_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_page_citations_delete BEFORE DELETE ON "page_citations"
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.id=OLD.version_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_page_citations_insert BEFORE INSERT ON "page_citations"
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.id=NEW.version_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_page_citations_update BEFORE UPDATE ON "page_citations"
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.id=OLD.version_id OR v.id=NEW.version_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_page_inputs_delete BEFORE DELETE ON "page_inputs"
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.id=OLD.version_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_page_inputs_insert BEFORE INSERT ON "page_inputs"
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.id=NEW.version_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_page_inputs_update BEFORE UPDATE ON "page_inputs"
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.id=OLD.version_id OR v.id=NEW.version_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id)) AND NOT(OLD.message_version_id IS NOT NULL AND NEW.message_version_id IS NULL AND NEW.id IS OLD.id AND NEW.version_id IS OLD.version_id AND NEW.request_id IS OLD.request_id AND NEW.position IS OLD.position AND NEW."page_version_id" IS OLD."page_version_id" AND NEW.source_id IS OLD.source_id AND NEW.source_revision IS OLD.source_revision AND NEW.source_snapshot_id IS OLD.source_snapshot_id AND NEW.exact_message_version_id IS OLD.exact_message_version_id)
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_page_version_parents_delete BEFORE DELETE ON "page_version_parents"
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.id=OLD.version_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_page_version_parents_insert BEFORE INSERT ON "page_version_parents"
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.id=NEW.version_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_page_version_parents_update BEFORE UPDATE ON "page_version_parents"
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.id=OLD.version_id OR v.id=NEW.version_id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_page_versions_delete BEFORE DELETE ON "page_versions"
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.id=OLD.id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retained_page_versions_update BEFORE UPDATE ON "page_versions"
WHEN EXISTS(SELECT 1 FROM "page_versions" v WHERE (v.id=OLD.id OR v.id=NEW.id) AND (EXISTS(SELECT 1 FROM "page_edit_receipts" r WHERE r.submitted_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_proposals" p WHERE p.proposed_version_id=v.id) OR EXISTS(SELECT 1 FROM "page_generation_requests" g WHERE g.result_version_id=v.id))
AND NOT EXISTS(SELECT 1 FROM "page_retirements" retired WHERE retired.version_id=v.id))
BEGIN SELECT RAISE(ABORT,'retained authored alternatives are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_retirement_dependencies BEFORE INSERT ON "page_retirements"
WHEN EXISTS(SELECT 1 FROM "page_inputs" i JOIN "page_versions" v ON v.id=i.version_id JOIN "page_versions" target ON target.id=NEW.version_id WHERE i."page_version_id"=NEW.version_id AND v."page_id"!=target."page_id" AND NOT EXISTS(SELECT 1 FROM "page_retirements" r WHERE r.version_id=v.id))
 OR EXISTS(SELECT 1 FROM "page_inputs" WHERE "page_version_id"=NEW.version_id AND request_id IS NOT NULL)
 OR EXISTS(SELECT 1 FROM "note_context_pages" WHERE version_id=NEW.version_id)
 OR EXISTS(SELECT 1 FROM material_evidence_inputs WHERE "page_version_id"=NEW.version_id)
 OR EXISTS(SELECT 1 FROM learning_practice_inputs WHERE "page_version_id"=NEW.version_id)
 OR EXISTS(
  SELECT 1 FROM page_transform_requests r
  JOIN json_each(r.request, '$.studyNotes.inputs') j
  WHERE r.cancelled=0 AND r.result_version_id IS NULL
    AND json_extract(j.value, '$.kind')='page'
    AND json_extract(j.value, '$.versionId')=CAST(NEW.version_id AS TEXT)
 )
BEGIN SELECT RAISE(ABORT,'exact authored inputs protect referenced bodies'); END;
--> statement-breakpoint
CREATE TRIGGER page_retirements_delete BEFORE DELETE ON "page_retirements" BEGIN SELECT RAISE(ABORT,'document retirement is permanent'); END;
--> statement-breakpoint
CREATE TRIGGER page_retirements_update BEFORE UPDATE ON "page_retirements" BEGIN SELECT RAISE(ABORT,'document retirement is permanent'); END;
--> statement-breakpoint
CREATE TRIGGER page_source_input BEFORE INSERT ON "page_inputs"
WHEN NEW.source_snapshot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM content_snapshots WHERE id=NEW.source_snapshot_id AND source_id=NEW.source_id)
BEGIN SELECT RAISE(ABORT,'source snapshot must belong to exact source'); END;
--> statement-breakpoint
CREATE TRIGGER page_transform_intent_immutable BEFORE UPDATE ON page_transform_requests
WHEN (NEW.id IS NOT OLD.id OR NEW.context_request_id IS NOT OLD.context_request_id OR NEW.request IS NOT OLD.request OR NEW.intent_hash IS NOT OLD.intent_hash OR NEW.instruction IS NOT OLD.instruction OR NEW.created_at IS NOT OLD.created_at OR (NEW."note_id" IS NOT OLD."note_id" AND NEW."note_id" IS NOT NULL) OR (OLD.cancelled=1 AND NEW.cancelled!=1) OR (OLD.result_version_id IS NOT NULL AND (NEW.result_version_id IS NOT OLD.result_version_id OR NEW.report IS NOT OLD.report OR NEW.result_hash IS NOT OLD.result_hash OR NEW.event_id IS NOT OLD.event_id))) AND NOT (
 EXISTS(SELECT 1 FROM page_versions v JOIN page_deletions d ON d.page_id=v.page_id
   WHERE v.id=OLD.result_version_id)
 AND NEW.id IS OLD.id AND NEW.context_request_id IS OLD.context_request_id
 AND NEW.intent_hash IS OLD.intent_hash AND NEW.created_at IS OLD.created_at
 AND (NEW.note_id IS OLD.note_id OR NEW.note_id IS NULL)
 AND NEW.cancelled IS OLD.cancelled AND NEW.error_kind IS OLD.error_kind
 AND NEW.result_version_id IS OLD.result_version_id AND NEW.result_hash IS OLD.result_hash
 AND NEW.event_id IS OLD.event_id AND NEW.instruction='' AND NEW.report IS NULL
 AND NEW.request IS (CASE WHEN json_type(OLD.request,'$.merge')='object'
      THEN json_set(OLD.request,'$.title','-','$.merge.title','-','$.merge.instruction','')
      WHEN json_type(OLD.request,'$.studyNotes')='object'
      THEN json_set(OLD.request,'$.title','-','$.studyNotes.title','-','$.studyNotes.instruction','')
      ELSE json_set(OLD.request,'$.title','-') END)
) BEGIN SELECT RAISE(ABORT,'document transform intent and publication are immutable'); END;
--> statement-breakpoint
CREATE INDEX `page_transform_notes_idx` ON `page_transform_requests` (`note_id`,`id`);
--> statement-breakpoint
CREATE TRIGGER page_transform_publication_owner BEFORE UPDATE OF result_version_id ON "page_transform_requests" WHEN NEW.result_version_id IS NOT NULL AND (NEW.report IS NULL OR NEW.result_hash IS NULL OR NOT EXISTS(SELECT 1 FROM "page_generation_requests" p WHERE p.id=NEW.id AND p.result_version_id=NEW.result_version_id)) BEGIN SELECT RAISE(ABORT,'document transform requires its exact authored publication receipt'); END;
--> statement-breakpoint
CREATE TRIGGER page_transform_result_hash BEFORE UPDATE OF result_version_id ON "page_transform_requests"
WHEN OLD.result_version_id IS NULL AND NEW.result_version_id IS NOT NULL AND (NEW.result_hash IS NULL OR length(NEW.result_hash)!=64 OR NEW.result_hash GLOB '*[^0-9a-f]*' OR NEW.cancelled=1 OR (NEW."note_id" IS NULL AND json_type(NEW.request,'$.merge') IS NOT 'object' AND json_type(NEW.request,'$.studyNotes') IS NOT 'object') OR EXISTS(SELECT 1 FROM "note_deletions" WHERE "note_id"=NEW."note_id"))
BEGIN SELECT RAISE(ABORT,'authored transform cannot complete outside its retained authority'); END;
--> statement-breakpoint
CREATE INDEX `page_version_parents_parent_idx` ON `page_version_parents` (`parent_version_id`,`version_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `page_versions_content_unique` ON `page_versions` (`content_snapshot_id`);
--> statement-breakpoint
CREATE TRIGGER page_versions_draft_identity BEFORE UPDATE ON "page_versions"
WHEN NEW.id!=OLD.id OR NEW."page_id"!=OLD."page_id" OR NEW.number!=OLD.number
 OR NEW.content_snapshot_id!=OLD.content_snapshot_id OR NEW.created_at!=OLD.created_at
BEGIN SELECT RAISE(ABORT, 'document version identity is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_versions_draft_insert BEFORE INSERT ON "page_versions"
WHEN NEW.status != 'draft' BEGIN SELECT RAISE(ABORT, 'document versions must begin as drafts'); END;
--> statement-breakpoint
CREATE INDEX `page_versions_heads_idx` ON `page_versions` (`page_id`,`status`,"number" desc);
--> statement-breakpoint
CREATE UNIQUE INDEX `page_versions_number_unique` ON `page_versions` (`page_id`,`number`);
--> statement-breakpoint
CREATE UNIQUE INDEX `page_versions_owner_unique` ON `page_versions` (`id`,`page_id`);
--> statement-breakpoint
CREATE TRIGGER page_versions_publish BEFORE UPDATE OF status ON "page_versions"
WHEN NEW.status='published' AND (
 NOT EXISTS (SELECT 1 FROM blocks WHERE document_id=NEW.content_snapshot_id)
 OR NOT EXISTS (SELECT 1 FROM content_snapshots WHERE id=NEW.content_snapshot_id AND source_id IS NULL)
 OR EXISTS (SELECT 1 FROM "page_version_parents" p JOIN "page_versions" v ON v.id=p.parent_version_id
  WHERE p.version_id=NEW.id AND (v.status!='published' OR v.number>=NEW.number OR v."page_id"!=NEW."page_id"))
) BEGIN SELECT RAISE(ABORT, 'document publication requires complete owned content and published ancestry'); END;
--> statement-breakpoint
CREATE TRIGGER page_versions_sealed_delete BEFORE DELETE ON "page_versions"
WHEN OLD.status='published' BEGIN SELECT RAISE(ABORT, 'published document versions are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_versions_sealed_update BEFORE UPDATE ON page_versions
WHEN OLD.status='published' AND NOT (
 EXISTS(SELECT 1 FROM page_deletions d WHERE d.page_id=OLD.page_id)
 AND EXISTS(SELECT 1 FROM page_retirements r WHERE r.version_id=OLD.id)
 AND NEW.id IS OLD.id AND NEW.page_id IS OLD.page_id AND NEW.number IS OLD.number
 AND NEW.status IS OLD.status AND NEW.operation IS OLD.operation AND NEW.creator IS OLD.creator
 AND NEW.content_snapshot_id IS OLD.content_snapshot_id AND NEW.created_at IS OLD.created_at
 AND NEW.published_at IS OLD.published_at AND NEW.instruction IS NULL AND NEW.language IS NULL
) BEGIN SELECT RAISE(ABORT,'published document versions are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER page_versions_snapshot_owner BEFORE INSERT ON "page_versions"
WHEN NOT EXISTS (SELECT 1 FROM content_snapshots c WHERE c.id=NEW.content_snapshot_id AND c.source_id IS NULL)
BEGIN SELECT RAISE(ABORT, 'authored document snapshot ownership is invalid'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `pages_create_key_unique` ON `pages` (`create_key`);
--> statement-breakpoint
CREATE TRIGGER practice_note_capture_retained BEFORE DELETE ON note_run_contexts
WHEN EXISTS(
  SELECT 1 FROM material_evidence_inputs i
  LEFT JOIN material_generation_requests r ON r.id=i.request_id
  WHERE i.note_context_id=OLD.request_id AND (i.version_id IS NOT NULL OR r.cancelled=0)
) OR EXISTS(
  SELECT 1 FROM learning_practice_inputs i
  JOIN learning_practice_slots p ON p.id=i.slot_id
  JOIN learning_practice_controls c ON c.project_id=p.project_id AND c.epoch=p.epoch
  WHERE i.note_context_id=OLD.request_id AND p.status IN ('pending','ready') AND c.enabled=1
) OR EXISTS(
  SELECT 1 FROM page_transform_requests r
  JOIN json_each(r.request, '$.studyNotes.inputs') j
  WHERE r.cancelled=0 AND r.result_version_id IS NULL
    AND json_extract(j.value, '$.kind')='note'
    AND json_extract(j.value, '$.contextId')=OLD.request_id
)
BEGIN SELECT RAISE(ABORT,'practice evidence pins the exact note context'); END;
--> statement-breakpoint
CREATE TRIGGER practice_note_version_retained BEFORE DELETE ON message_versions
WHEN EXISTS(
  SELECT 1 FROM material_evidence_inputs i
  JOIN note_run_contexts c ON c.request_id=i.note_context_id
  JOIN json_each(c.snapshot, '$.messages') m
  LEFT JOIN material_generation_requests r ON r.id=i.request_id
  WHERE json_extract(m.value, '$.versionId')=CAST(OLD.id AS TEXT)
    AND (i.version_id IS NOT NULL OR r.cancelled=0)
) OR EXISTS(
  SELECT 1 FROM learning_practice_inputs i
  JOIN learning_practice_slots p ON p.id=i.slot_id
  JOIN learning_practice_controls a ON a.project_id=p.project_id AND a.epoch=p.epoch
  JOIN note_run_contexts c ON c.request_id=i.note_context_id
  JOIN json_each(c.snapshot, '$.messages') m
  WHERE json_extract(m.value, '$.versionId')=CAST(OLD.id AS TEXT)
    AND p.status IN ('pending','ready') AND a.enabled=1
) OR EXISTS(
  SELECT 1 FROM page_transform_requests r
  JOIN json_each(r.request, '$.studyNotes.inputs') j
  JOIN note_run_contexts c ON c.request_id=json_extract(j.value, '$.contextId')
  JOIN json_each(c.snapshot, '$.messages') m
  WHERE r.cancelled=0 AND r.result_version_id IS NULL
    AND json_extract(j.value, '$.kind')='note'
    AND json_extract(m.value, '$.versionId')=CAST(OLD.id AS TEXT)
)
BEGIN SELECT RAISE(ABORT,'practice evidence pins the exact note version'); END;
--> statement-breakpoint
CREATE INDEX `project_materials_material_idx` ON `project_materials` (`material_id`);
--> statement-breakpoint
CREATE INDEX `project_notes_note_idx` ON `project_notes` (`note_id`);
--> statement-breakpoint
CREATE INDEX `project_pages_page_idx` ON `project_pages` (`page_id`);
--> statement-breakpoint
CREATE INDEX `project_sources_source_idx` ON `project_sources` (`source_id`);
--> statement-breakpoint
CREATE TRIGGER recording_chunks_captured_delete BEFORE DELETE ON recording_chunks
WHEN EXISTS(SELECT 1 FROM recording_posts p JOIN "notes" sess ON sess.id=p."note_id" WHERE p.recording_id=OLD.recording_id)

BEGIN SELECT RAISE(ABORT,'captured recording PCM is retained'); END;
--> statement-breakpoint
CREATE TRIGGER recording_chunks_captured_insert BEFORE INSERT ON recording_chunks
WHEN EXISTS(SELECT 1 FROM recording_posts WHERE recording_id=NEW.recording_id) OR (SELECT COALESCE(SUM(length(pcm)),0) FROM recording_chunks WHERE recording_id=NEW.recording_id)+length(NEW.pcm)>115200000
BEGIN SELECT RAISE(ABORT,'recording is captured or exceeds its size limit'); END;
--> statement-breakpoint
CREATE TRIGGER recording_chunks_captured_update BEFORE UPDATE ON recording_chunks
WHEN EXISTS(SELECT 1 FROM recording_posts WHERE recording_id IN(OLD.recording_id,NEW.recording_id))
BEGIN SELECT RAISE(ABORT,'captured recording PCM is immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `recording_chunks_recording_id_ordinal_unique` ON `recording_chunks` (`recording_id`,`ordinal`);
--> statement-breakpoint
CREATE TRIGGER recording_posts_immutable BEFORE UPDATE ON recording_posts
WHEN (NEW.request_id IS NOT OLD.request_id OR NEW.recording_id IS NOT OLD.recording_id OR NEW."note_id" IS NOT OLD."note_id" OR NEW.name IS NOT OLD.name OR NEW.wav IS NOT OLD.wav OR NEW.duration_ms IS NOT OLD.duration_ms OR NEW.created_at IS NOT OLD.created_at OR (OLD.message_id IS NOT NULL AND (NEW.message_id IS NOT OLD.message_id OR NEW.source_id IS NOT OLD.source_id)))
BEGIN SELECT RAISE(ABORT,'recording snapshot and receipt are immutable'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX `recording_posts_recording_unique` ON `recording_posts` (`recording_id`);
--> statement-breakpoint
CREATE TRIGGER recording_posts_result_valid BEFORE UPDATE OF source_id,message_id ON recording_posts
WHEN NEW.message_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM source_recording_imports src JOIN "note_recording_posts" p ON p.request_id=src.request_id WHERE src.request_id=NEW.request_id AND src.source_id=NEW.source_id AND src.project_id IS NEW.project_id AND src."note_id"=NEW."note_id" AND p."note_id"=NEW."note_id" AND p.message_id=NEW.message_id)
BEGIN SELECT RAISE(ABORT,'recording receipt does not identify its output'); END;
--> statement-breakpoint
CREATE TRIGGER recording_posts_retain BEFORE DELETE ON recording_posts
WHEN EXISTS(SELECT 1 FROM "notes" s WHERE s.id=OLD."note_id")
BEGIN SELECT RAISE(ABORT,'recording intent is retained'); END;
--> statement-breakpoint
CREATE TRIGGER recording_posts_validate_insert BEFORE INSERT ON recording_posts
WHEN NEW.source_id IS NOT NULL OR NEW.message_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM recordings r JOIN "notes" s ON s.id=r."note_id" WHERE r.id=NEW.recording_id AND r."note_id"=NEW."note_id") OR NEW.duration_ms != CAST((length(NEW.wav)-44+16)/32 AS INTEGER)
BEGIN SELECT RAISE(ABORT,'invalid recording snapshot'); END;
--> statement-breakpoint
CREATE TRIGGER recordings_captured_update BEFORE UPDATE ON recordings
WHEN EXISTS(SELECT 1 FROM recording_posts WHERE recording_id IN(OLD.id,NEW.id))
BEGIN SELECT RAISE(ABORT,'captured recording identity is immutable'); END;
--> statement-breakpoint
CREATE INDEX `recordings_note_idx` ON `recordings` (`note_id`);
--> statement-breakpoint
CREATE TRIGGER retired_event_insert BEFORE INSERT ON workflow_events
WHEN EXISTS(SELECT 1 FROM workflow_retired_correlations WHERE correlation_id=NEW.correlation_id AND event_type=NEW.type)
BEGIN SELECT RAISE(ABORT, 'retired workflow cannot emit'); END;
--> statement-breakpoint
CREATE TRIGGER retired_event_payload BEFORE UPDATE ON workflow_events
WHEN OLD.payload='{}' AND EXISTS(SELECT 1 FROM workflow_retired_correlations WHERE correlation_id=OLD.correlation_id AND event_type=OLD.type)
 AND NEW.payload!='{}'
BEGIN SELECT RAISE(ABORT, 'retired event cannot restore content'); END;
--> statement-breakpoint
CREATE TRIGGER source_citation_retained BEFORE DELETE ON sources
WHEN EXISTS(SELECT 1 FROM citations c JOIN content_snapshots body ON body.id=c.document_id WHERE body.source_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'raw citations retain exact source bytes and extraction'); END;
--> statement-breakpoint
CREATE TRIGGER source_extraction_blocks_delete BEFORE DELETE ON blocks
WHEN EXISTS(SELECT 1 FROM source_extraction_revisions WHERE snapshot_id=OLD.document_id)
BEGIN SELECT RAISE(ABORT,'retained source extraction is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER source_extraction_blocks_insert BEFORE INSERT ON blocks
WHEN EXISTS(SELECT 1 FROM source_extraction_revisions WHERE snapshot_id=NEW.document_id)
BEGIN SELECT RAISE(ABORT,'retained source extraction is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER source_extraction_blocks_update BEFORE UPDATE ON blocks
WHEN EXISTS(SELECT 1 FROM source_extraction_revisions WHERE snapshot_id=OLD.document_id) OR EXISTS(SELECT 1 FROM source_extraction_revisions WHERE snapshot_id=NEW.document_id)
BEGIN SELECT RAISE(ABORT,'retained source extraction is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER source_extraction_citation_retained BEFORE DELETE ON source_extraction_revisions
WHEN EXISTS(SELECT 1 FROM citations c WHERE c.document_id=OLD.snapshot_id)
BEGIN SELECT RAISE(ABORT,'raw citations retain exact source extraction'); END;
--> statement-breakpoint
CREATE TRIGGER source_extraction_content_snapshots_delete BEFORE DELETE ON content_snapshots
WHEN EXISTS(SELECT 1 FROM source_extraction_revisions WHERE snapshot_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'retained source extraction is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER source_extraction_content_snapshots_update BEFORE UPDATE ON content_snapshots
WHEN EXISTS(SELECT 1 FROM source_extraction_revisions WHERE snapshot_id=OLD.id) OR EXISTS(SELECT 1 FROM source_extraction_revisions WHERE snapshot_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'retained source extraction is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER source_extraction_document_assets_delete BEFORE DELETE ON document_assets
WHEN EXISTS(SELECT 1 FROM source_extraction_revisions WHERE snapshot_id=OLD.document_id)
BEGIN SELECT RAISE(ABORT,'retained source extraction is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER source_extraction_document_assets_insert BEFORE INSERT ON document_assets
WHEN EXISTS(SELECT 1 FROM source_extraction_revisions WHERE snapshot_id=NEW.document_id)
BEGIN SELECT RAISE(ABORT,'retained source extraction is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER source_extraction_document_assets_update BEFORE UPDATE ON document_assets
WHEN EXISTS(SELECT 1 FROM source_extraction_revisions WHERE snapshot_id=OLD.document_id) OR EXISTS(SELECT 1 FROM source_extraction_revisions WHERE snapshot_id=NEW.document_id)
BEGIN SELECT RAISE(ABORT,'retained source extraction is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER source_extraction_identity_update BEFORE UPDATE ON source_extraction_revisions BEGIN SELECT RAISE(ABORT,'retained extraction identity is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER source_extraction_revision_owner BEFORE INSERT ON source_extraction_revisions
WHEN NOT EXISTS(SELECT 1 FROM content_snapshots WHERE id=NEW.snapshot_id AND source_id=NEW.source_id)
BEGIN SELECT RAISE(ABORT,'exact extraction must belong to its source'); END;
--> statement-breakpoint
CREATE TRIGGER source_extraction_revisions_insert AFTER INSERT ON source_processing
 WHEN NEW.document_id IS NOT NULL AND NEW.published_request_id=NEW.request_id AND EXISTS(SELECT 1 FROM source_snapshots WHERE source_id=NEW.source_id AND revision=NEW.revision)
 BEGIN INSERT OR IGNORE INTO source_extraction_revisions(source_id,revision,snapshot_id) VALUES(NEW.source_id,NEW.revision,NEW.document_id); END;
--> statement-breakpoint
CREATE TRIGGER source_extraction_revisions_update AFTER UPDATE ON source_processing
 WHEN NEW.document_id IS NOT NULL AND NEW.published_request_id=NEW.request_id AND EXISTS(SELECT 1 FROM source_snapshots WHERE source_id=NEW.source_id AND revision=NEW.revision)
 BEGIN INSERT OR IGNORE INTO source_extraction_revisions(source_id,revision,snapshot_id) VALUES(NEW.source_id,NEW.revision,NEW.document_id); END;
--> statement-breakpoint
CREATE TRIGGER source_recording_bytes_frozen BEFORE UPDATE ON source_blobs
WHEN EXISTS(SELECT 1 FROM source_recording_imports WHERE source_id IN(OLD.source_id,NEW.source_id))
BEGIN SELECT RAISE(ABORT,'imported recording bytes are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER source_recording_bytes_retained BEFORE DELETE ON source_blobs
WHEN (EXISTS(SELECT 1 FROM source_recording_imports r JOIN sources src ON src.id=r.source_id WHERE r.source_id=OLD.source_id))
BEGIN SELECT RAISE(ABORT,'imported recording bytes are retained'); END;
--> statement-breakpoint
CREATE TRIGGER source_recording_capture_frozen BEFORE UPDATE ON sources
WHEN (EXISTS(SELECT 1 FROM source_recording_imports WHERE source_id=OLD.id) AND (
 NEW.id IS NOT OLD.id OR NEW.origin IS NOT OLD.origin OR NEW.kind IS NOT OLD.kind OR NEW.mime IS NOT OLD.mime OR NEW.name IS NOT OLD.name OR NEW.size_bytes IS NOT OLD.size_bytes OR NEW.sha256 IS NOT OLD.sha256 OR NEW.uri IS NOT OLD.uri OR NEW.created_at IS NOT OLD.created_at))
BEGIN SELECT RAISE(ABORT,'imported recording metadata is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER source_recording_imports_immutable BEFORE UPDATE ON source_recording_imports
WHEN NEW.request_id IS NOT OLD.request_id OR NEW."note_id" IS NOT OLD."note_id" OR NEW.source_id IS NOT OLD.source_id OR NEW.input_hash IS NOT OLD.input_hash OR NEW.duration_ms IS NOT OLD.duration_ms
BEGIN SELECT RAISE(ABORT,'recording source receipt is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER source_recording_imports_retain BEFORE DELETE ON source_recording_imports
WHEN EXISTS(SELECT 1 FROM projects WHERE id=OLD.project_id)
BEGIN SELECT RAISE(ABORT,'recording source receipt is retained'); END;
--> statement-breakpoint
CREATE TRIGGER source_recording_imports_validate_insert BEFORE INSERT ON source_recording_imports
WHEN NOT EXISTS(SELECT 1 FROM sources src JOIN source_blobs b ON b.source_id=src.id JOIN "notes" s ON s.id=NEW."note_id" WHERE src.id=NEW.source_id AND src.project_id IS NEW.project_id AND src.origin='recording' AND src.kind='audio' AND src.mime='audio/wav' AND NEW.duration_ms=CAST((length(b.bytes)-44+16)/32 AS INTEGER))
BEGIN SELECT RAISE(ABORT,'invalid recording source receipt'); END;
--> statement-breakpoint
CREATE TRIGGER source_snapshots_published_delete BEFORE DELETE ON source_snapshots WHEN EXISTS(SELECT 1 FROM (SELECT source_id,revision,snapshot_id FROM "note_reply_sources" UNION ALL SELECT source_id,revision,snapshot_id FROM "note_context_sources" UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM "page_inputs" WHERE source_id IS NOT NULL UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE source_id IS NOT NULL UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM learning_practice_inputs WHERE source_id IS NOT NULL) p WHERE p.source_id=OLD.source_id AND p.revision=OLD.revision) BEGIN SELECT RAISE(ABORT,'exact input pins source revision'); END;
--> statement-breakpoint
CREATE TRIGGER source_snapshots_published_update BEFORE UPDATE ON source_snapshots WHEN EXISTS(SELECT 1 FROM source_extraction_revisions e WHERE e.source_id=OLD.source_id AND e.revision=OLD.revision) OR EXISTS(SELECT 1 FROM (SELECT source_id,revision,snapshot_id FROM "note_reply_sources" UNION ALL SELECT source_id,revision,snapshot_id FROM "note_context_sources" UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM "page_inputs" WHERE source_id IS NOT NULL UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE source_id IS NOT NULL UNION ALL SELECT source_id,source_revision,source_snapshot_id FROM learning_practice_inputs WHERE source_id IS NOT NULL) p WHERE p.source_id=OLD.source_id AND p.revision=OLD.revision) BEGIN SELECT RAISE(ABORT,'retained source revision is immutable'); END;
--> statement-breakpoint
CREATE INDEX `sources_project_idx` ON `sources` (`project_id`);
--> statement-breakpoint
CREATE INDEX `sources_sha256_idx` ON `sources` (`sha256`);
--> statement-breakpoint
CREATE INDEX `workflow_agent_runs_instance_idx` ON `workflow_agent_runs` (`instance_id`,`updated_at`);
--> statement-breakpoint
CREATE INDEX `workflow_events_order_idx` ON `workflow_events` (`created_at`,`event_id`);
--> statement-breakpoint
CREATE INDEX `workflow_events_type_order_idx` ON `workflow_events` (`type`,`created_at`,`event_id`);
--> statement-breakpoint
CREATE INDEX `workflow_instances_admission_idx` ON `workflow_instances` (`created_at`);
--> statement-breakpoint
CREATE INDEX `workflow_instances_correlation_idx` ON `workflow_instances` (json_extract("input", '$.event.correlationId'),`created_at`);
--> statement-breakpoint
CREATE INDEX `workflow_instances_due_idx` ON `workflow_instances` (`status`,`wake_at`);
--> statement-breakpoint
CREATE INDEX `workflow_instances_finished_idx` ON `workflow_instances` (`updated_at`,`id`);
--> statement-breakpoint
CREATE INDEX `workflow_instances_parent_idx` ON `workflow_instances` (`parent_id`);
--> statement-breakpoint
CREATE INDEX `workflow_instances_schedule_idx` ON `workflow_instances` (`schedule_id`);
--> statement-breakpoint
CREATE INDEX `workflow_journal_order_idx` ON `workflow_journal` (`instance_id`,`position`);
--> statement-breakpoint
CREATE UNIQUE INDEX `workflow_receipts_execution_idx` ON `workflow_receipts` (`execution_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `workflow_receipts_identity_idx` ON `workflow_receipts` (`event_id`,`subscription`,`workflow_version`,`input_version`);
--> statement-breakpoint
CREATE TRIGGER workflow_retired_correlations_delete_retained BEFORE DELETE ON workflow_retired_correlations
BEGIN SELECT RAISE(ABORT, 'retirement identities are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER workflow_retired_correlations_update_retained BEFORE UPDATE ON workflow_retired_correlations
BEGIN SELECT RAISE(ABORT, 'retirement identities are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER workflow_retired_executions_delete_retained BEFORE DELETE ON workflow_retired_executions
BEGIN SELECT RAISE(ABORT, 'retirement identities are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER workflow_retired_executions_update_retained BEFORE UPDATE ON workflow_retired_executions
BEGIN SELECT RAISE(ABORT, 'retirement identities are immutable'); END;
--> statement-breakpoint
CREATE INDEX `workflow_schedules_due_idx` ON `workflow_schedules` (`paused`,`wake_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `workflow_signals_dedupe_idx` ON `workflow_signals` (`name`,`dedupe_id`);
--> statement-breakpoint
CREATE INDEX `workflow_signals_lookup_idx` ON `workflow_signals` (`name`,`key`,`id`);
