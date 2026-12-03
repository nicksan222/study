import type { ProjectId, quizGenerationConfigSchema } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Covers SQLite invariants for material versions, links, citations, and membership;  │
 * │ RPC failure mapping; source-revision retention; and generation snapshots, idempotency,   │
 * │ rollback, scope fencing, and retries.                                                    │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Uses real SQLite state to verify linked-version integrity and generation retries.      │
 * │ - Uses database fixtures to verify service-visible invariants and failures.              │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The suite uses real SQLite fixtures and service dependencies; domain state remains owned │
 * │ by the feature implementation.                                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { MaterialsRpc, requestMaterialGenerationInputSchema } from '@study/contracts';
import { plainBlock } from '@study/contracts';
import { sql } from '@study/db';
import { workflowEvents } from '@study/db';
import { emitEvent, transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer, Schema } from 'effect';
import { RpcTest } from 'effect/rpc';

import { Materials } from '#server/features/materials/index';
import { Notes } from '#server/features/notes/index';
import { Pages } from '#server/features/pages/index';
import { Projects } from '#server/features/projects/index';
import { Settings } from '#server/features/settings/index';
import { Sources } from '#server/features/sources/index';
import { materialRpcHandlers } from '#testing/material-rpc';
import { withTestPublication } from '#testing/publication';
import { decodedEvents } from '#testing/workflow-engine';

const document = () => ({
  blocks: [plainBlock('paragraph', 'Canonical material', { type: 'authored' })],
  meta: {
    extractor: null,
    extractorVersion: 1,
    provider: null,
    durationMs: null,
    pageCount: null,
    refiners: [],
    waitingFor: [],
    corrected: false,
    omissions: []
  }
});

const services = materialRpcHandlers.pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      Projects.layer,
      Materials.layer,
      Pages.layer,
      Notes.layer,
      Sources.layer,
      Settings.layer
    )
  )
);

const invalid = { kind: 'invalid_input' };

type Publication = Parameters<typeof withTestPublication>[1];

async function open(feature: test.server.Context['feature'], assert: test.Assert) {
  const host = await feature(services);
  const docs = await host.use(Pages);

  return {
    host,
    orm: host.context.db.orm,
    projects: await host.use(Projects),
    materials: await host.use(Materials),
    notes: await host.use(Notes),
    docs,
    /** Creates a published authored page in the project. */
    async evidence(input: { projectId: ProjectId; title: string }) {
      const page = await docs.create({
        ...input,
        createKey: crypto.randomUUID(),
        document: document(),
        inputs: [],
        citations: []
      });

      assert.ok(page.version);

      return { ...page, version: page.version };
    },
    /** Runs a guarded publication with the Materials service. */
    publish: (action: (materials: (typeof Materials)['Service']) => Publication) =>
      host.run(Materials.use((materials) => withTestPublication(host.context, action(materials)))),
    /** Closes a generation scope through the participant Practice uses. */
    closeScope: (scope: { scopeId: string; projectId: ProjectId }) =>
      host.run(transaction((tx) => Materials.closeGenerationScopeInTransaction(tx, scope))),
    generationEvents: () =>
      host.context.db.orm
        .select()
        .from(workflowEvents)
        .all()
        .filter((event) => event.type === 'MaterialGenerationRequested'),
    count: (table: 'material_generation_requests' | 'material_evidence_inputs') =>
      host.context.db.orm.all(sql`SELECT * FROM ${sql.raw(table)}`).length
  };
}

