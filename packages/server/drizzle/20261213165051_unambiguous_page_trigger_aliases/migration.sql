-- OLD is reserved in Turso triggers. A derived table preserves the exact set
-- comparison while keeping compound SELECTs out of the outer EXISTS condition.
DROP TRIGGER IF EXISTS material_generation_publish;
--> statement-breakpoint
CREATE TRIGGER material_generation_publish BEFORE UPDATE OF status ON material_versions
WHEN NEW.status='published' AND NEW.creator='agent' AND NEW.operation='generate' AND NOT EXISTS(SELECT 1 FROM material_generation_requests r JOIN material_versions v ON v.generation_request_id=r.id JOIN materials m ON m.id=v.material_id
 WHERE v.id=NEW.id AND r.cancelled=0 AND v.kind IN ('quiz','flashcards') AND json_extract(r.payload,'$.kind')=v.kind
 AND ((json_type(r.payload,'$.autoTitle')='true' AND length(m.title) BETWEEN 1 AND 200 AND m.title=trim(m.title)) OR (coalesce(json_type(r.payload,'$.autoTitle'),'false')!='true' AND json_extract(r.payload,'$.title')=m.title)) AND json_extract(r.payload,'$.instruction') IS v.instruction
 AND EXISTS(SELECT 1 FROM project_materials p WHERE p.material_id=v.material_id AND p.project_id=r.project_id)
 AND json_array_length(r.payload,'$.inputs') BETWEEN 1 AND 20
 AND (SELECT COUNT(*) FROM material_evidence_inputs WHERE request_id=r.id)=json_array_length(r.payload,'$.inputs')
 AND NOT EXISTS(SELECT 1 FROM (SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE request_id=r.id
 EXCEPT SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE version_id=v.id))
 AND NOT EXISTS(SELECT 1 FROM (SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE version_id=v.id
 EXCEPT SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE request_id=r.id)))
BEGIN SELECT RAISE(ABORT,'generated publication does not match exact request'); END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS material_generation_receipt_valid;
--> statement-breakpoint
CREATE TRIGGER material_generation_receipt_valid BEFORE UPDATE OF result_version_id,result_hash ON material_generation_requests
WHEN OLD.result_version_id IS NULL AND NEW.result_version_id IS NOT NULL AND (length(NEW.result_hash)!=64 OR NEW.result_hash GLOB '*[^0-9a-f]*'
 OR NOT EXISTS(SELECT 1 FROM material_generation_requests r JOIN material_versions v ON v.generation_request_id=r.id JOIN materials m ON m.id=v.material_id
 WHERE v.id=NEW.result_version_id AND r.cancelled=0 AND v.kind IN ('quiz','flashcards') AND json_extract(r.payload,'$.kind')=v.kind
 AND ((json_type(r.payload,'$.autoTitle')='true' AND length(m.title) BETWEEN 1 AND 200 AND m.title=trim(m.title)) OR (coalesce(json_type(r.payload,'$.autoTitle'),'false')!='true' AND json_extract(r.payload,'$.title')=m.title)) AND json_extract(r.payload,'$.instruction') IS v.instruction
 AND EXISTS(SELECT 1 FROM project_materials p WHERE p.material_id=v.material_id AND p.project_id=r.project_id)
 AND json_array_length(r.payload,'$.inputs') BETWEEN 1 AND 20
 AND (SELECT COUNT(*) FROM material_evidence_inputs WHERE request_id=r.id)=json_array_length(r.payload,'$.inputs')
 AND NOT EXISTS(SELECT 1 FROM (SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE request_id=r.id
 EXCEPT SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE version_id=v.id))
 AND NOT EXISTS(SELECT 1 FROM (SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE version_id=v.id
 EXCEPT SELECT position,"page_version_id",note_context_id,source_id,source_revision,source_snapshot_id FROM material_evidence_inputs WHERE request_id=r.id)) AND r.id=NEW.id AND v.status='published'))
