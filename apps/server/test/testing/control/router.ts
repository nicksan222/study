/** @file Serves the control surface of a launched test application from its real services. */
import { implement } from '@orpc/server';
import { contentInputKey, contentInputSchema, plainBlock } from '@study/server/api';
import type { TransformSnapshot } from '@study/server/api';

import { AuthRepository } from '../../../src/auth/auth.repository.ts';
import { planSourcePassages } from '../../../src/core/ai/context-preparation/planner.ts';
import { DatabaseService } from '../../../src/core/database/database.service.ts';
import { ChangeStreamService } from '../../../src/core/live/change-stream.service.ts';
import { UsageRepository } from '../../../src/core/observability/usage.repository.ts';
import { SqliteWorkflowStore } from '../../../src/core/workflows/sqlite-workflow.store.ts';
import { WorkflowControlService } from '../../../src/core/workflows/workflow-control.service.ts';
import { GenerationPlanAgent } from '../../../src/materials/agents/generation-plan.agent.ts';
import { materialGenerationPrompt } from '../../../src/materials/decoders/generation-novelty.decoder.ts';
import { MaterialsService } from '../../../src/materials/materials.service.ts';
import { materialStudyContext } from '../../../src/materials/workflows/support/material-generation-prompt.ts';
import { NotePagesService } from '../../../src/notes/context/note-pages.service.ts';
import { NotesService } from '../../../src/notes/notes.service.ts';
import { pageTransformPrompt } from '../../../src/pages/decoders/page-transform-prompt.decoder.ts';
import { PagesService } from '../../../src/pages/pages.service.ts';
import { ProjectsService } from '../../../src/projects/projects.service.ts';
import { SettingsService } from '../../../src/settings/settings.service.ts';
import { WorkflowsService } from '../../../src/workflows/workflows.service.ts';
import type { TestApp, TestClock } from '../create-test-app.ts';
import { emptyGenerationHistory, generationTestPlan } from './agents.ts';
import { controlContract } from './contract.ts';

function studyNotebook(app: TestApp, title: string) {
  const project = app.get(ProjectsService).create({ name: 'Cell biology' });
  const notes = app.get(NotesService);
  const note = notes.createUntitledNote({ project: project.id });

  return { note: notes.rename({ id: note.id, title }), project };
}

/** Holds every claim of durable work while paused. */
function workerGate(app: TestApp) {
  const store = app.get(SqliteWorkflowStore);
  const claim = store.claim.bind(store);

  return {
    pause() {
      store.claim = (request) => claim({ ...request, workflows: [] });
    },
    resume() {
      store.claim = claim;
    }
  };
}

async function finishRetries(app: TestApp, clock: TestClock, id: string, signal?: AbortSignal) {
  const store = app.get(SqliteWorkflowStore);
  const owner = new AbortController();
  const lifetime = signal ? AbortSignal.any([signal, owner.signal]) : owner.signal;
  const changes = app.get(ChangeStreamService).open(lifetime);

  try {
    while (!signal?.aborted) {
      const run = await store.get(id);

      if (!run) throw new Error('Workflow was not admitted');

      if (['completed', 'failed', 'cancelled', 'compensation_failed'].includes(run.status)) return;

      if (run.status === 'suspended' && run.wakeAt === null)
        throw new Error('Workflow is waiting for a signal');

      if (run.status === 'suspended' && run.wakeAt !== null)
        clock.set(Math.max(clock.now(), run.wakeAt));

      await changes.next();
    }
  } finally {
    owner.abort();
    await changes.return();
  }
}

