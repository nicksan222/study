/** @file Plans and writes the shorts of one request, then publishes them to be drawn. */

import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner, WorkflowStepContext } from '@nestjs/workflows';
import { agentRunIdSchema, sourceIdSchema } from '@study/server/api';
import { z } from 'zod';

import { eventOf, StartsOn } from '#core/outbox';
import type { OutboxEventOf, OutboxInput } from '#core/outbox';
import { AgentProgressService, exhausted, outcome, parseStored, stringify } from '#core/workflows';
import type { StepOutcome, StepRun } from '#core/workflows';

import type { ShortRequest } from '../entities/short.entity.ts';
import * as shortErrors from '../errors.ts';
import { ShortPublicationService } from '../short-publication.service.ts';
import { ShortWorkService } from '../short-work.service.ts';
import { ShortWritingService } from '../short-writing.service.ts';
import type { RequestClaim, ShortScript } from '../shorts.service.types.ts';
import type { ShortPicture } from '../support/short-picture.ts';
import type { ShortTopic } from '../support/short-writing.ts';

/** How often a writer may correct a script that cannot be drawn. */
const SCRIPT_ATTEMPTS = 3;

const picturesSchema = z.array(z.object({ id: sourceIdSchema, description: z.string() }));

/** What every step of a run works on. */
interface Run {
  readonly ctx: WorkflowContext;
  readonly claim: RequestClaim;
  readonly request: ShortRequest;
  readonly pictures: readonly ShortPicture[];
}

@StartsOn('ShortsRequested', { subscription: 'shorts/generation', emits: ['ShortRenderRequested'] })
@Workflow('shorts.generation')
export class ShortsGenerationWorkflow implements WorkflowRunner<OutboxInput, void> {
  constructor(
    private readonly writing: ShortWritingService,
    private readonly publication: ShortPublicationService,
    private readonly progress: AgentProgressService,
    private readonly running: ShortWorkService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<void> {
    const event = eventOf(input) as OutboxEventOf<'ShortsRequested'>;
    const claim = { id: event.requestId, eventId: event.eventId };
    const request = await this.publication.request(claim);

    if (!request) return;

    await this.progress.traceProcedure(
      { instanceId: ctx.workflowId, step: 'shorts', attempt: 1 },
      {
        runId: rootRunId(ctx),
        purpose: 'procedure',
        inputSummary: { inputs: request.inputs.length }
      },
      async () => this.generateAndReport(ctx, claim, request)
    );
  }

  private async generateAndReport(
    ctx: WorkflowContext,
    claim: RequestClaim,
    request: ShortRequest
  ) {
    const result = await this.generate(ctx, claim, request);

    if (result.ok) return;

    await ctx.step('record-failure', async ({ attempt }) =>
      this.publication.failRequest(claim, result.kind, {
        instanceId: ctx.workflowId,
        step: 'record-failure',
        attempt
      })
    );

    throw shortErrors.fromFailure(result.kind, result.message);
  }

  private async generate(
    ctx: WorkflowContext,
    claim: RequestClaim,
    request: ShortRequest
  ): Promise<StepOutcome<void>> {
    const found = await ctx
      .step('pictures', async ({ signal }) =>
        outcome(async () => stringify(await this.writing.pictures(request.inputs)), signal)
      )
      .catch(exhausted);

    if (!found.ok) return found;

    const run = { ctx, claim, request, pictures: parseStored(picturesSchema, found.value) };
    const plan = await ctx
      .step(
        'plan',
        this.traced(run, 'plan', 'plan', async (step) =>
          this.writing.plan({ ...this.work(run), run: step })
        )
      )
      .catch(exhausted);

    if (!plan.ok) return plan;

    const written = await Promise.all(
      plan.value.map(async (topic, index) => this.script(run, topic, index + 1))
    );
    const scripts = written.flatMap((script) => (script.ok ? [script.value] : []));
    const failure = written.find((script) => !script.ok);

    // One short that could not be written should not cost the student the others.
    return scripts.length || !failure ? this.publish(run, scripts) : failure;
  }

  /** Writes one short, telling its writer what to fix until the script can be drawn. */
  private async script(
    run: Run,
    topic: ShortTopic,
    number: number
  ): Promise<StepOutcome<ShortScript>> {
    let problems = '';

    for (let attempt = 1; attempt <= SCRIPT_ATTEMPTS; attempt += 1) {
      const feedback = problems;
      const name = `script-${number}-${attempt}`;
      const written = await run.ctx
        .step(
          name,
          this.traced(run, name, 'draft', async (step) =>
            this.writing.script(topic, feedback, { ...this.work(run), run: step })
          )
        )
        .catch(exhausted);

      if (!written.ok) return written;

      if (written.value.script) return { ok: true, value: written.value.script };

      problems = written.value.problems ?? '';
    }

    return { ok: false, kind: 'model_unavailable', message: `No usable script: ${problems}` };
  }

  private async publish(
    { ctx, claim, request, pictures }: Run,
    scripts: readonly ShortScript[]
  ): Promise<StepOutcome<void>> {
    return ctx
      .step('publish', async ({ attempt, signal }) =>
        outcome(
          async () =>
            this.publication.publish(
              {
                requestId: request.id,
                style: request.style,
                language: await this.writing.language(),
                pictures: pictures.map(({ id }) => id),
                scripts
              },
              claim.eventId,
              { instanceId: ctx.workflowId, step: 'publish', attempt }
            ),
          signal
        )
      )
      .catch(exhausted);
  }

  /** The body of a model step: its work, shown in the run's progress and safe to retry. */
  private traced<T>(
    { ctx, request }: Run,
    name: string,
    purpose: 'plan' | 'draft',
    work: (run: StepRun) => Promise<T>
  ) {
    return async ({ attempt, signal }: WorkflowStepContext): Promise<StepOutcome<T>> =>
      outcome(
        async () =>
          this.running.run(request.id, signal, async (stoppable) =>
            this.progress.traceStep(
              { instanceId: ctx.workflowId, step: name, attempt },
              stoppable,
              { parentRunId: rootRunId(ctx), purpose },
              work
            )
          ),
        signal
      );
  }

  private work({ claim, request, pictures }: Run) {
    return {
      request,
      pictures,
      preflight: async () => {
        if (!(await this.publication.request(claim))) throw shortErrors.notFound();
      }
    };
  }
}

function rootRunId(ctx: WorkflowContext) {
  return agentRunIdSchema.parse(`${ctx.workflowId}:shorts`);
}