test.server.stable(
  'Practice publishes exact evidence from a file kept in Materials after its note moves',
  async ({ feature, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const { host, projects, notes, materials, publish } = await open(feature, assert);
    const sources = await host.use(Sources);
    const biology = await projects.createProject({ name: 'Biology' });
    const history = await projects.createProject({ name: 'History' });
    const note = await notes.createNote({ title: 'Library file', project: biology.id });
    const file = await sources.createSource({
      name: 'observations.txt',
      projectId: null,
      bytes: new TextEncoder().encode('Cells have membranes.')
    });

    await host.run(
      transaction((tx) => Sources.attachInTransaction(tx, { noteId: note.id, sourceId: file.id }))
    );
    await projects.removeNote({ projectId: biology.id, noteId: note.id });
    await projects.addNote({ projectId: history.id, noteId: note.id });
    const stored = decodedEvents(host.context, 'SourceProcessingRequested').find(
      (event) => event.sourceId === file.id
    );

    assert.ok(stored);
    await host.run(
      Sources.use((service) =>
        withTestPublication(
          host.context,
          service
            .publishSourceDocument({
              event: stored,
              document: {
                ...document(),
                blocks: [
                  plainBlock('paragraph', 'Cells have membranes.', { type: 'paragraph', index: 1 })
                ]
              }
            })
            .pipe(Effect.asVoid)
        )
      )
    );
    const exact = await sources.currentExtraction({ id: file.id });

    assert.ok(exact);
    const input = {
      kind: 'source' as const,
      sourceId: file.id,
      revision: exact.revision,
      snapshotId: exact.snapshotId
    };
    const queued = await materials.requestMaterialGeneration({
      projectId: biology.id,
      title: 'Cells',
      kind: 'flashcards',
      inputs: [input]
    });

    await publish((service) =>
      Effect.gen(function* () {
        const id = yield* service.publishMaterialGeneration({
          requestId: queued.id,
          content: {
            kind: 'flashcards',
            cards: [{ front: 'What do cells have?', back: 'Membranes [1]' }]
          },
          citations: [{ marker: 1n, input, quote: 'Cells have membranes.', blockOrdinal: 0 }]
        });

        expect((yield* service.materialVersion({ id })).inputs).toEqual([input]);
      })
    );
  }
);

test.server.stable(
  'quiz settings persist as request intent and reject changed settings',
  async ({ feature, expect, assert: assertions }) => {
    const { projects, materials, evidence } = await open(feature, assertions);
    const project = await projects.createProject({ name: 'Configured quizzes' });
    const doc = await evidence({ projectId: project.id, title: 'Evidence' });
    const quizConfig: typeof quizGenerationConfigSchema.Type = {
      questionCount: 2,
      choiceCount: 3,
      questionKind: 'choice',
      difficulty: 'challenging'
    };
    const request = {
      projectId: project.id,
      title: 'Quiz',
      autoTitle: true,
      kind: 'quiz' as const,
      inputs: [{ kind: 'page' as const, versionId: doc.version.id }],
      quizConfig
    };
    const once = (changed: Partial<typeof request>) =>
      materials.requestMaterialGenerationAttemptOnce({
        requestId: 'configured-quiz',
        generationEventId: 'configured-quiz',
        request: { ...request, ...changed }
      });

    await once({});
    expect(await materials.materialGeneration({ requestId: 'configured-quiz' })).toMatchObject({
      quizConfig,
      autoTitle: true
    });
    await expect(once({ autoTitle: false })).rejects.toMatchObject(invalid);
    await once({});

    for (const change of [
      { questionCount: 3 },
      { choiceCount: 4 },
      { questionKind: 'open' as const },
      { difficulty: 'easy' as const }
    ])
      await expect(once({ quizConfig: { ...quizConfig, ...change } })).rejects.toMatchObject(
        invalid
      );
  }
);

test.server.stable(
  'generation requests persist immutable published document inputs and an outbox event',
  async ({ feature, expect, assert: assertions }) => {
    const { projects, materials, evidence, generationEvents } = await open(feature, assertions);
    const project = await projects.createProject({ name: 'Generation' });
    const doc = await evidence({ projectId: project.id, title: 'Document' });
    const inputs = [{ kind: 'page' as const, versionId: doc.version.id }];
    const request = await materials.requestMaterialGeneration({
      projectId: project.id,
      title: ' Cards ',
      kind: 'flashcards',
      inputs
    });

    expect(request).toMatchObject({ title: 'Cards', inputs });
    expect(generationEvents()).toHaveLength(1);
  }
);

test.server.stable(
  'generation validation, rollback, RPC, and persistent snapshots',
  async ({ feature, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const { host, projects, materials, docs, evidence, count } = await open(feature, assert);
    const project = await projects.createProject({ name: 'One' });
    const other = await projects.createProject({ name: 'Two' });
    const doc = await evidence({ projectId: project.id, title: 'Doc' });
    const foreign = await evidence({ projectId: other.id, title: 'Foreign' });
    const draftOwner = await evidence({ projectId: project.id, title: 'Draft' });
    const save = () =>
      docs.save({
        pageId: draftOwner.id,
        expectedVersionId: draftOwner.version.id,
        key: crypto.randomUUID(),
        document: document()
      });

    await save();
    const draft = await docs.version({ id: (await save()).submittedVersionId });
    const archived = await evidence({ projectId: project.id, title: 'Archived' });

    await docs.archive({ id: archived.id, archived: true });
    const diagram = await materials.create({
      projectId: project.id,
      title: 'Diagram',
      content: { kind: 'flashcards', cards: [{ front: 'graph TD', back: 'Answer' }] }
    });
    const base = { projectId: project.id, title: 'Generated', kind: 'quiz' as const };
    const inputs = [{ kind: 'page' as const, versionId: doc.version.id }];

    for (const id of [foreign.version.id, draft.id, archived.version.id])
      await expect(
        materials.requestMaterialGeneration({ ...base, inputs: [{ kind: 'page', versionId: id }] })
      ).rejects.toMatchObject(invalid);

    const parse = Schema.decodeUnknownSync(requestMaterialGenerationInputSchema);

    for (const rejected of [
      [{ kind: 'material', versionId: diagram.version.id }],
      [...inputs, ...inputs],
      [],
      Array.from({ length: 21 }, (_, i) => ({ kind: 'page', versionId: BigInt(i + 1) }))
    ])
      assert.throws(() => parse({ ...base, inputs: rejected }));

    expect(count('material_generation_requests')).toBe(0);
    host.context.db.exec(
      "CREATE TRIGGER reject_generation_event BEFORE INSERT ON workflow_events WHEN new.type='MaterialGenerationRequested' BEGIN SELECT RAISE(ABORT, 'rejected'); END"
    );
    await expect(materials.requestMaterialGeneration({ ...base, inputs })).rejects.toBeDefined();
    expect(count('material_generation_requests')).toBe(0);
    expect(count('material_evidence_inputs')).toBe(0);
    host.context.db.exec('DROP TRIGGER reject_generation_event');
    const request = await host.run(
      Effect.scoped(
        Effect.flatMap(RpcTest.makeClient(MaterialsRpc, { flatten: true }), (client) =>
          client('materials.requestMaterialGeneration', { ...base, inputs, instruction: 'Focus' })
        )
      )
    );

    expect((await materials.materialGeneration({ requestId: request.id })).instruction).toBe(
      'Focus'
    );
    const event = decodedEvents(host.context).find((item) => item.eventId === request.id);

    assert.ok(event);
    expect(event).toStrictEqual({
      type: 'MaterialGenerationRequested',
      eventId: request.id,
      causationId: null,
      correlationId: request.id,
      inputVersion: 1,
      depth: 0,
      requestId: request.id,
      projectId: project.id,
      kind: 'quiz'
    });
    await docs.save({
      pageId: doc.id,
      expectedVersionId: doc.version.id,
      key: crypto.randomUUID(),
      document: document()
    });
    const otherRequest = await materials.requestMaterialGeneration({
      projectId: other.id,
      title: 'Other',
      kind: 'flashcards',
      inputs: [{ kind: 'page', versionId: foreign.version.id }]
    });

    assert.throws(() =>
      host.context.db.orm.run(sql`DELETE FROM page_versions WHERE id=${doc.version.id}`)
    );
    await host.reopen();
    const reopened = await host.use(Materials);
    const snapshot = await reopened.materialGeneration({ requestId: request.id });

    expect(snapshot.inputs).toStrictEqual(inputs);
    expect((await (await host.use(Pages)).version({ id: doc.version.id })).snapshotId).toBe(
      doc.version.snapshotId
    );
    host.context.db.orm.run(sql`DELETE FROM projects WHERE id=${snapshot.projectId}`);
    expect((await reopened.materialGeneration({ requestId: otherRequest.id })).id).toBe(
      otherRequest.id
    );
    expect(count('material_generation_requests')).toBe(2);
    expect(count('material_evidence_inputs')).toBe(2);
  }
);

test.server.stable(
  'caller-owned generation keys replay the same request and reject changed intent',
  async ({ feature, expect, assert: assertions }) => {
    const { projects, materials, evidence, count, generationEvents } = await open(
      feature,
      assertions
    );
    const project = await projects.createProject({ name: 'Replay' });
    const doc = await evidence({ projectId: project.id, title: 'Document' });
    const request = {
      projectId: project.id,
      title: 'Question',
      kind: 'quiz' as const,
      inputs: [{ kind: 'page' as const, versionId: doc.version.id }]
    };
    const first = await materials.requestMaterialGenerationAttemptOnce({
      requestId: 'slot-1',
      generationEventId: 'slot-1',
      request
    });

    expect(
      await materials.requestMaterialGenerationAttemptOnce({
        requestId: 'slot-1',
        generationEventId: 'slot-1',
        request
      })
    ).toStrictEqual(first);
    expect(count('material_generation_requests')).toBe(1);
    expect(generationEvents()).toHaveLength(1);
    await expect(
      materials.requestMaterialGenerationAttemptOnce({
        requestId: 'slot-1',
        generationEventId: 'slot-1',
        request: { ...request, title: 'Changed' }
      })
    ).rejects.toMatchObject(invalid);
  }
);

test.server.stable(
  'generation scopes retain tombstones and fence requests by project and intent',
  async ({ feature, expect, assert: assertions }) => {
    const { projects, materials, evidence, closeScope } = await open(feature, assertions);
    const project = await projects.createProject({ name: 'Scope' });
    const other = await projects.createProject({ name: 'Other' });
    const doc = await evidence({ projectId: project.id, title: 'Document' });
    const scope = { scopeId: 'epoch', projectId: project.id };
    const request = {
      projectId: project.id,
      title: 'Question',
      kind: 'quiz' as const,
      inputs: [{ kind: 'page' as const, versionId: doc.version.id }],
      scopeId: scope.scopeId,
      questionSpec: { count: 1 as const, kind: 'open' as const }
    };

    await materials.openGenerationScope(scope);
    await materials.openGenerationScope(scope);
    await materials.requestMaterialGenerationAttemptOnce({
      requestId: 'slot',
      generationEventId: 'slot',
      request
    });
    expect((await materials.materialGeneration({ requestId: 'slot' })).questionSpec?.kind).toBe(
      'open'
    );
    await expect(
      materials.requestMaterialGenerationAttemptOnce({
        requestId: 'slot',
        generationEventId: 'slot',
        request: { ...request, questionSpec: { count: 1, kind: 'choice' } }
      })
    ).rejects.toMatchObject(invalid);
    await expect(
      materials.openGenerationScope({ ...scope, projectId: other.id })
    ).rejects.toMatchObject(invalid);
    await closeScope(scope);
    await materials.openGenerationScope(scope);
    await expect(materials.materialGeneration({ requestId: 'slot' })).rejects.toMatchObject(
      invalid
    );
    await expect(
      materials.requestMaterialGenerationAttemptOnce({
        requestId: 'new',
        generationEventId: 'new',
        request
      })
    ).rejects.toMatchObject(invalid);
    await closeScope({ ...scope, scopeId: 'early' });
    await materials.openGenerationScope({ ...scope, scopeId: 'early' });
    await expect(
      materials.requestMaterialGenerationAttemptOnce({
        requestId: 'early-slot',
        generationEventId: 'early-slot',
        request: { ...request, scopeId: 'early' }
      })
    ).rejects.toMatchObject(invalid);
  }
);

test.server.stable(
  'explicit generation retries are idempotent and require active captured intent',
  async ({ feature, expect, assert: assertions }) => {
    const { projects, materials, evidence, generationEvents, closeScope } = await open(
      feature,
      assertions
    );
    const project = await projects.createProject({ name: 'Retry' });
    const doc = await evidence({ projectId: project.id, title: 'Document' });
    const request = {
      projectId: project.id,
      kind: 'quiz' as const,
      inputs: [{ kind: 'page' as const, versionId: doc.version.id }]
    };
    const retry = (requestId: string, retryId: string) =>
      materials.retryMaterialGenerationOnce({ requestId, retryId });

    await materials.openGenerationScope({ scopeId: 'scope', projectId: project.id });
    await materials.requestMaterialGenerationAttemptOnce({
      requestId: 'request',
      generationEventId: 'request',
      request: { ...request, title: 'Question', scopeId: 'scope' }
    });
    await retry('request', 'retry');
    await retry('request', 'retry');
    expect(generationEvents()).toHaveLength(2);
    expect(
      (await materials.materialGeneration({ requestId: 'request', eventId: 'retry' })).id
    ).toBe('request');
    await expect(
      materials.materialGeneration({ requestId: 'request', eventId: 'forged' })
    ).rejects.toMatchObject(invalid);
    await materials.requestMaterialGenerationAttemptOnce({
      requestId: 'other-request',
      generationEventId: 'other-request',
      request: { ...request, title: 'Other' }
    });
    await expect(retry('other-request', 'retry')).rejects.toMatchObject(invalid);
    await expect(retry('request', 'other-request')).rejects.toMatchObject(invalid);
    await closeScope({ scopeId: 'scope', projectId: project.id });
    await expect(retry('request', 'retry-2')).rejects.toMatchObject(invalid);
  }
);

test.server.stable(
  'active practice generations recover across reads and exclude cancelled and other subjects',
  async ({ feature, expect, assert: assertions }) => {
    const { host, projects, materials, evidence } = await open(feature, assertions);
    const project = await projects.createProject({ name: 'Practice' });
    const other = await projects.createProject({ name: 'Other' });
    const doc = await evidence({ projectId: project.id, title: 'Evidence' });
    const otherDoc = await evidence({ projectId: other.id, title: 'Other evidence' });
    const request = await materials.requestMaterialGeneration({
      projectId: project.id,
      title: 'Quiz',
      kind: 'quiz',
      inputs: [{ kind: 'page', versionId: doc.version.id }]
    });
    const otherRequest = await materials.requestMaterialGeneration({
      projectId: other.id,
      title: 'Cards',
      kind: 'flashcards',
      inputs: [{ kind: 'page', versionId: otherDoc.version.id }]
    });
    const active = async (projectId?: ProjectId) =>
      (await materials.activeMaterialGenerations(projectId ? { projectId } : {})).map((item) => ({
        id: item.id,
        errorKind: item.errorKind
      }));
    const ids = async (projectId?: ProjectId) =>
      (await active(projectId)).map((item) => item.id).sort();

    expect(await ids(project.id)).toEqual([request.id]);
    expect(await ids()).toEqual([request.id, otherRequest.id].sort());
    host.context.transaction(['workflows'], (tx) =>
      emitEvent(
        tx,
        {
          type: 'MaterialGenerationFailed',
          eventId: 'failed-practice-request',
          causationId: request.id,
          correlationId: request.id,
          inputVersion: 1,
          depth: 1,
          requestId: request.id,
          projectId: project.id,
          kind: 'quiz',
          generationEventId: request.id,
          errorKind: 'invalid_input'
        },
        Date.now()
      )
    );
    expect(await active(project.id)).toEqual([{ id: request.id, errorKind: 'invalid_input' }]);
    await materials.cancelMaterialGeneration({ requestId: request.id });
    expect(await active(project.id)).toEqual([]);
    expect(await ids()).toEqual([otherRequest.id]);
  }
);

test.server.stable(
  'accepts a captured notebook alongside a page and fences the exact authored evidence',
  async ({ feature, expect, assert: assertions }) => {
    const { projects, materials, notes, evidence, publish } = await open(feature, assertions);
    const project = await projects.createProject({ name: 'Cell biology' });
    const other = await projects.createProject({ name: 'Botany' });
    const note = await notes.createUntitledNote({ project: project.id });
    const message = await notes.postMessage({
      noteId: note.id,
      text: 'Original observation',
      requestReply: false
    });
    const input = await notes.captureStudyEvidence({ noteId: note.id, projectId: project.id });
    const page = await evidence({ projectId: project.id, title: 'Summary' });
    const request = {
      projectId: project.id,
      title: 'Mixed quiz',
      kind: 'quiz' as const,
      inputs: [input, { kind: 'page' as const, versionId: page.version.id }]
    };
    const queued = await materials.requestMaterialGeneration(request);

    expect(queued.inputs).toEqual(request.inputs);
    await notes.editMessage({ messageId: message.id, text: 'A later observation' });
    expect(
      (await materials.contentInput(input)).document.blocks.map((block) => block.text)
    ).toEqual(['Original observation']);
    await expect(
      materials.requestMaterialGeneration({ ...request, projectId: other.id, inputs: [input] })
    ).rejects.toMatchObject(invalid);
    await publish((service) =>
      Effect.gen(function* () {
        const id = yield* service.publishMaterialGeneration({
          requestId: queued.id,
          content: {
            kind: 'quiz',
            questions: [
              {
                kind: 'open',
                prompt: 'What was recorded?',
                referenceAnswer: 'Original observation',
                explanation: 'The original note records this observation. [1]'
              }
            ]
          },
          citations: [{ marker: 1n, input, quote: 'Original observation', blockOrdinal: 0 }]
        });

        expect((yield* service.materialVersion({ id })).inputs).toEqual(request.inputs);
        expect((yield* service.citations({ id, limit: 10 })).items[0]?.input).toEqual(input);
      })
    );
    await expect(notes.deleteNote(note.id)).rejects.toMatchObject({
      kind: 'invalid_input',
      resource: 'note_practice_evidence'
    });
    expect((await notes.note(note.id)).id).toBe(note.id);
  }
);
