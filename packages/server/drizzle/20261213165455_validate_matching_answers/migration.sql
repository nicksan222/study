DROP TRIGGER IF EXISTS learning_practice_answer_immutable;
--> statement-breakpoint
DROP TRIGGER IF EXISTS learning_practice_slot_answer;
--> statement-breakpoint
DROP TRIGGER IF EXISTS material_attempt_complete_answers;
--> statement-breakpoint
DROP TRIGGER IF EXISTS material_matching_answer_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS material_matching_answer_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS material_ordering_response_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS material_ordering_response_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS material_quiz_responses_completed_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS material_quiz_responses_completed_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS material_quiz_responses_completed_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS material_selection_single_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS material_selection_single_update;
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_material_quiz_responses` (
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
	CONSTRAINT "material_quiz_responses_values" CHECK(question_kind IN ('single_choice','multiple_choice','true_false','open','fill_blank','matching','ordering') AND (score IS NULL OR score BETWEEN 0 AND 1) AND ((question_kind IN ('open','fill_blank','ordering') AND answer IS NOT NULL AND length(trim(answer)) > 0) OR (question_kind = 'matching' AND answer IS NOT NULL AND CASE WHEN json_valid(answer) THEN json_array_length(answer) ELSE 0 END BETWEEN 2 AND 8) OR (question_kind IN ('single_choice','multiple_choice','true_false') AND answer IS NULL)))
);
--> statement-breakpoint
INSERT INTO `__new_material_quiz_responses`(`attempt_id`, `version_id`, `question_id`, `question_kind`, `answer`, `score`, `feedback`) SELECT `attempt_id`, `version_id`, `question_id`, `question_kind`, `answer`, `score`, `feedback` FROM `material_quiz_responses`;--> statement-breakpoint
DROP TABLE `material_quiz_responses`;--> statement-breakpoint
ALTER TABLE `__new_material_quiz_responses` RENAME TO `material_quiz_responses`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `material_quiz_responses_question_version_fk` ON `material_quiz_responses` (`question_id`,`version_id`);--> statement-breakpoint
CREATE INDEX `material_quiz_responses_question_kind_fk` ON `material_quiz_responses` (`question_id`,`question_kind`);
--> statement-breakpoint
CREATE TRIGGER learning_practice_answer_immutable
BEFORE UPDATE OF answer ON material_quiz_responses
WHEN NEW.answer IS NOT OLD.answer AND EXISTS (
  SELECT 1 FROM learning_practice_slots p JOIN projects owner ON owner.id = p.project_id
  WHERE p.attempt_id = OLD.attempt_id AND p.status = 'answered'
)
BEGIN SELECT RAISE(ABORT, 'committed practice answers are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER learning_practice_slot_answer
BEFORE UPDATE OF status ON learning_practice_slots
WHEN NEW.status = 'answered' AND OLD.status != 'answered' AND NOT EXISTS (
  SELECT 1 FROM material_quiz_responses r WHERE r.attempt_id = NEW.attempt_id AND r.version_id = NEW.version_id
)
BEGIN SELECT RAISE(ABORT, 'practice answer requires a canonical response'); END;
--> statement-breakpoint
CREATE TRIGGER material_attempt_complete_answers BEFORE UPDATE OF status ON material_quiz_attempts
WHEN new.status='completed' AND EXISTS(SELECT 1 FROM material_quiz_responses r WHERE r.attempt_id=new.id AND r.question_kind IN ('single_choice','multiple_choice','true_false') AND NOT EXISTS(SELECT 1 FROM material_quiz_selections s WHERE s.attempt_id=r.attempt_id AND s.question_id=r.question_id))
BEGIN SELECT RAISE(ABORT, 'choice responses require a selection before completion'); END;
--> statement-breakpoint
CREATE TRIGGER material_matching_answer_insert BEFORE INSERT ON material_quiz_responses
WHEN NEW.question_kind='matching'
BEGIN
  SELECT RAISE(ABORT, 'matching answers require a complete question-owned permutation')
  WHERE (
  NOT EXISTS(SELECT 1 FROM material_quiz_questions q WHERE q.id=NEW.question_id AND q.kind='matching' AND json_array_length(q.matching_pairs)=json_array_length(NEW.answer))
  OR json_type(NEW.answer) != 'array'
  OR (SELECT count(DISTINCT json_extract(value,'$.termId')) FROM json_each(NEW.answer)) != json_array_length(NEW.answer)
  OR (SELECT count(DISTINCT json_extract(value,'$.definitionId')) FROM json_each(NEW.answer)) != json_array_length(NEW.answer)
  OR EXISTS(SELECT 1 FROM json_each(NEW.answer) a WHERE
    NOT EXISTS(SELECT 1 FROM material_quiz_questions q, json_each(q.matching_pairs) p WHERE q.id=NEW.question_id AND json_extract(p.value,'$.termId')=json_extract(a.value,'$.termId'))
    OR NOT EXISTS(SELECT 1 FROM material_quiz_questions q, json_each(q.matching_pairs) p WHERE q.id=NEW.question_id AND json_extract(p.value,'$.definitionId')=json_extract(a.value,'$.definitionId')))
);
END;
--> statement-breakpoint
CREATE TRIGGER material_matching_answer_update BEFORE UPDATE ON material_quiz_responses
WHEN NEW.question_kind='matching'
BEGIN
  SELECT RAISE(ABORT, 'matching answers require a complete question-owned permutation')
  WHERE (
  NOT EXISTS(SELECT 1 FROM material_quiz_questions q WHERE q.id=NEW.question_id AND q.kind='matching' AND json_array_length(q.matching_pairs)=json_array_length(NEW.answer))
  OR json_type(NEW.answer) != 'array'
  OR (SELECT count(DISTINCT json_extract(value,'$.termId')) FROM json_each(NEW.answer)) != json_array_length(NEW.answer)
  OR (SELECT count(DISTINCT json_extract(value,'$.definitionId')) FROM json_each(NEW.answer)) != json_array_length(NEW.answer)
  OR EXISTS(SELECT 1 FROM json_each(NEW.answer) a WHERE
    NOT EXISTS(SELECT 1 FROM material_quiz_questions q, json_each(q.matching_pairs) p WHERE q.id=NEW.question_id AND json_extract(p.value,'$.termId')=json_extract(a.value,'$.termId'))
    OR NOT EXISTS(SELECT 1 FROM material_quiz_questions q, json_each(q.matching_pairs) p WHERE q.id=NEW.question_id AND json_extract(p.value,'$.definitionId')=json_extract(a.value,'$.definitionId')))
);
END;
--> statement-breakpoint
CREATE TRIGGER material_ordering_response_insert BEFORE INSERT ON material_quiz_responses
WHEN NEW.question_kind='ordering'
BEGIN
  SELECT RAISE(ABORT, 'invalid ordering permutation')
  WHERE (CASE WHEN json_valid(NEW.answer) THEN
  json_extract(NEW.answer,'$.type') IS NOT 'ordering'
  OR json_type(NEW.answer,'$.itemIds') IS NOT 'array'
  OR json_array_length(NEW.answer,'$.itemIds') != (SELECT count(*) FROM material_quiz_ordering_items WHERE question_id=NEW.question_id)
  OR (SELECT count(DISTINCT value) FROM json_each(NEW.answer,'$.itemIds')) != json_array_length(NEW.answer,'$.itemIds')
  OR EXISTS(SELECT 1 FROM json_each(NEW.answer,'$.itemIds') j WHERE j.type != 'text' OR NOT EXISTS(SELECT 1 FROM material_quiz_ordering_items i WHERE i.question_id=NEW.question_id AND CAST(i.id AS TEXT)=j.value))
  ELSE 1 END);
END;
--> statement-breakpoint
CREATE TRIGGER material_ordering_response_update BEFORE UPDATE ON material_quiz_responses
WHEN NEW.question_kind='ordering'
BEGIN
  SELECT RAISE(ABORT, 'invalid ordering permutation')
  WHERE (CASE WHEN json_valid(NEW.answer) THEN
  json_extract(NEW.answer,'$.type') IS NOT 'ordering'
  OR json_type(NEW.answer,'$.itemIds') IS NOT 'array'
  OR json_array_length(NEW.answer,'$.itemIds') != (SELECT count(*) FROM material_quiz_ordering_items WHERE question_id=NEW.question_id)
  OR (SELECT count(DISTINCT value) FROM json_each(NEW.answer,'$.itemIds')) != json_array_length(NEW.answer,'$.itemIds')
  OR EXISTS(SELECT 1 FROM json_each(NEW.answer,'$.itemIds') j WHERE j.type != 'text' OR NOT EXISTS(SELECT 1 FROM material_quiz_ordering_items i WHERE i.question_id=NEW.question_id AND CAST(i.id AS TEXT)=j.value))
  ELSE 1 END);
END;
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
CREATE TRIGGER material_selection_single_insert BEFORE INSERT ON material_quiz_selections
WHEN (SELECT question_kind FROM material_quiz_responses WHERE attempt_id=new.attempt_id AND question_id=new.question_id) IN ('single_choice','true_false')
          AND EXISTS(SELECT 1 FROM material_quiz_selections s WHERE s.attempt_id=new.attempt_id AND s.question_id=new.question_id )
BEGIN SELECT RAISE(ABORT, 'single choice answers may select exactly one choice'); END;
--> statement-breakpoint
CREATE TRIGGER material_selection_single_update BEFORE UPDATE ON material_quiz_selections
WHEN (SELECT question_kind FROM material_quiz_responses WHERE attempt_id=new.attempt_id AND question_id=new.question_id) IN ('single_choice','true_false')
          AND EXISTS(SELECT 1 FROM material_quiz_selections s WHERE s.attempt_id=new.attempt_id AND s.question_id=new.question_id AND (s.attempt_id != old.attempt_id OR s.question_id != old.question_id OR s.choice_id != old.choice_id))
BEGIN SELECT RAISE(ABORT, 'single choice answers may select exactly one choice'); END;
