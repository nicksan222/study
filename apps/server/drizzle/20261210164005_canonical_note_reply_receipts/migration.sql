-- A retained reply receipt identifies the generated version and its owning note.
UPDATE message_versions AS v
SET generation_request_id = r.request_id
FROM note_reply_requests AS r JOIN messages AS m ON m.note_id = r.note_id
WHERE r.version_id = v.id AND m.id = v.message_id
  AND v.generation_request_id IS NULL AND v.origin NOT IN ('typed', 'edited')
  AND json_extract(r.snapshot, '$.requestId') = r.request_id
  AND json_extract(r.snapshot, '$.noteId') = CAST(r.note_id AS TEXT)
  AND json_extract(r.snapshot, '$.messageId') = CAST(v.message_id AS TEXT)
  AND json_extract(r.snapshot, '$.versionId') = CAST(v.id AS TEXT)
  AND NOT EXISTS (SELECT 1 FROM message_versions owner WHERE owner.generation_request_id = r.request_id);
--> statement-breakpoint
-- Plain replies recorded the exact submitted text in the publication payload. Question answers
-- have formatted display text and cannot be reconstructed from their submitted text alone.
WITH receipts AS (
  SELECT r.request_id,
         CASE WHEN json_type(r.snapshot, '$.publication') = 'text'
               AND json_valid(json_extract(r.snapshot, '$.publication'))
              THEN json_extract(r.snapshot, '$.publication') END AS payload
  FROM note_reply_requests r JOIN message_versions v ON v.id = r.version_id
  JOIN messages m ON m.id = v.message_id AND m.note_id = r.note_id
  WHERE v.status = 'complete' AND v.generation_request_id = r.request_id
    AND json_type(r.snapshot, '$.publicationText') IS NULL
    AND json_type(r.snapshot, '$.generation.questionVersionId') IS NULL
    AND NOT EXISTS (SELECT 1 FROM note_retired_intents i WHERE i.request_id = r.request_id)
    AND NOT EXISTS (SELECT 1 FROM workflow_retired_correlations c
                    WHERE c.correlation_id = r.request_id AND c.event_type = 'NoteGenerationRequested')
)
UPDATE note_reply_requests AS r
SET snapshot = json_set(r.snapshot, '$.publicationText', json_extract(receipts.payload, '$.text'))
FROM receipts
WHERE r.request_id = receipts.request_id
  AND json_extract(receipts.payload, '$.requestId') = r.request_id
  AND json_type(receipts.payload, '$.text') = 'text'
  AND json_type(receipts.payload, '$.citations') = 'array';
