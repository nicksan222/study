import { getTableColumns, is, sql } from 'drizzle-orm';
import { getTableConfig, SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { seed } from 'drizzle-seed';
import type { FunctionsVersioning } from 'drizzle-seed';

import { Db } from '#core/database/db';
import * as schema from '#core/database/schema';
import { encodeEvent } from '#core/outbox/event-codec';
import { triggeredExecutionId } from '#core/outbox/outbox-dispatcher.service';

import { materialIdSchema, materialVersionIdSchema } from '../../../src/api/ids.ts';
import { encodeRecordingWav } from '../../../src/recordings/codecs/audio.codec.ts';

type Schema = typeof schema;

type Value = string | number | boolean | Uint8Array;

type Rows = {
  [K in keyof Schema]?: Partial<Record<keyof Schema[K]['$inferInsert'], Value>>;
};

function refinements(
  f: FunctionsVersioning,
  table: SQLiteTable,
  tables: Set<SQLiteTable>,
  values: Record<string, Value>
) {
  const linked = new Set(
    getTableConfig(table).foreignKeys.flatMap((fk) => {
      const { columns, foreignTable } = fk.reference();

      return tables.has(foreignTable) ? columns : [];
    })
  );
  const columns = Object.entries(getTableColumns(table)).flatMap(([key, column]) => {
    const value = values[key];

    // Single-value arrays also work for columns in composite keys.
    if (value !== undefined)
      return [
        [
          key,
          value instanceof Uint8Array
            ? f.default({ defaultValue: value })
            : f.valuesFromArray({ values: [value] })
        ]
      ];

    if (!column.notNull || (column.hasDefault && !column.primary))
      return [[key, f.default({ defaultValue: undefined })]];

    if (linked.has(column) || (column.primary && column.name === 'id')) return [];

    // Earlier batches reserve identity 1. Counts, timestamps and revisions must be positive.
    if (column.getSQLType() === 'integer') return [[key, f.valuesFromArray({ values: [1] })]];

    return [];
  });

  return { columns: Object.fromEntries(columns) };
}

// Split reference cycles at publication boundaries. Within each batch drizzle-seed
// generates the other fields and follows the database's declared foreign keys.
async function batch(db: Db, rows: Rows) {
  const orm = db.orm;

  if (!is(orm, SQLiteAsyncDatabase)) throw new TypeError('Expected SQLite');

  const tables = Object.entries(schema).filter(([key]) => Object.hasOwn(rows, key));
  const included = new Set<SQLiteTable>(tables.map(([, table]) => table));

  await seed(orm, Object.fromEntries(tables), { count: 1, seed: 1, relations: {} }).refine((f) =>
    Object.fromEntries(
      tables.map(([name, table]) => [
        name,
        refinements(f, table, included, rows[name as keyof Schema]!)
      ])
    )
  );
}

const hash = 'a'.repeat(64);

const anchor = { type: 'authored' };

const range = { blockId: 'line', start: 0, end: 4 };

const paragraph = {
  kind: 'paragraph',
  ordinal: 0,
  editing_id: range.blockId,
  text: 'Text',
  content: JSON.stringify({
    type: 'paragraph',
    inlines: [{ type: 'text', text: 'Text', marks: [] }]
  }),
  anchor: JSON.stringify(anchor)
};

async function sources(db: Db) {
  const pcm = new Uint8Array(32);
  const wav = encodeRecordingWav([pcm]);
  const digest = new Bun.CryptoHasher('sha256').update(wav).digest();

  await batch(db, { projects: {}, notes: { title_source: 'user' } });
  await batch(db, {
    sources: {
      origin: 'recording',
      kind: 'audio',
      mime: 'audio/wav',
      size_bytes: wav.length,
      sha256: digest
    },
    recordings: {}
  });
  await batch(db, {
    source_blobs: { bytes: wav },
    source_snapshots: { bytes: wav, kind: 'audio', mime: 'audio/wav' },
    content_snapshots: { source_id: 1, meta: '{}' },
    recording_chunks: { pcm, ordinal: 0 }
  });
  await batch(db, {
    blocks: paragraph,
    chunks: { anchor: paragraph.anchor, content_hash: digest },
    recording_posts: { wav },
    source_recording_imports: { input_hash: digest }
  });
  await batch(db, {
    source_processing: { request_id: 'extract', published_request_id: 'extract', document_id: 1 }
  });
  const png = Uint8Array.fromBase64(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  );

  await batch(db, {
    sources: {
      id: 2,
      origin: 'attachment',
      kind: 'image',
      mime: 'image/png',
      size_bytes: png.length,
      sha256: new Bun.CryptoHasher('sha256').update(png).digest()
    }
  });
  await batch(db, {
    source_snapshots: { source_id: 2, kind: 'image', mime: 'image/png', bytes: png }
  });
}

async function notes(db: Db) {
  await batch(db, { messages: { role: 'user', recording_ms: 1, recorded_in: 1 } });
  await batch(db, {
    message_versions: { origin: 'typed', status: 'complete' },
    message_parts: { ordinal: 0, source_id: 1, source_kind: 'audio' }
  });
  db.exec('UPDATE messages SET active_version_id=1 WHERE id=1');
  await batch(db, {
    note_recording_posts: { input_hash: hash },
    messages: { id: 2, role: 'assistant' },
    note_run_contexts: { request_id: 'context', intent_key: 'ask', intent: '{}', snapshot: '{}' },
    note_merges: { note_ids: '["1","2"]' },
    assistant_tool_receipts: { input: '{}' }
  });
  await batch(db, {
    message_versions: {
      id: 2,
      message_id: 2,
      origin: 'answer',
      status: 'complete',
      text: 'Answer',
      generation_request_id: 'reply'
    },
    note_retired_intents: { intent_key: 'ask', request_id: 'context', reason: 'input_retired' },
    note_context_sources: { request_id: 'context' }
  });
  db.exec('UPDATE messages SET active_version_id=2 WHERE id=2');
  await batch(db, {
    note_reply_requests: {
      request_id: 'reply',
      version_id: 2,
      snapshot: JSON.stringify({
        pendingAttachments: [{ partId: '1', sourceId: '1', inputRevision: '1' }]
      })
    },
    note_question_answers: { request_id: 'reply', answer_version_id: 2, answer_message_id: 2 },
    citations: { version_id: 2, anchor: paragraph.anchor, source_id: 1 }
  });
  await batch(db, { note_reply_sources: { request_id: 'reply' } });
}

async function pages(db: Db) {
  const evidence = { kind: 'source', sourceId: '1', revision: '1', snapshotId: '1' };
  const claim = { pageId: '1', range: { ...range, versionId: '1', snapshotId: '2' } };
  const citation = { marker: 1, input: evidence, target: range, anchor, quote: 'Text' };

  await batch(db, { pages: {} });

  for (const id of [2, 3, 4]) {
    await batch(db, { content_snapshots: { id, meta: '{}' } });
    await batch(db, { blocks: { ...paragraph, id, document_id: id } });
  }

  await batch(db, {
    blocks: {
      id: 5,
      ordinal: 1,
      document_id: 2,
      kind: 'image',
      content: '{"type":"image","sourceId":"2","revision":1}',
      anchor: paragraph.anchor
    }
  });
  await batch(db, { page_versions: { content_snapshot_id: 2 }, project_pages: {} });
  await batch(db, {
    page_inputs: {
      version_id: 1,
      source_id: 1,
      source_revision: 1,
      source_snapshot_id: 1,
      position: 0
    }
  });
  await batch(db, {
    page_citations: {
      anchor: paragraph.anchor,
      target: JSON.stringify(range),
      quote: citation.quote
    }
  });
  db.exec("UPDATE page_versions SET status='published',published_at=2 WHERE id=1");

  await batch(db, {
    page_annotations: {},
    page_annotation_revisions: {
      page_id: 1,
      snapshot_id: 2,
      payload: JSON.stringify({ id: '1', revision: 1, target: claim })
    },
    page_citation_assessments: {
      payload: JSON.stringify({
        claim,
        marker: 1,
        citation,
        evidence,
        evidenceRange: range,
        independentVerification: false,
        suppliedBy: 'user',
        judgment: 'supports',
        note: 'Verified'
      })
    },
    page_generation_requests: { id: 'proposal', expected_version_id: 1, intent_hash: hash },
    page_transform_requests: { request: '{}', intent_hash: hash },
    note_context_pages: { request_id: 'context' }
  });
  await batch(db, {
    page_versions: {
      id: 2,
      number: 2,
      content_snapshot_id: 3,
      creator: 'agent',
      operation: 'generate'
    }
  });
  await batch(db, { page_version_parents: { version_id: 2 } });
  await batch(db, { page_proposals: { request_id: 'proposal', proposed_version_id: 2 } });
  await batch(db, {
    page_proposal_receipts: {
      request_id: 'proposal',
      operation: 'apply',
      intent: '{}',
      outcome: 'conflict'
    },
    page_edit_receipts: {
      operation: 'save',
      intent: '{}',
      outcome: 'conflict',
      submitted_version_id: 2
    }
  });

  await batch(db, { pages: { id: 2 } });
  await batch(db, { page_versions: { id: 3, page_id: 2, content_snapshot_id: 4 } });
  db.exec("UPDATE page_versions SET status='published',published_at=2 WHERE id=3");
  await batch(db, {
    page_deletions: { page_id: 2 },
    page_retirements: { version_id: 3, reason: 'deletion' }
  });
}

async function learning(db: Db) {
  const inputs = [{ kind: 'page', versionId: '1' }];

  await batch(db, {
    materials: { kind: 'quiz' },
    learning_practice_controls: { epoch: 'practice', enabled: true },
    material_generation_requests: {
      project_id: 1,
      payload: JSON.stringify({ kind: 'quiz', inputs })
    }
  });
  await batch(db, {
    material_versions: { kind: 'quiz' },
    learning_practice_slots: {
      epoch: 'practice',
      ordinal: 0,
      kind: 'choice',
      status: 'pending',
      inputs: JSON.stringify(inputs)
    },
    learning_practice_inputs: { position: 0, page_version_id: 1 }
  });
  await batch(db, {
    material_quiz_versions: {},
    material_evidence_inputs: { version_id: 1, position: 0, page_version_id: 1 }
  });
  await batch(db, {
    material_evidence_citations: { anchor: paragraph.anchor },
    material_quiz_questions: { position: 0, kind: 'single_choice' }
  });
  await batch(db, { material_quiz_questions: { id: 2, kind: 'open' } });
  await batch(db, { material_quiz_questions: { id: 3, position: 2, kind: 'ordering' } });
  await batch(db, { material_quiz_open_answers: { question_id: 2 } });

  for (const id of [1, 2]) {
    const position = id - 1;

    await batch(db, {
      material_quiz_choices: {
        id,
        position,
        question_kind: 'single_choice',
        is_correct: id === 1,
        text: 'Choice ' + id
      },
      material_quiz_ordering_items: { id, position, question_id: 3, text: 'Step ' + id }
    });
  }

  db.exec("UPDATE material_versions SET status='published',published_at=2 WHERE id=1");
  await batch(db, { material_quiz_attempts: { status: 'in_progress' } });

  for (const id of [1, 2, 3]) {
    await batch(db, { material_quiz_attempt_questions: { question_id: id, position: id - 1 } });
  }

  await batch(db, {
    material_quiz_attempt_choices: { position: 0 },
    material_quiz_attempt_ordering_items: { question_id: 3, position: 0 },
    material_quiz_responses: { question_kind: 'single_choice' }
  });
  await batch(db, {
    material_quiz_attempt_choices: { choice_id: 2 },
    material_quiz_attempt_ordering_items: { question_id: 3, item_id: 2 },
    material_quiz_selections: {}
  });
}

// Both the prune and the deletion must point to a real publication. Store its
// completed delivery so application startup has no outstanding practice work.
async function publication(db: Db, eventId: string, id: bigint) {
  const identity = {
    eventId,
    type: 'MaterialPublished' as const,
    correlationId: eventId,
    inputVersion: 1,
    depth: 0
  };
  const event = encodeEvent({
    ...identity,
    causationId: null,
    materialId: materialIdSchema.parse(id),
    materialVersionId: materialVersionIdSchema.parse(id)
  });
  const subscription = 'learning/practice-publication';
  const executionId = triggeredExecutionId(identity, { subscription, version: 1 });

  await batch(db, {
    workflowEvents: { ...identity, payload: JSON.stringify(event) },
    workflowReceipts: { eventId, subscription, executionId },
    workflow_agent_runs: {
      run_id: eventId,
      step: 'publish-practice-slot',
      status: 'completed',
      mode: 'text'
    },
    workflow_journal: {
      name: 'publish-practice-slot',
      entry: JSON.stringify({
        name: 'publish-practice-slot',
        kind: 'step',
        status: 'completed',
        attempts: 1,
        result: false
      })
    },
    workflow_instances: {
      id: executionId,
      workflow: 'learning.practice-publication',
      status: 'completed',
      input: JSON.stringify({ event }),
      output: 'false'
    }
  });
}

async function history(db: Db) {
  const kind = 'flashcards';
  const material_id = 2;

  await batch(db, { materials: { id: material_id, kind } });
  await batch(db, { material_card_identities: { material_id } });

  for (const version_id of [2, 3]) {
    await batch(db, {
      material_versions: { id: version_id, number: version_id - 1, material_id, kind }
    });

    if (version_id === 3)
      await batch(db, {
        material_version_parents: { version_id, material_id, parent_version_id: 2 }
      });

    await batch(db, { material_flashcard_versions: { version_id, material_id } });
    await batch(db, { material_flashcard_entries: { version_id, material_id, position: 0 } });
    db.orm.run(
      sql`UPDATE material_versions SET status='published',published_at=2 WHERE id=${version_id}`
    );
  }

  await batch(db, {
    material_card_reviews: { version_id: 3, rating: 'good', elapsed_days: 1 },
    material_card_schedules: { state: 'review', difficulty: 2, stability: 1 },
    material_history_prunes: {
      operation_id: 'prune',
      material_id,
      status: 'pending',
      selection: '["2"]',
      token: hash
    },
    material_deletions: { status: 'pending', selection: '["1"]' }
  });
  await batch(db, {
    material_history_members: { version_id: 2, operation_id: 'prune' },
    material_deletion_members: {}
  });
  await publication(db, 'publish', 2n);
  await publication(db, 'quiz', 1n);
  await batch(db, {
    material_history_requests: {
      operation_id: 'prune',
      kind: 'publication',
      request_id: 'publish'
    },
    material_deletion_requests: { kind: 'publication', request_id: 'quiz' }
  });
}

async function populateDatabase(db: Db) {
  await sources(db);
  await notes(db);
  await pages(db);
  await learning(db);
  await history(db);

  // Include new tables automatically, preserving rows created by migrations and triggers.
  const overrides: Rows = {
    aiUsage: { cacheWrite: 0 },
    integration_imports: { state: '{}' },
    integration_import_notes: { payload: '{}' },
    note_deletions: { note_id: 2, status: 'pending' },
    preferences: { scope: 'workspace', key: 'defaultExportFormat', value: '"aid_json"' },
    workflow_retired_correlations: { event_type: 'MaterialPublished' }
  };
  const remaining = emptyTables(db);

  await batch(
    db,
    Object.fromEntries(remaining.map((name) => [name, overrides[name as keyof Schema] ?? {}]))
  );
}

function emptyTables(db: Db) {
  return Object.entries(schema)
    .filter(([, table]) => !db.orm.get(sql`SELECT 1 FROM ${table} LIMIT 1`))
    .map(([key]) => key);
}

/** Both the schema test and the upgrade check start from a private, fully migrated database. */
export async function seedSnapshot(path: string) {
  const db = await Db.open(':memory:');

  try {
    await populateDatabase(db);
    const empty = emptyTables(db);

    if (empty.length) throw new Error(`Seed left tables empty: ${empty.join(', ')}`);

    await db.snapshot(path);
  } finally {
    db.close();
  }

  await Db.validateSnapshot(path);
}
