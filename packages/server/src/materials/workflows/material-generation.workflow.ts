/** @file Generates a cited quiz or flashcard set for a material request and publishes it. */

import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner, WorkflowStepContext } from '@nestjs/workflows';
import { agentRunIdSchema, blockIdSchema } from '@study/server/api';
import { z } from 'zod';

import { AgentRunner, ContextPreparationService } from '#core/ai';
import type { AgentRunOptions } from '#core/ai/agent-runner.service';
import type { PreparedContext } from '#core/ai/context-preparation/context-preparation.service';
import { eventOf, StartsOn } from '#core/outbox/outbox.decorators';
import type { OutboxEventOf, OutboxInput } from '#core/outbox/outbox.decorators';
import { AgentProgressService } from '#core/workflows/agent-progress.service';
import { parseStored, stringify } from '#core/workflows/schema-json.service';
import { exhausted, outcome } from '#core/workflows/workflow-engine.module';
import type { StepOutcome } from '#core/workflows/workflow-engine.module';

import { StudyError } from '../../api/errors.ts';
import { contentInputKey } from '../../api/inputs.ts';
import type { ContentInput } from '../../api/inputs.ts';
import { FlashcardsTitledAgent } from '../agents/flashcards-titled.agent.ts';
import { FlashcardsAgent } from '../agents/flashcards.agent.ts';
import { GenerationPlanAgent } from '../agents/generation-plan.agent.ts';
import { NoveltyReviewAgent } from '../agents/novelty-review.agent.ts';
import { QuizTitledAgent } from '../agents/quiz-titled.agent.ts';
import { QuizAgent } from '../agents/quiz.agent.ts';
import {
  duplicateMaterialItems,
  materialGenerationPrompt,
  materialRepairFeedback
} from '../decoders/generation-novelty.decoder.ts';
import { assertQuestionSpec, assertQuizConfig } from '../decoders/question-spec.decoder.ts';
import type { MaterialContentInput } from '../entities/material-content.entity.ts';
import { materialGenerationPublicationSchema } from '../entities/material-generation.entity.ts';
import type {
  MaterialGenerationPublication,
  MaterialGenerationSnapshot
} from '../entities/material-generation.entity.ts';
import * as featureErrors from '../errors.ts';
import { materialGenerationHistoryReferencesSchema } from '../generation/dto/material-generation-model.dto.ts';
import type {
  MaterialGenerationHistoryReferences,
  MaterialGenerationPlan
} from '../generation/dto/material-generation-model.dto.ts';
import { materialGenerationWorkflowName, MaterialsService } from '../materials.service.ts';
import {
  materialGenerationTask,
  materialStudyContext
} from './support/material-generation-prompt.ts';

type RunProgress = Pick<AgentRunOptions, 'signal' | 'attempt' | 'observe' | 'purpose'>;

type GenerationRequested = OutboxEventOf<'MaterialGenerationRequested'>;

/** Whether `event` is the original, unchained request for exactly this stored generation. */
function identifiesGeneration(event: GenerationRequested, request: MaterialGenerationSnapshot) {
  return (
    event.causationId === null &&
    event.correlationId === event.requestId &&
    event.inputVersion === 1 &&
    event.depth === 0 &&
    request.id === event.requestId &&
    request.projectId === event.projectId &&
    request.kind === event.kind
  );
}

/** Evidence references are input keys so prepared plans stay plain JSON. */
const inputKeySchema = z.string().min(1);

function citedInput(inputs: readonly ContentInput[], key: string): ContentInput {
  const input = inputs.find((candidate) => contentInputKey(candidate) === key);

  if (input === undefined) throw featureErrors.invalidInput('Citation names an unknown input');

  return input;
}

function itemCount(content: MaterialContentInput): number {
  return content.kind === 'quiz' ? content.questions.length : content.cards.length;
}

/** Candidates that repeat recent exercises are repaired at most once before the request fails. */
const candidateAttempts = 2;

/**
 * Plans coverage against recent exercises, writes a cited candidate, reviews its novelty and
 * publishes it while the request is still active. Every stage checks the request first, so a
 * cancelled or completed request stops before any further model call. A failure is recorded on
 * the request before the run fails.
 */