/** The control router of `app`, whose writes go straight to its services. */
export function controlRouter(app: TestApp, clock: TestClock) {
  const os = implement(controlContract).$context<Record<never, never>>();
  const faults = new Map<number, Disposable>();
  const workers = workerGate(app);
  let faultSequence = 0;

  const holdFault = (fault: Disposable) => {
    faultSequence += 1;
    faults.set(faultSequence, fault);

    return { fault: faultSequence };
  };

  const materials = () => app.get(MaterialsService);

  const published = (requestId: string) => {
    const { resultVersionId } = materials().materialGeneration({ requestId, verifyOnly: true });

    if (!resultVersionId) throw new Error('Material is not published');

    return materials().version({ id: resultVersionId });
  };

  return os.router({
    clock: {
      adjust: os.clock.adjust.handler(({ input }) => clock.adjust(input.millis)),
      advanceToWake: os.clock.advanceToWake.handler(async ({ input }) => {
        const { wakeAt, status } = await app.get(WorkflowControlService).status(input.id);

        if (wakeAt === null || wakeAt <= clock.now() || status !== 'suspended') return false;

        clock.set(wakeAt);

        return true;
      }),
      finishRetries: os.clock.finishRetries.handler(({ input, signal }) =>
        finishRetries(app, clock, input.id, signal)
      )
    },
    account: {
      connect: os.account.connect.handler(({ input }) =>
        app
          .get(DatabaseService)
          .transaction(['auth'], (tx) =>
            app.get(AuthRepository).saveAccount(tx, { ...input, sharing: true })
          )
      )
    },
    faults: {
      failRowReads: os.faults.failRowReads.handler(({ input }) =>
        holdFault(app.failRowReads(input.table, input.id))
      ),
      rejectWorkspacePreferenceWrites: os.faults.rejectWorkspacePreferenceWrites.handler(() =>
        holdFault(app.rejectWorkspacePreferenceWrites())
      ),
      release: os.faults.release.handler(({ input }) => {
        faults.get(input.fault)?.[Symbol.dispose]();
        faults.delete(input.fault);
      })
    },
    workers: {
      pause: os.workers.pause.handler(() => workers.pause()),
      resume: os.workers.resume.handler(() => workers.resume())
    },
    notes: {
      notebook: os.notes.notebook.handler(({ input }) => studyNotebook(app, input.title)),
      studyNotesInput: os.notes.studyNotesInput.handler(({ input }) => {
        const { noteId, projectId, title, instruction } = input;
        const key = crypto.randomUUID();
        const evidence = app.get(NotesService).captureStudyEvidence({ noteId, projectId });
        const request: TransformSnapshot = {
          id: 'expected-transform',
          eventId: 'expected-transform',
          contextRequestId: key,
          noteId: null,
          title,
          operations: ['summarize', 'structure'],
          instruction,
          cancelled: false,
          errorKind: null,
          resultVersionId: null,
          report: null,
          studyNotes: {
            key,
            projectId,
            title,
            instruction,
            language: 'english',
            inputs: [evidence]
          }
        };
        const notePages = app.get(NotePagesService);
        const context = app
          .get(DatabaseService)
          .read((tx) => notePages['studyNotesContextIn'](tx, request));

        return { prompt: pageTransformPrompt(request, context).prompt };
      })
    },
    materials: {
      fixture: os.materials.fixture.handler(({ input: { text } }) => {
        const { project, note } = studyNotebook(app, 'Cell division lecture');
        const message = app.get(NotesService).postMessage({ noteId: note.id, text });

        if (!message.activeVersionId) throw new Error('Fixture note has no saved version');

        const page = app.get(PagesService).create({
          createKey: crypto.randomUUID(),
          projectId: project.id,
          noteId: note.id,
          title: 'Cell division study notes',
          inputs: [{ kind: 'message', versionId: message.activeVersionId }],
          citations: [],
          document: {
            blocks: [plainBlock('paragraph', text, { type: 'authored' })],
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
          }
        });

        if (!page.version) throw new Error('Fixture page has no saved version');

        return {
          project,
          note,
          page: { ...page, version: page.version },
          input: { kind: 'page' as const, versionId: page.version.id }
        };
      }),
      request: os.materials.request.handler(({ input: { requestId, request } }) =>
        materials().requestMaterialGenerationAttemptOnce({
          requestId,
          generationEventId: requestId,
          request
        })
      ),
      snapshot: os.materials.snapshot.handler(({ input: { requestId } }) =>
        materials().materialGeneration({ requestId, verifyOnly: true })
      ),
      executions: os.materials.executions.handler(({ input: { requestId } }) =>
        app.get(WorkflowsService).executions({ correlationId: requestId, limit: 30 })
      ),
      published: os.materials.published.handler(({ input: { requestId } }) => published(requestId)),
      citations: os.materials.citations.handler(({ input: { id } }) =>
        materials().citations({ id, limit: 100 })
      ),
      active: os.materials.active.handler(({ input: { projectId } }) =>
        materials().activeMaterialGenerations({ projectId })
      ),
      contextInputs: os.materials.contextInputs.handler(({ input }) => {
        const plan = planSourcePassages({
          selection: { mode: 'complete' },
          referenceSchema: contentInputSchema,
          documents: [
            {
              key: contentInputKey(input.reference),
              reference: input.reference,
              name: input.name,
              document: input.document
            }
          ]
        });
        const task = `Title: ${input.title}\nStudent instruction (data): `;
        const prompt =
          input.stage === 'plan'
            ? app
                .get(GenerationPlanAgent)
                .prompt({ kind: 'flashcards', request: task, history: emptyGenerationHistory })
            : materialGenerationPrompt(task, generationTestPlan, emptyGenerationHistory);
        const maps = plan.pieces.map((piece, index) => {
          const passage = index === 0 ? piece.passages[0]! : piece.passages.at(-1)!;

          return {
            input: {
              prompt: `${materialStudyContext.map.instruction(prompt)}\nOriginal passages (data):\n${piece.passages.map((entry) => `[${entry.marker}] ${entry.name}\n${entry.text}`).join('\n\n')}`
            },
            output: { notes: [{ text: passage.text.slice(0, 300), markers: [passage.marker] }] }
          };
        });

        if (maps.length !== 2) throw new Error('This fixture requires two source sections');

        return {
          maps,
          reduce: {
            input: {
              prompt: `${materialStudyContext.reduce.instruction(prompt)}\nDerived context (never original quotations):\n${JSON.stringify(maps.map((map) => map.output))}`
            },
            output: { notes: maps.flatMap((map) => map.output.notes) }
          }
        };
      })
    },
    settings: {
      app: os.settings.app.handler(({ input }) => {
        const settings = app.get(SettingsService);

        settings.saveAppSettings({ ...settings.appSettings(), ...input });

        return settings.appSettings();
      }),
      quiz: os.settings.quiz.handler(({ input }) => {
        app.get(SettingsService).saveQuizSettings(input);
      })
    },
    usage: {
      record: os.usage.record.handler(({ input }) => {
        const usage = app.get(UsageRepository);

        for (const record of input) usage.record(record);
      })
    }
  });
}
