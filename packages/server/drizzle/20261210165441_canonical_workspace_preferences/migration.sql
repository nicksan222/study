UPDATE preferences
SET value = '"aid_json"'
WHERE scope = 'workspace' AND key = 'defaultExportFormat'
  AND json_extract(value, '$') IN ('markdown', 'html');
--> statement-breakpoint
-- Persist scalar ChatGPT family choices as tier setups. Family 3 previously resolved to Sol (2).
UPDATE preferences
SET value = json_object('provider', 1, 'model', CASE json_extract(value, '$') WHEN 1 THEN 1 ELSE 2 END)
WHERE scope = 'llm' AND key IN ('tiny', 'medium', 'smart')
  AND json_type(value) IN ('integer', 'real') AND json_extract(value, '$') IN (1, 2, 3);
--> statement-breakpoint
UPDATE preferences
SET value = json_set(value, '$.model', 2)
WHERE scope = 'llm' AND key IN ('tiny', 'medium', 'smart')
  AND json_type(value, '$.provider') IN ('integer', 'real')
  AND json_extract(value, '$.provider') = 1 AND json_extract(value, '$.model') = 3;