@StartsOn('MaterialGenerationRequested', {
  subscription: 'materials/generation',
  emits: ['MaterialPublished', 'MaterialGenerationFailed']
})
@Workflow(materialGenerationWorkflowName)
export class MaterialGenerationWorkflow implements WorkflowRunner<OutboxInput, string> {
  constructor(
    private readonly materials: MaterialsService,
    private readonly agents: AgentRunner,
    private readonly context: ContextPreparationService,
    private readonly progress: AgentProgressService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<string> {
    const event = eventOf(input) as GenerationRequested;
    const request = await this.materials.materialGeneration({
      requestId: event.requestId,
      eventId: event.eventId,
      verifyOnly: true
    });

    if (!identifiesGeneration(event, request))
      throw featureErrors.invalidInput('Material generation event identity mismatch');

    return this.progress.traceProcedure(
      { instanceId: ctx.workflowId, step: 'material', attempt: 1 },
      {
        runId: this.rootRunId(ctx),
        purpose: 'material',
        inputSummary: { kind: request.kind, sources: request.inputs.length }
      },
      () => this.generateAndReport(ctx, request, event.eventId)
    );
  }

  private async generateAndReport(
    ctx: WorkflowContext,
    request: MaterialGenerationSnapshot,
    eventId: string
  ): Promise<string> {
    if (request.resultVersionId !== null) return String(request.resultVersionId);

    const result = await this.generate(ctx, request, eventId);

    if (result.ok) return result.value;

    await ctx.step('record-failure', async ({ attempt }) => {
      await this.materials.notifyMaterialGenerationFailed(
        {
          requestId: request.id,
          generationEventId: eventId,
          errorKind: result.kind
        },
        { instanceId: ctx.workflowId, step: 'record-failure', attempt }
      );
    });

    throw featureErrors.fromFailure(result.kind, result.message);
  }

  private rootRunId(ctx: WorkflowContext) {
    return agentRunIdSchema.parse(`${ctx.workflowId}:material`);
  }

  private async generate(
    ctx: WorkflowContext,
    request: MaterialGenerationSnapshot,
    eventId: string
  ): Promise<StepOutcome<string>> {
    const preflight = async () => {
      const current = await this.materials.materialGeneration({ requestId: request.id, eventId });

      if (current.resultVersionId !== null)
        throw featureErrors.invalidInput('Generation already completed');
    };
    const task = materialGenerationTask(request);
    // Journaled results are JSON, so values with bigints travel as stored text.
    const stored = await ctx
      .step('history', (step) =>
        outcome(() => this.history(ctx, request.id, preflight, step), step.signal)
      )
      .catch(exhausted);

    if (!stored.ok) return stored;

    const snapshot = parseStored(materialGenerationHistoryReferencesSchema, stored.value);
    const plan = await ctx
      .step('plan', (step) =>
        outcome(
          () =>
            this.traceStep(ctx, 'plan', step, 'plan', { sources: request.inputs.length }, (run) =>
              this.plan(request, task, snapshot, preflight, run)
            ),
          step.signal
        )
      )
      .catch(exhausted);

    if (!plan.ok) return plan;

    let feedback = '';

    for (let attempt = 0; attempt < candidateAttempts; attempt++) {
      const candidateStep = `candidate-${attempt}`;
      const noveltyStep = `novelty-${attempt}`;
      const written = await ctx
        .step(candidateStep, (step) =>
          outcome(
            async () =>
              stringify(
                await this.traceStep(
                  ctx,
                  candidateStep,
                  step,
                  'draft',
                  { sources: request.inputs.length, candidate: attempt + 1 },
                  (run) =>
                    this.candidate(
                      { request, eventId, task, snapshot, plan: plan.value, feedback, attempt },
                      preflight,
                      { ...run, purpose: request.kind }
                    )
                )
              ),
            step.signal
          )
        )
        .catch(exhausted);

      if (!written.ok) return written;

      const publication = parseStored(materialGenerationPublicationSchema, written.value);
      const review = await ctx
        .step(noveltyStep, (step) =>
          outcome(
            () =>
              this.traceStep(
                ctx,
                noveltyStep,
                step,
                'novelty',
                { items: itemCount(publication.content), candidate: attempt + 1 },
                (run) => this.review(request.id, snapshot, publication.content, preflight, run)
              ),
            step.signal
          )
        )
        .catch(exhausted);

      if (!review.ok) return review;

      if (review.value === null)
        return ctx
          .step('publish', (step) =>
            outcome(
              () =>
                this.progress.traceProcedure(
                  { instanceId: ctx.workflowId, step: 'publish', attempt: step.attempt },
                  {
                    runId: agentRunIdSchema.parse(`${ctx.workflowId}:publish:${step.attempt}`),
                    parentRunId: this.rootRunId(ctx),
                    purpose: 'publish',
                    outputSummary: (versionId: string) => ({ versionId })
                  },
                  async () =>
                    String(
                      await this.materials.publishMaterialGeneration(publication, {
                        instanceId: ctx.workflowId,
                        step: 'publish',
                        attempt: step.attempt
                      })
                    )
                ),
              step.signal
            )
          )
          .catch(exhausted);

      feedback = review.value;
    }

    return {
      ok: false,
      kind: 'not_enough',
      message: 'Unable to generate sufficiently distinct learning material'
    };
  }

  private async history(
    ctx: WorkflowContext,
    requestId: string,
    preflight: () => Promise<void>,
    step: WorkflowStepContext
  ): Promise<string> {
    const history = await this.progress.traceProcedure(
      { instanceId: ctx.workflowId, step: 'history', attempt: step.attempt },
      {
        runId: agentRunIdSchema.parse(`${ctx.workflowId}:history:${step.attempt}`),
        parentRunId: this.rootRunId(ctx),
        purpose: 'history',
        outputSummary: ({ versions, limited }: MaterialGenerationHistoryReferences) => ({
          versions: versions.length,
          limited
        })
      },
      async () => {
        await preflight();
        const { items, limited } = await this.materials.materialGenerationHistory({ requestId });

        return { versions: [...new Set(items.map(({ versionId }) => versionId))], limited };
      }
    );

    return stringify(history);
  }

  private traceStep<T>(
    ctx: WorkflowContext,
    name: string,
    { signal, attempt }: WorkflowStepContext,
    purpose: 'plan' | 'draft' | 'novelty',
    inputSummary: Record<string, number>,
    work: (run: RunProgress) => Promise<T>
  ): Promise<T> {
    const owner = { instanceId: ctx.workflowId, step: name, attempt };
    const runId = agentRunIdSchema.parse(`${ctx.workflowId}:${name}:${attempt}`);

    return this.progress.traceProcedure(
      owner,
      { runId, parentRunId: this.rootRunId(ctx), purpose, inputSummary },
      () =>
        work({
          signal,
          attempt,
          purpose,
          observe: async (event) =>
            this.progress.observe(owner, {
              ...event,
              ...(event.trace && !event.trace.parentRunId
                ? { trace: { ...event.trace, parentRunId: runId } }
                : {})
            })
        })
    );
  }

  private prepare(
    request: MaterialGenerationSnapshot,
    task: string,
    scope: string,
    preflight: () => Promise<void>,
    run: RunProgress
  ): Promise<PreparedContext<string>> {
    return this.context.prepare(materialStudyContext, task, {
      scope,
      preflight,
      run: { ...run, purpose: 'prepare' },
      sources: {
        referenceSchema: inputKeySchema,
        documents: request.inputs.map((input) => ({
          key: contentInputKey(input),
          reference: contentInputKey(input),
          load: async () => this.materials.contentInput(input)
        }))
      }
    });
  }

  private async plan(
    request: MaterialGenerationSnapshot,
    task: string,
    snapshot: MaterialGenerationHistoryReferences,
    preflight: () => Promise<void>,
    run: RunProgress
  ): Promise<MaterialGenerationPlan> {
    await preflight();
    const history = await this.materials.materialGenerationHistory({
      requestId: request.id,
      snapshot
    });
    const agent = this.agents.agent(GenerationPlanAgent);
    const input = { kind: request.kind, request: task, history };
    const prepared = await this.prepare(
      request,
      agent.prompt(input),
      'material-generation-plan-v1',
      preflight,
      run
    );
    const plan = (await this.agents.runAgent(agent, input, {
      ...run,
      maxSteps: 3,
      maxRetries: 0,
      recordInput: false,
      prompt: prepared.prompt,
      searchSources: prepared.search
    })) as MaterialGenerationPlan;

    await preflight();

    return plan;
  }

  private async candidate(
    value: {
      readonly request: MaterialGenerationSnapshot;
      readonly eventId: string;
      readonly task: string;
      readonly snapshot: MaterialGenerationHistoryReferences;
      readonly plan: MaterialGenerationPlan;
      readonly feedback: string;
      readonly attempt: number;
    },
    preflight: () => Promise<void>,
    run: RunProgress
  ): Promise<MaterialGenerationPublication> {
    const { request } = value;

    await preflight();
    const history = await this.materials.materialGenerationHistory({
      requestId: request.id,
      snapshot: value.snapshot
    });
    const prompt = materialGenerationPrompt(value.task, value.plan, history, value.feedback);
    const prepared = await this.prepare(
      request,
      prompt,
      `material-candidate-v1-${value.attempt}`,
      preflight,
      run
    );
    const { title, content } = await this.write(request, prompt, prepared, run);

    await preflight();

    try {
      assertQuestionSpec(request.questionSpec, content);
      assertQuizConfig(request.quizConfig, content);

      if (
        (content.kind === 'flashcards' && content.cards.length > 50) ||
        (content.kind === 'quiz' && content.questions.length > 10)
      )
        throw featureErrors.invalidInput('Generated content exceeds limits');
    } catch (cause) {
      if (cause instanceof StudyError) throw cause;

      throw featureErrors.invalidInput('Invalid quiz specification', { cause });
    }

    const safe: MaterialContentInput =
      content.kind === 'flashcards'
        ? { kind: 'flashcards', cards: content.cards.map(({ front, back }) => ({ front, back })) }
        : content;
    const text = JSON.stringify(safe);

    if (text.length > 100_000) throw featureErrors.invalidInput('Generated content exceeds limits');

    const citations = prepared.evidence
      .citations(text)
      .map(({ marker, reference, blockOrdinal, target, quote }) => ({
        marker: BigInt(marker),
        input: citedInput(request.inputs, reference),
        blockOrdinal,
        target: { ...target, blockId: blockIdSchema.parse(target.blockId) },
        quote
      }));

    if (!citations.length)
      throw featureErrors.invalidInput('Generated content must cite captured evidence');

    return {
      requestId: request.id,
      generationEventId: value.eventId,
      title,
      content: safe,
      citations
    };
  }

  /** Runs the writer for the request's kind, titled when the request asked for a title. */
  private async write(
    request: MaterialGenerationSnapshot,
    prompt: string,
    prepared: PreparedContext<string>,
    run: RunProgress
  ): Promise<{ title: string | undefined; content: MaterialContentInput }> {
    const options = {
      ...run,
      maxRetries: 0,
      recordInput: false,
      prompt: prepared.prompt,
      searchSources: prepared.search
    };
    const input = { prompt };

    if (request.autoTitle) {
      const agent =
        request.kind === 'quiz'
          ? this.agents.agent(QuizTitledAgent)
          : this.agents.agent(FlashcardsTitledAgent);

      return (await this.agents.runAgent(agent, input, options)) as {
        title: string;
        content: MaterialContentInput;
      };
    }

    const agent =
      request.kind === 'quiz' ? this.agents.agent(QuizAgent) : this.agents.agent(FlashcardsAgent);
    const content = (await this.agents.runAgent(agent, input, options)) as MaterialContentInput;

    return { title: undefined, content };
  }

  /** Repair feedback for duplicated items, or `null` when the candidate is novel. */
  private async review(
    requestId: string,
    snapshot: MaterialGenerationHistoryReferences,
    candidate: MaterialContentInput,
    preflight: () => Promise<void>,
    run: RunProgress
  ): Promise<string | null> {
    await preflight();
    const history = await this.materials.materialGenerationHistory({ requestId, snapshot });
    const exact = duplicateMaterialItems(candidate, history.items);
    const review = await this.agents.run(
      NoveltyReviewAgent,
      { history, candidate },
      { ...run, maxSteps: 1, maxRetries: 0, recordInput: false }
    );

    await preflight();

    if (review.duplicates.some(({ index }) => index >= itemCount(candidate)))
      throw featureErrors.invalidInput('Novelty review refers to an unavailable item');

    if (!exact.length && !review.duplicates.length) return null;

    // A repair is a new candidate, never a second request or an unbounded agent loop.
    return materialRepairFeedback(candidate, exact, review);
  }
}
