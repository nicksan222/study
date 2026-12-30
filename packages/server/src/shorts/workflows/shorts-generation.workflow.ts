/** @file Plans and writes the shorts of one request, then publishes them to be drawn. */

import { Logger } from '@nestjs/common';
import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner, WorkflowStepContext } from '@nestjs/workflows';
import { agentRunIdSchema, sourceIdSchema, StudyError } from '@study/server/api';
import { z } from 'zod';

import type { ContextOptions } from '#core/ai';
import { eventOf, StartsOn } from '#core/outbox';
import type { OutboxEventOf, OutboxInput } from '#core/outbox';
import {
  AgentProgressService,
  exhausted,
  outcome,
  parseStored,
  settled,
  stringify
} from '#core/workflows';
import type { StepOutcome, StepRun } from '#core/workflows';

import { shortLanguageSchema } from '../entities/short.entity.ts';
import type { ShortLanguage, ShortRequest } from '../entities/short.entity.ts';
import * as shortErrors from '../errors.ts';
import { ShortPublicationService } from '../short-publication.service.ts';
import { ShortWorkService } from '../short-work.service.ts';
import { ShortWritingService } from '../short-writing.service.ts';
import type { RequestClaim, ShortScript, WritingMaterial } from '../shorts.service.types.ts';
import type { ShortPicture } from '../support/short-picture.ts';
import type { RejectedScript, ShortTopic } from '../support/short-writing.ts';

/** How often a writer may correct a script that cannot be drawn. */
const SCRIPT_ATTEMPTS = 3;

/** What a run settles before anything is written, so that changing a setting does not mix shorts. */
const beginningSchema = z.object({
  language: shortLanguageSchema,
  pictures: z.array(
    z.object({
      id: sourceIdSchema,
      description: z.string(),
      mime: z.string(),
      bytes: z.number()
    })
  )
});

/** What every step of a run works on. */
interface Run {
  readonly ctx: WorkflowContext;
  readonly claim: RequestClaim;
  readonly request: ShortRequest;
  readonly language: ShortLanguage;
  readonly pictures: readonly ShortPicture[];
  readonly material: WritingMaterial;
}

@StartsOn('ShortsRequested', { subscription: 'shorts/generation', emits: ['ShortRenderRequested'] })
@Workflow('shorts.generation')
export class ShortsGenerationWorkflow implements WorkflowRunner<OutboxInput, void> {
  private readonly logger = new Logger(ShortsGenerationWorkflow.name);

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
    const begun = await ctx
      .step('begin', async ({ signal }) =>
        outcome(
          async () =>
            stringify({
              language: await this.writing.language(),
              pictures: await this.writing.pictures(request.inputs)
            }),
          signal
        )
      )
      .catch(exhausted);

    if (!begun.ok) return begun;

    const material = await this.material(ctx, claim, request);

    if (!material.ok) return material;

    const run: Run = {
      ctx,
      claim,
      request,
      ...parseStored(beginningSchema, begun.value),
      material: material.value
    };
    const plan = await ctx
      .step(
        'plan',
        this.traced(run, 'plan', 'plan', async (step) =>
          this.writing.plan({ ...this.work(run), run: step })
        )
      )
      .catch(exhausted);

    if (!plan.ok) return plan;

    return this.writeAndPublish(run, plan.value);
  }

  /** One short that could not be written should not cost the student the others. */
  private async writeAndPublish(
    run: Run,
    topics: readonly ShortTopic[]
  ): Promise<StepOutcome<void>> {
    const written = await Promise.all(
      topics.map(async (topic, index) => this.script(run, topic, index + 1))
    );
    const scripts = written.flatMap((script) => (script.ok ? [script.value] : []));
    const failures = written.filter((script) => !script.ok);

    if (failures.length)
      this.logger.warn(
        `${failures.length} of ${topics.length} shorts could not be written: ${failures.map(({ kind }) => kind).join(', ')}`
      );

    return scripts.length || !failures[0] ? this.publish(run, scripts) : failures[0];
  }

  /**
   * Condenses the material in steps of its own, so that a run that is resumed or whose writer is
   * asked again does not pay for the same notes twice.
   */
  private async material(
    ctx: WorkflowContext,
    claim: RequestClaim,
    request: ShortRequest
  ): Promise<StepOutcome<WritingMaterial>> {
    // The preparation keeps this object, and its agents report to the step that is in progress.
    const current: Partial<StepRun> = {};
    const steps: NonNullable<ContextOptions<string>['steps']> = {
      step: async (name, schema, execute) => {
        const work = this.traced({ ctx, request }, name, 'prepare', async (step) => {
          Object.assign(current, step);

          return stringify(await execute());
        });

        const result: StepOutcome<string> = await ctx.step(name, work).catch(exhausted);

        return parseStored(schema, settled(result));
      }
    };

    try {
      const value = await this.writing.material(request, {
        steps,
        run: current,
        preflight: this.preflight(claim)
      });

      return { ok: true, value };
    } catch (error) {
      if (!(error instanceof StudyError)) throw error;

      return { ok: false, kind: error.kind, message: error.message };
    }
  }

  /** Writes one short, telling its writer what to fix until the script can be drawn. */
  private async script(
    run: Run,
    topic: ShortTopic,
    number: number
  ): Promise<StepOutcome<ShortScript>> {
    let rejected: RejectedScript | undefined;

    for (let attempt = 1; attempt <= SCRIPT_ATTEMPTS; attempt += 1) {
      const earlier = rejected;
      const name = `script-${number}-${attempt}`;
      const written = await run.ctx
        .step(
          name,
          this.traced(run, name, 'draft', async (step) =>
            this.writing.script(topic, earlier, { ...this.work(run), run: step })
          )
        )
        .catch(exhausted);

      if (!written.ok) return written;

      if (written.value.script) return { ok: true, value: written.value.script };

      rejected = written.value.rejected;
    }

    return {
      ok: false,
      kind: 'model_unavailable',
      message: `No usable script: ${rejected?.problems ?? ''}`
    };
  }

  private async publish(
    { ctx, claim, request, language, pictures }: Run,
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
                language,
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
    { ctx, request }: Pick<Run, 'ctx' | 'request'>,
    name: string,
    purpose: 'prepare' | 'plan' | 'draft',
    work: (run: StepRun) => Promise<T>
  ) {
    return async ({ attempt, signal }: WorkflowStepContext): Promise<StepOutcome<T>> =>
      outcome(
        async () =>
          this.running.run([request.id], signal, async (stoppable) =>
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

  private work({ claim, request, language, pictures, material }: Run) {
    return { request, language, pictures, material, preflight: this.preflight(claim) };
  }

  /** Stops writing once the request was deleted or asked for again. */
  private preflight(claim: RequestClaim) {
    return async () => {
      if (!(await this.publication.request(claim))) throw shortErrors.notFound();
    };
  }
}

function rootRunId(ctx: WorkflowContext) {
  return agentRunIdSchema.parse(`${ctx.workflowId}:shorts`);
}