BEGIN SELECT RAISE(ABORT,'generated receipt does not match exact publication'); END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS page_citation_assessments_exact_user_insert;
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
 AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree(json_extract(NEW.payload,'$.citation.anchor')) EXCEPT SELECT fullkey,type,atom FROM json_tree(c.anchor)))
 AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree(c.anchor) EXCEPT SELECT fullkey,type,atom FROM json_tree(json_extract(NEW.payload,'$.citation.anchor'))))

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
DROP TRIGGER IF EXISTS page_generation_result_insert;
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
 AND NOT EXISTS(SELECT 1 FROM (SELECT version_id FROM "note_context_pages" WHERE request_id=c.request_id EXCEPT SELECT "page_version_id" FROM "page_inputs" WHERE version_id=NEW.result_version_id AND "page_version_id" IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM (SELECT "page_version_id" FROM "page_inputs" WHERE version_id=NEW.result_version_id AND "page_version_id" IS NOT NULL EXCEPT SELECT version_id FROM "note_context_pages" WHERE request_id=c.request_id))
 AND NOT EXISTS(SELECT 1 FROM (SELECT source_id,revision,snapshot_id FROM "note_context_sources" WHERE request_id=c.request_id EXCEPT SELECT source_id,source_revision,source_snapshot_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND source_id IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM (SELECT source_id,source_revision,source_snapshot_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND source_id IS NOT NULL EXCEPT SELECT source_id,revision,snapshot_id FROM "note_context_sources" WHERE request_id=c.request_id))
 AND NOT EXISTS(SELECT 1 FROM (SELECT CAST(json_extract(j.value,'$.versionId') AS INTEGER) FROM json_each(c.snapshot,'$.messages') j EXCEPT SELECT exact_message_version_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND exact_message_version_id IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM (SELECT exact_message_version_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND exact_message_version_id IS NOT NULL EXCEPT SELECT CAST(json_extract(j.value,'$.versionId') AS INTEGER) FROM json_each(c.snapshot,'$.messages') j))
 AND v.instruction=CASE WHEN tr.instruction!='' THEN tr.instruction ELSE (SELECT group_concat(value,', ') FROM json_each(tr.request,'$.operations')) END
 AND v.operation=CASE WHEN EXISTS(SELECT 1 FROM json_each(tr.request,'$.operations') WHERE value='translate') THEN 'translate' WHEN EXISTS(SELECT 1 FROM json_each(tr.request,'$.operations') WHERE value='summarize') THEN 'summarize' ELSE 'generate' END
 AND (NEW.expected_version_id IS NOT NULL OR (SELECT title FROM "pages" WHERE id=v."page_id")=json_extract(tr.request,'$.title')))))
BEGIN SELECT RAISE(ABORT,'authored generation result does not match its exact retained authority'); END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS page_generation_result_update;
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
 AND NOT EXISTS(SELECT 1 FROM (SELECT version_id FROM "note_context_pages" WHERE request_id=c.request_id EXCEPT SELECT "page_version_id" FROM "page_inputs" WHERE version_id=NEW.result_version_id AND "page_version_id" IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM (SELECT "page_version_id" FROM "page_inputs" WHERE version_id=NEW.result_version_id AND "page_version_id" IS NOT NULL EXCEPT SELECT version_id FROM "note_context_pages" WHERE request_id=c.request_id))
 AND NOT EXISTS(SELECT 1 FROM (SELECT source_id,revision,snapshot_id FROM "note_context_sources" WHERE request_id=c.request_id EXCEPT SELECT source_id,source_revision,source_snapshot_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND source_id IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM (SELECT source_id,source_revision,source_snapshot_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND source_id IS NOT NULL EXCEPT SELECT source_id,revision,snapshot_id FROM "note_context_sources" WHERE request_id=c.request_id))
 AND NOT EXISTS(SELECT 1 FROM (SELECT CAST(json_extract(j.value,'$.versionId') AS INTEGER) FROM json_each(c.snapshot,'$.messages') j EXCEPT SELECT exact_message_version_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND exact_message_version_id IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM (SELECT exact_message_version_id FROM "page_inputs" WHERE version_id=NEW.result_version_id AND exact_message_version_id IS NOT NULL EXCEPT SELECT CAST(json_extract(j.value,'$.versionId') AS INTEGER) FROM json_each(c.snapshot,'$.messages') j))
 AND v.instruction=CASE WHEN tr.instruction!='' THEN tr.instruction ELSE (SELECT group_concat(value,', ') FROM json_each(tr.request,'$.operations')) END
 AND v.operation=CASE WHEN EXISTS(SELECT 1 FROM json_each(tr.request,'$.operations') WHERE value='translate') THEN 'translate' WHEN EXISTS(SELECT 1 FROM json_each(tr.request,'$.operations') WHERE value='summarize') THEN 'summarize' ELSE 'generate' END
 AND (NEW.expected_version_id IS NOT NULL OR (SELECT title FROM "pages" WHERE id=v."page_id")=json_extract(tr.request,'$.title')))))
