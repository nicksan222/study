/** @file Generates a cited quiz or flashcard set for a material request and publishes it. */

import { StepFailedError, Workflow } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';
import {
  blockIdSchema,
  contentInputKey,
  errorKindSchema,
  isRetryable,
  materialGenerationHistoryReferencesSchema,
  materialGenerationPublicationSchema,
  StudyError
} from '@study/contracts';
import type {
  ContentInput,
  ErrorKind,
  MaterialContentInput,
  MaterialGenerationHistoryReferences,
  MaterialGenerationPlan,
  MaterialGenerationPublication,
  MaterialGenerationSnapshot
} from '@study/contracts';
import { z } from 'zod';

import { AgentRunner } from '../../core/ai/agent-runner.service.ts';
import type { AgentRunOptions } from '../../core/ai/agent-runner.service.ts';
import { ContextPreparationService } from '../../core/ai/context-preparation/context-preparation.service.ts';
import type { PreparedContext } from '../../core/ai/context-preparation/context-preparation.service.ts';
import { eventOf, StartsOn } from '../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../core/outbox/outbox.decorators.ts';
import { parseStored, stringify } from '../../core/workflows/schema-json.service.ts';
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
import { materialGenerationWorkflowName, MaterialsService } from '../materials.service.ts';
import {
  materialGenerationTask,
  materialStudyContext
} from './support/material-generation-prompt.ts';

type GenerationRequested = OutboxEventOf<'MaterialGenerationRequested'>;

/** A journaled step outcome: a domain failure is recorded once instead of being retried. */
type StepOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly kind: ErrorKind; readonly message: string };

async function outcome<T>(work: () => T | Promise<T>): Promise<StepOutcome<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (!(error instanceof StudyError) || isRetryable(error.kind)) throw error;

    return { ok: false, kind: errorKindSchema.parse(error.kind), message: error.message };
  }
}

function exhausted(error: unknown): StepOutcome<never> {
  if (!(error instanceof StepFailedError)) throw error;

  return { ok: false, kind: 'transient', message: error.cause.message };
}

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

  if (input === undefined) throw new StudyError('invalid_input', 'Citation names an unknown input');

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
export class MaterialGenerationWorkflow {
  constructor(
    private readonly materials: MaterialsService,
    private readonly agents: AgentRunner,
    private readonly context: ContextPreparationService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<void> {
    const event = eventOf(input) as GenerationRequested;
    const request = this.materials.materialGeneration({
      requestId: event.requestId,
      eventId: event.eventId,
      verifyOnly: true
    });

    if (!identifiesGeneration(event, request))
      throw new StudyError('invalid_input', 'Material generation event identity mismatch');

    if (request.resultVersionId !== null) return;

    const result = await this.generate(ctx, request, event.eventId);

    if (result.ok) return;

    await ctx.step('record-failure', () => {
      this.materials.notifyMaterialGenerationFailed({
        requestId: request.id,
        generationEventId: event.eventId,
        errorKind: result.kind
      });
    });

    throw new StudyError(result.kind, result.message);
  }

  private async generate(
    ctx: WorkflowContext,
    request: MaterialGenerationSnapshot,
    eventId: string
  ): Promise<StepOutcome<string>> {
    const preflight = async () => {
      const current = this.materials.materialGeneration({ requestId: request.id, eventId });

      if (current.resultVersionId !== null)
        throw new StudyError('invalid_input', 'Generation already completed');
    };
    const task = materialGenerationTask(request);
    // Journaled results are JSON, so values with bigints travel as stored text.
    const stored = await ctx
      .step('history', () =>
        outcome(async () => {
          await preflight();
          const { items, limited } = this.materials.materialGenerationHistory({
            requestId: request.id
          });

          return stringify({
            versions: [...new Set(items.map(({ versionId }) => versionId))],
            limited
          });
        })
      )
      .catch(exhausted);

    if (!stored.ok) return stored;

    const snapshot = parseStored(materialGenerationHistoryReferencesSchema, stored.value);
    const plan = await ctx
      .step('plan', ({ signal, attempt }) =>
        outcome(() => this.plan(request, task, snapshot, preflight, { signal, attempt }))
      )
      .catch(exhausted);

    if (!plan.ok) return plan;

    let feedback = '';

    for (let attempt = 0; attempt < candidateAttempts; attempt++) {
      const written = await ctx
        .step(`candidate-${attempt}`, ({ signal, attempt: stepAttempt }) =>
          outcome(async () =>
            stringify(
              await this.candidate(
                { request, eventId, task, snapshot, plan: plan.value, feedback, attempt },
                preflight,
                { signal, attempt: stepAttempt }
              )
            )
          )
        )
        .catch(exhausted);

      if (!written.ok) return written;

      const publication = parseStored(materialGenerationPublicationSchema, written.value);
      const review = await ctx
        .step(`novelty-${attempt}`, ({ signal, attempt: stepAttempt }) =>
          outcome(() =>
            this.review(request.id, snapshot, publication.content, preflight, {
              signal,
              attempt: stepAttempt
            })
          )
        )
        .catch(exhausted);

      if (!review.ok) return review;

      if (review.value === null)
        return ctx
          .step('publish', () =>
            outcome(() => String(this.materials.publishMaterialGeneration(publication)))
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

  private prepare(
    request: MaterialGenerationSnapshot,
    task: string,
    scope: string,
    preflight: () => Promise<void>,
    run: Pick<AgentRunOptions, 'signal' | 'attempt'>
  ): Promise<PreparedContext<string>> {
    return this.context.prepare(materialStudyContext, task, {
      scope,
      preflight,
      run,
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
    run: Pick<AgentRunOptions, 'signal' | 'attempt'>
  ): Promise<MaterialGenerationPlan> {
    await preflight();
    const history = this.materials.materialGenerationHistory({ requestId: request.id, snapshot });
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
    run: Pick<AgentRunOptions, 'signal' | 'attempt'>
  ): Promise<MaterialGenerationPublication> {
    const { request } = value;

    await preflight();
    const history = this.materials.materialGenerationHistory({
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
        throw new StudyError('invalid_input', 'Generated content exceeds limits');
    } catch (cause) {
      if (cause instanceof StudyError) throw cause;

      throw new StudyError('invalid_input', 'Invalid quiz specification', { cause });
    }

    const safe: MaterialContentInput =
      content.kind === 'flashcards'
        ? { kind: 'flashcards', cards: content.cards.map(({ front, back }) => ({ front, back })) }
        : content;
    const text = JSON.stringify(safe);

    if (text.length > 100_000)
      throw new StudyError('invalid_input', 'Generated content exceeds limits');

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
      throw new StudyError('invalid_input', 'Generated content must cite captured evidence');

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
    run: Pick<AgentRunOptions, 'signal' | 'attempt'>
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
    run: Pick<AgentRunOptions, 'signal' | 'attempt'>
  ): Promise<string | null> {
    await preflight();
    const history = this.materials.materialGenerationHistory({ requestId, snapshot });
    const exact = duplicateMaterialItems(candidate, history.items);
    const review = await this.agents.run(
      NoveltyReviewAgent,
      { history, candidate },
      { ...run, maxSteps: 1, maxRetries: 0, recordInput: false }
    );

    await preflight();

    if (review.duplicates.some(({ index }) => index >= itemCount(candidate)))
      throw new StudyError('invalid_input', 'Novelty review refers to an unavailable item');

    if (!exact.length && !review.duplicates.length) return null;

    // A repair is a new candidate, never a second request or an unbounded agent loop.
    return materialRepairFeedback(candidate, exact, review);
  }
}
