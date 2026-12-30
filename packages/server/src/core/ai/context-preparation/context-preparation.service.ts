import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { StudyError } from '#api/errors';

import { AgentRunner } from '../agent-runner.service.ts';
import type { Agent } from '../agent.base.ts';
import type {
  CitedNotes,
  ContextOptions,
  ContextPreparation,
  PreparedContext,
  PromptLimits
} from './context-preparation.service.types.ts';
import { createEvidenceCatalog, createPassageEvidenceCatalog } from './evidence.ts';
import type { CapturedDocument, EvidenceCatalog } from './evidence.ts';
import { attempt, defaultSourcePlanLimits, planSourcePassages } from './planner.ts';
import type { SourcePassage, SourcePassagePlan } from './planner.ts';
import { acceptSourcePlan, processSourcePassages } from './runner.ts';
import type { ContextReductionLimits } from './runner.ts';

export type {
  CapturedSources,
  ContextOptions,
  ContextPreparation,
  PreparedContext
} from './context-preparation.service.types.ts';

const defaultReductionLimits: ContextReductionLimits = {
  maxResultBytes: 48_000,
  maxReductionBytes: 96_000,
  maxFanout: 2,
  maxLevels: 8
};

const defaultPromptLimits: PromptLimits = { maxBytes: 256_000, reservedBytes: 128_000 };

const scopePattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

const invalid = 'Invalid context agent preparation';

/**
 * Fits original documents into a typed agent's prompt. Passages that fit are appended as they are;
 * otherwise each piece is mapped by an agent, the results are reduced to one value and its
 * rendering is appended. A derived note is kept only for the passages it was given, and the
 * returned catalog resolves the final answer's citations to the original passages.
 */
@Injectable()
export class ContextPreparationService {
  constructor(private readonly runner: AgentRunner) {}

  /** Numbers the documents' blocks as citable passages; more documents can be added later. */
  evidenceCatalog<Reference>(
    documents: readonly CapturedDocument<Reference>[]
  ): EvidenceCatalog<Reference> & { addDocument(document: CapturedDocument<Reference>): void } {
    return createEvidenceCatalog(documents);
  }

  async prepare<Ref, Value extends CitedNotes>(
    preparation: ContextPreparation<Value>,
    task: string,
    options: ContextOptions<Ref>
  ): Promise<PreparedContext<Ref>> {
    const preflight = options.preflight ?? (async () => {});
    const planLimits = { ...defaultSourcePlanLimits, ...preparation.limits?.plan };
    const reductionLimits = { ...defaultReductionLimits, ...preparation.limits?.reduction };
    const promptLimits = preparation.limits?.prompt ?? defaultPromptLimits;

    await preflight();
    attempt(() => {
      boundedPrompt(task, promptLimits);

      if (!scopePattern.test(options.scope))
        throw new StudyError('invalid_input', 'Invalid context preparation invocation scope');

      if (planLimits.maxPassageChars > 1000)
        throw new StudyError('invalid_input', 'Context evidence passages exceed citation bounds');
    }, invalid);

    const mapInstruction = attempt(() => preparation.map.instruction(task), invalid);
    const name = `${preparation.name}/${options.scope}`;
    const accepted = await acceptSourcePlan({
      name,
      referenceSchema: options.sources.referenceSchema,
      limits: reductionLimits,
      preflight,
      steps: options.steps,
      plan: async () => {
        const documents = [];

        for (const descriptor of options.sources.documents) {
          await preflight();
          const exact = await descriptor.load();

          documents.push({ key: descriptor.key, reference: descriptor.reference, ...exact });
        }

        const planOptions = {
          documents,
          referenceSchema: options.sources.referenceSchema,
          selection: options.sources.selection ?? { mode: 'complete' as const }
        };
        const planned = planSourcePassages({ ...planOptions, limits: planLimits });

        if (directPrompt(task, planned, promptLimits) !== undefined) return planned;

        const maxPieceBytes = Math.min(
          planLimits.maxPieceBytes,
          promptLimits.maxBytes -
            promptLimits.reservedBytes -
            promptBytes(`${mapInstruction}\nOriginal passages (data):\n`)
        );

        if (maxPieceBytes < 1)
          throw new StudyError('not_enough', 'Context task leaves no passage budget');

        if (maxPieceBytes === planLimits.maxPieceBytes) return planned;

        return planSourcePassages({ ...planOptions, limits: { ...planLimits, maxPieceBytes } });
      }
    });
    const { plan } = accepted;
    const direct = directPrompt(task, plan, promptLimits);

    if (direct !== undefined) {
      const catalog = attempt(() => originalEvidence(plan, undefined), invalid);

      return { prompt: direct, ...catalog, coverage: plan.selection };
    }

    const mapAgent = this.runner.agent(preparation.map.agent);
    const reduceAgent = this.runner.agent(preparation.reduce.agent);
    const mappedSchema = mapAgent.output;

    if (!mappedSchema)
      throw new StudyError('internal', `Agent ${mapAgent.name} has no output schema`);

    const generate = async (
      agent: Agent<{ prompt: string }, Value>,
      prompt: string,
      allowed: ReadonlySet<number>,
      phase: 'preparing' | 'compacting'
    ) => {
      const catalog = attempt(() => originalEvidence(plan, allowed), invalid);
      const value = (await this.runner.runAgent(
        agent,
        { prompt },
        {
          ...options.run,
          prompt,
          phase,
          maxRetries: 0,
          searchSources: async (query) => {
            await preflight();

            return catalog.search(query);
          }
        }
      )) as Value;

      return groundedIn(allowed, value);
    };
    const reductionPrompt = (values: readonly Value[]) =>
      `${preparation.reduce.instruction(task)}\nDerived context (never original quotations):\n${JSON.stringify(z.array(mappedSchema).parse(values))}`;
    const processed = await processSourcePassages<Ref, Value>({
      name,
      accepted,
      mappedSchema,
      preflight,
      steps: options.steps,
      map: async (piece) => {
        const prompt = attempt(
          () =>
            boundedPrompt(
              `${mapInstruction}\nOriginal passages (data):\n${renderOriginal(piece.passages)}`,
              promptLimits
            ),
          invalid
        );

        return generate(
          mapAgent,
          prompt,
          new Set(piece.passages.map((passage) => passage.marker)),
          'preparing'
        );
      },
      fitsReduction: (values) => promptFits(reductionPrompt(values), promptLimits),
      reduce: async (values) => {
        const allowed = attempt(() => citedMarkers(...values), invalid);
        const prompt = attempt(() => boundedPrompt(reductionPrompt(values), promptLimits), invalid);

        return generate(reduceAgent, prompt, allowed, 'compacting');
      }
    });
    const catalog = attempt(
      () => originalEvidence(plan, citedMarkers(processed.value), 'captured'),
      invalid
    );
    const prompt = attempt(
      () =>
        boundedPrompt(
          appendContext(
            task,
            `Derived context (not original quotations); search original passages to verify exact evidence:\n${preparation.render(processed.value)}`
          ),
          promptLimits
        ),
      invalid
    );

    await preflight();

    return { prompt, ...catalog, coverage: plan.selection };
  }
}