BEGIN SELECT RAISE(ABORT,'authored generation result does not match its exact retained authority'); END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS page_input_message;
--> statement-breakpoint
CREATE TRIGGER page_input_message BEFORE INSERT ON "page_inputs"
WHEN NEW.exact_message_version_id IS NOT NULL AND NOT (
 (NEW.message_version_id=NEW.exact_message_version_id AND EXISTS(SELECT 1 FROM message_versions WHERE id=NEW.message_version_id AND status='complete')) OR
 (NEW.message_version_id IS NULL AND EXISTS(SELECT 1 FROM "page_inputs" i JOIN "page_versions" previous ON previous.id=i.version_id JOIN "page_versions" child ON child.id=NEW.version_id AND child."page_id"=previous."page_id" WHERE i.exact_message_version_id=NEW.exact_message_version_id AND previous.status='published')))
BEGIN SELECT RAISE(ABORT,'message input requires exact complete or inherited message version'); END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS page_proposal_receipt_exact_owner;
--> statement-breakpoint
CREATE TRIGGER page_proposal_receipt_exact_owner BEFORE INSERT ON "page_proposal_receipts"
WHEN NOT (EXISTS(SELECT 1 FROM "page_proposals" p JOIN "page_versions" base ON base.id=p.base_version_id JOIN "page_versions" proposed ON proposed.id=p.proposed_version_id JOIN "page_versions" current ON current.id=NEW.current_version_id
 WHERE p.request_id=NEW.request_id AND current."page_id"=base."page_id" AND current.status='published'
 AND NOT EXISTS(SELECT 1 FROM "page_retirements" x WHERE x.version_id IN (base.id,proposed.id,current.id))
 AND NOT EXISTS(SELECT 1 FROM "page_transform_requests" t WHERE t.id=p.request_id AND (t.cancelled=1 OR t."note_id" IS NULL OR EXISTS(SELECT 1 FROM "note_deletions" d WHERE d."note_id"=t."note_id")))
 AND NOT EXISTS(SELECT 1 FROM "page_proposal_receipts" previous WHERE previous.request_id=NEW.request_id AND previous.operation=NEW.operation AND previous.result_version_id IS NOT NULL)
 AND ((NEW.outcome='conflict' AND NOT EXISTS(SELECT 1 FROM "page_versions" newer WHERE newer."page_id"=current."page_id" AND newer.status='published' AND newer.number>current.number))
 OR EXISTS(SELECT 1 FROM "page_versions" result WHERE result.id=NEW.result_version_id AND result.status='published'
 AND NOT EXISTS(SELECT 1 FROM "page_retirements" x WHERE x.version_id=result.id)
 AND NOT EXISTS(SELECT 1 FROM (SELECT position,"page_version_id",source_id,source_revision,source_snapshot_id,exact_message_version_id FROM "page_inputs" WHERE version_id=proposed.id EXCEPT SELECT position,"page_version_id",source_id,source_revision,source_snapshot_id,exact_message_version_id FROM "page_inputs" WHERE version_id=result.id)) AND NOT EXISTS(SELECT 1 FROM (SELECT position,"page_version_id",source_id,source_revision,source_snapshot_id,exact_message_version_id FROM "page_inputs" WHERE version_id=result.id EXCEPT SELECT position,"page_version_id",source_id,source_revision,source_snapshot_id,exact_message_version_id FROM "page_inputs" WHERE version_id=proposed.id)) AND NOT EXISTS(SELECT 1 FROM (SELECT c.marker,c.quote,i.position,i."page_version_id",i.source_id,i.source_revision,i.source_snapshot_id,i.exact_message_version_id FROM "page_citations" c JOIN "page_inputs" i ON i.id=c.input_id WHERE c.version_id=proposed.id EXCEPT SELECT c.marker,c.quote,i.position,i."page_version_id",i.source_id,i.source_revision,i.source_snapshot_id,i.exact_message_version_id FROM "page_citations" c JOIN "page_inputs" i ON i.id=c.input_id WHERE c.version_id=result.id)) AND NOT EXISTS(SELECT 1 FROM (SELECT c.marker,c.quote,i.position,i."page_version_id",i.source_id,i.source_revision,i.source_snapshot_id,i.exact_message_version_id FROM "page_citations" c JOIN "page_inputs" i ON i.id=c.input_id WHERE c.version_id=result.id EXCEPT SELECT c.marker,c.quote,i.position,i."page_version_id",i.source_id,i.source_revision,i.source_snapshot_id,i.exact_message_version_id FROM "page_citations" c JOIN "page_inputs" i ON i.id=c.input_id WHERE c.version_id=proposed.id)) AND NOT EXISTS(SELECT 1 FROM "page_citations" ca JOIN "page_citations" cb ON cb.version_id=result.id AND cb.marker=ca.marker WHERE ca.version_id=proposed.id AND (NOT (ca.anchor IS cb.anchor OR (ca.anchor IS NOT NULL AND cb.anchor IS NOT NULL AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree(ca.anchor) EXCEPT SELECT fullkey,type,atom FROM json_tree(cb.anchor))) AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree(cb.anchor) EXCEPT SELECT fullkey,type,atom FROM json_tree(ca.anchor))))) OR NOT (ca.target IS cb.target OR (ca.target IS NOT NULL AND cb.target IS NOT NULL AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree(ca.target) EXCEPT SELECT fullkey,type,atom FROM json_tree(cb.target))) AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree(cb.target) EXCEPT SELECT fullkey,type,atom FROM json_tree(ca.target)))))))
 AND ((NEW.outcome='applied' AND result."page_id"=base."page_id" AND current.id=base.id AND result.creator='user' AND result.operation='edit'
 AND result.instruction IS proposed.instruction AND result.language IS proposed.language
 AND EXISTS(SELECT 1 FROM "page_version_parents" parent WHERE parent.version_id=result.id AND parent.parent_version_id=base.id)
 AND NOT EXISTS(SELECT 1 FROM "page_version_parents" parent WHERE parent.version_id=result.id AND parent.parent_version_id!=base.id)
 AND NOT EXISTS(SELECT 1 FROM "page_versions" middle WHERE middle."page_id"=base."page_id" AND middle.status='published' AND middle.number>base.number AND middle.number<result.number)
 AND ((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id) IS (SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id) OR ((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id) IS NOT NULL AND (SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id) IS NOT NULL AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id)) EXCEPT SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id)))) AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id)) EXCEPT SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id))))))
 AND (SELECT COUNT(*) FROM blocks WHERE document_id=proposed.content_snapshot_id)=(SELECT COUNT(*) FROM blocks WHERE document_id=result.content_snapshot_id)
 AND NOT EXISTS(SELECT 1 FROM blocks ob WHERE ob.document_id=proposed.content_snapshot_id AND NOT EXISTS(SELECT 1 FROM blocks nb WHERE nb.document_id=result.content_snapshot_id
 AND nb.ordinal=ob.ordinal AND nb.kind=ob.kind AND nb.text=ob.text AND nb.editing_id=ob.editing_id
 AND (ob.content IS nb.content OR (ob.content IS NOT NULL AND nb.content IS NOT NULL AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree(ob.content) EXCEPT SELECT fullkey,type,atom FROM json_tree(nb.content))) AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree(nb.content) EXCEPT SELECT fullkey,type,atom FROM json_tree(ob.content))))) AND (ob.anchor IS nb.anchor OR (ob.anchor IS NOT NULL AND nb.anchor IS NOT NULL AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree(ob.anchor) EXCEPT SELECT fullkey,type,atom FROM json_tree(nb.anchor))) AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree(nb.anchor) EXCEPT SELECT fullkey,type,atom FROM json_tree(ob.anchor))))))))
 OR (NEW.outcome='kept' AND result."page_id"!=base."page_id" AND result.number=1 AND result.creator='agent'
 AND result.operation=CASE WHEN proposed.operation='translate' THEN 'translate' ELSE 'generate' END
 AND result.instruction=coalesce(proposed.instruction,'Retained proposal') AND result.language IS proposed.language
 AND NOT EXISTS(SELECT 1 FROM "page_version_parents" parent WHERE parent.version_id=result.id)
 AND NOT EXISTS(SELECT 1 FROM "page_versions" newer WHERE newer."page_id"=current."page_id" AND newer.status='published' AND newer.number>current.number)
 AND NOT EXISTS(SELECT 1 FROM blocks previous JOIN blocks fresh ON fresh.editing_id=previous.editing_id WHERE previous.document_id=proposed.content_snapshot_id AND fresh.document_id=result.content_snapshot_id)
 AND ((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id) IS (SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id) OR ((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id) IS NOT NULL AND (SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id) IS NOT NULL AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id)) EXCEPT SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id)))) AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=result.content_snapshot_id)) EXCEPT SELECT fullkey,type,atom FROM json_tree((SELECT meta FROM content_snapshots WHERE id=proposed.content_snapshot_id))))))
 AND (SELECT COUNT(*) FROM blocks WHERE document_id=proposed.content_snapshot_id)=(SELECT COUNT(*) FROM blocks WHERE document_id=result.content_snapshot_id)
 AND NOT EXISTS(SELECT 1 FROM blocks ob WHERE ob.document_id=proposed.content_snapshot_id AND NOT EXISTS(SELECT 1 FROM blocks nb WHERE nb.document_id=result.content_snapshot_id
 AND nb.ordinal=ob.ordinal AND nb.kind=ob.kind AND nb.text=ob.text AND nb.editing_id!=ob.editing_id
 AND (ob.content IS nb.content OR (ob.content IS NOT NULL AND nb.content IS NOT NULL AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree(ob.content) EXCEPT SELECT fullkey,type,atom FROM json_tree(nb.content))) AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree(nb.content) EXCEPT SELECT fullkey,type,atom FROM json_tree(ob.content))))) AND (ob.anchor IS nb.anchor OR (ob.anchor IS NOT NULL AND nb.anchor IS NOT NULL AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree(ob.anchor) EXCEPT SELECT fullkey,type,atom FROM json_tree(nb.anchor))) AND NOT EXISTS(SELECT 1 FROM (SELECT fullkey,type,atom FROM json_tree(nb.anchor) EXCEPT SELECT fullkey,type,atom FROM json_tree(ob.anchor)))))))))))))
BEGIN SELECT RAISE(ABORT,'proposal receipt requires its exact retained result and target'); END;