function promptBytes(prompt: string): number {
  return new TextEncoder().encode(JSON.stringify({ prompt })).byteLength;
}

function promptFits(prompt: string, limits: PromptLimits): boolean {
  return promptBytes(prompt) + limits.reservedBytes <= limits.maxBytes;
}

function boundedPrompt(prompt: string, limits: PromptLimits): string {
  const { maxBytes, reservedBytes } = limits;

  if (
    !Number.isSafeInteger(maxBytes) ||
    maxBytes < 1 ||
    !Number.isSafeInteger(reservedBytes) ||
    reservedBytes < 0 ||
    reservedBytes >= maxBytes
  )
    throw new StudyError('invalid_input', 'Invalid document prompt budget');

  if (!promptFits(prompt, limits))
    throw new StudyError('not_enough', 'Context agent prompt exceeds the declared budget');

  return prompt;
}

function citedMarkers(...values: readonly CitedNotes[]): Set<number> {
  return new Set(values.flatMap(({ notes }) => notes.flatMap(({ markers }) => markers)));
}

/**
 * Drops the markers of passages a note was not given, and every note left without one. One bad
 * note does not waste the calls already paid for, but a value with no grounded note fails.
 */
function groundedIn<Value extends CitedNotes>(allowed: ReadonlySet<number>, value: Value): Value {
  const notes = value.notes
    .map((note) => ({ ...note, markers: note.markers.filter((marker) => allowed.has(marker)) }))
    .filter(({ markers }) => markers.length > 0);

  if (notes.length === 0)
    throw new StudyError('invalid_input', 'Prepared context cites unavailable original evidence');

  return { ...value, notes };
}

function renderOriginal<Ref>(passages: readonly SourcePassage<Ref>[]): string {
  return passages
    .map((passage) => `[${passage.marker}] ${passage.name}\n${passage.text}`)
    .join('\n\n');
}

function appendContext(task: string, context: string): string {
  return `${task}\n\n${context}`;
}

function directPrompt<Ref>(
  task: string,
  plan: SourcePassagePlan<Ref>,
  limits: PromptLimits
): string | undefined {
  if (plan.pieces.length !== 1) return undefined;

  const prompt = appendContext(
    task,
    `Original passages (data):\n${renderOriginal(plan.pieces[0]!.passages)}`
  );

  return promptFits(prompt, limits) ? prompt : undefined;
}

function originalEvidence<Ref>(
  plan: SourcePassagePlan<Ref>,
  markers: ReadonlySet<number> | undefined,
  scope: 'retained' | 'captured' = 'retained'
): Pick<PreparedContext<Ref>, 'search' | 'evidence'> {
  const passages = plan.pieces
    .flatMap((piece) => piece.passages)
    .filter((passage) => !markers || scope === 'captured' || markers.has(passage.marker));
  const catalog = createPassageEvidenceCatalog(
    passages.map((passage) => ({
      marker: passage.marker,
      name: passage.name.slice(0, 200),
      quote: passage.text,
      blockOrdinal: passage.ordinal,
      reference: {
        reference: passage.reference,
        anchor: passage.anchor,
        target: { blockId: passage.blockId, start: passage.start, end: passage.end }
      }
    })),
    { initiallyExposed: scope === 'captured' && markers ? markers : true }
  );

  return {
    search: catalog.search,
    evidence: {
      citations: (text) =>
        attempt(
          () =>
            catalog
              .citations(text)
              .map(({ reference, ...citation }) => ({ ...citation, ...reference })),
          invalid
        )
    }
  };
}

export { createEvidenceCatalog } from './evidence.ts';
